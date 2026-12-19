import { randomUUID } from "node:crypto";
import type { JsonSchema, OpenApiComponents, OpenApiOperation } from "./surveyor.js";

export interface ProbeRequestParts {
  /** Query string pairs for every required query parameter, plus the always-sent date window. */
  query: Record<string, string>;
  /** JSON body when the operation declares an `application/json` request body. */
  body?: unknown;
}

export interface ProbeRequestOptions {
  /** If the body schema has a string `name` property, set it to this value (so a write is observable). */
  mutationName?: string;
  /** Values the spec does not declare, for this operation; they win over generated ones. */
  override?: ProbeOverride;
  /** Source of UUIDs for `format: "uuid"` strings with no matching id (defaults to v4 random). */
  uuid?: () => string;
}

export interface ProbeOverride {
  query?: Record<string, string>;
  body?: Record<string, unknown>;
}

/** Keyed by `"METHOD /path"`, as in `fixtures/umami/probe-overrides.json`. */
export type ProbeOverrides = Record<string, ProbeOverride | undefined>;

const MAX_DEPTH = 8;
const REF = /^#\/components\/schemas\/(.+)$/;

/** Follow `$ref`s (against `components.schemas`); an unresolvable ref or a ref loop yields `{}`. */
function deref(schema: JsonSchema | undefined, components: OpenApiComponents | undefined): JsonSchema {
  let current: JsonSchema = schema ?? {};
  for (let hops = 0; current.$ref !== undefined; hops++) {
    const name = REF.exec(current.$ref)?.[1];
    const target = name === undefined ? undefined : components?.schemas?.[name];
    if (!target || hops >= 16) return {};
    current = target;
  }
  return current;
}

function typeOf(s: JsonSchema): string | undefined {
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== "null") ?? "null" : s.type;
  if (type !== undefined) return type;
  if (s.properties !== undefined) return "object";
  if (s.items !== undefined) return "array";
  return undefined;
}

function numberFor(s: JsonSchema): number {
  let n = 1;
  if (s.exclusiveMinimum !== undefined && n <= s.exclusiveMinimum) n = Math.floor(s.exclusiveMinimum) + 1;
  if (s.minimum !== undefined && n < s.minimum) n = s.minimum;
  if (s.maximum !== undefined && n > s.maximum) n = s.maximum;
  return n;
}

function own(record: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

interface SampleContext {
  components: OpenApiComponents | undefined;
  ids: Record<string, string>;
  now: Date;
  uuid: () => string;
}

/** A string honouring `format` (date-time, date, uuid) and `minLength`. */
function stringFor(s: JsonSchema, name: string | undefined, ctx: SampleContext): string {
  if (s.format === "date-time") return ctx.now.toISOString();
  if (s.format === "date") return ctx.now.toISOString().slice(0, 10);
  if (s.format === "uuid") return (name === undefined ? undefined : own(ctx.ids, name)) ?? ctx.uuid();
  return "cc-probe".padEnd(s.minLength ?? 0, "x");
}

/** `anyOf`/`oneOf`: the first branch that is neither null nor unsatisfiable (an empty enum). */
function pickAlternative(alternatives: JsonSchema[], components: OpenApiComponents | undefined): JsonSchema | undefined {
  const usable = alternatives.find((a) => {
    const s = deref(a, components);
    return typeOf(s) !== "null" && s.enum?.length !== 0;
  });
  return usable ?? alternatives[0];
}

/**
 * A value for `schema`: default, const, first enum value, else by type. Objects get their required
 * properties. `name` is the property being filled, used to match uuid strings to seeded ids.
 */
function sample(schema: JsonSchema | undefined, ctx: SampleContext, depth: number, name?: string): unknown {
  const { components, ids } = ctx;
  const s = deref(schema, components);
  if (s.default !== undefined) return structuredClone(s.default);
  if (s.const !== undefined) return s.const;
  if (s.enum !== undefined && s.enum.length > 0) return s.enum[0];

  const alternatives = s.anyOf ?? s.oneOf;
  if (alternatives !== undefined && alternatives.length > 0) {
    return sample(pickAlternative(alternatives, components), ctx, depth, name);
  }
  if (s.allOf !== undefined && s.allOf.length > 0) {
    const parts = s.allOf.map((a) => sample(a, ctx, depth, name));
    return parts.every(isRecord) ? Object.assign({}, ...parts) : parts[0];
  }

  switch (typeOf(s)) {
    case "object": {
      const out: Record<string, unknown> = {};
      if (depth >= MAX_DEPTH) return out;
      for (const key of s.required ?? []) {
        const prop = s.properties?.[key];
        const idValue = own(ids, key);
        out[key] = idValue !== undefined && typeOf(deref(prop, components)) === "string"
          ? idValue
          : sample(prop, ctx, depth + 1, key);
      }
      return out;
    }
    case "array":
      if (depth >= MAX_DEPTH) return [];
      return Array.from({ length: s.minItems ?? 0 }, () => sample(s.items, ctx, depth + 1, name));
    case "boolean":
      return true;
    case "integer":
    case "number":
      return numberFor(s);
    case "null":
      return null;
    case "string":
      return stringFor(s, name, ctx);
    default:
      return "cc-probe";
  }
}

const QUERY_BY_NAME: Record<string, string> = {
  startAt: "0",
  unit: "day",
  timezone: "UTC",
  page: "1",
  pageSize: "10",
  limit: "10",
  type: "path",
};

/** Optional in the OpenAPI, but Umami answers 400 without them: send whenever declared. */
const ALWAYS_SENT = new Set(["startAt", "endAt", "unit", "timezone"]);
const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

function queryValue(name: string, schema: JsonSchema | undefined, ctx: SampleContext): string {
  const { ids, now } = ctx;
  const s = deref(schema, ctx.components);
  const id = own(ids, name);
  if (id !== undefined) return id;
  if (s.default !== undefined) return String(s.default);
  if (s.enum !== undefined && s.enum.length > 0) return String(s.enum[0]);
  if (name === "endAt") return String(now.getTime());
  const byName = own(QUERY_BY_NAME, name);
  if (byName !== undefined) return byName;
  switch (typeOf(s)) {
    case "integer":
    case "number":
      return String(numberFor(s));
    case "boolean":
      return "true";
    default:
      return stringFor(s, name, ctx);
  }
}

const PLACEHOLDER = /^\{(\w+)\}$/;

/**
 * Override values may name a seeded id: a string that is exactly `"{name}"` becomes `ids[name]`.
 * A name with no seeded id is left as written, so the server's rejection shows it.
 */
function fillIds(value: unknown, ids: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => fillIds(item, ids));
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillIds(item, ids)]));
  }
  if (typeof value !== "string") return value;
  const name = PLACEHOLDER.exec(value)?.[1];
  return name === undefined ? value : (own(ids, name) ?? value);
}

/** Objects are merged key by key; anything else (arrays included) is replaced by the override. */
function merge(base: unknown, over: unknown): unknown {
  if (!isRecord(base) || !isRecord(over)) return structuredClone(over);
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = merge(out[key], value);
  return out;
}

/**
 * The query parameters and JSON body that make `operation` a valid request for its owner.
 * `ids` maps names such as `websiteId` to seeded ids, used for any required query parameter or
 * body property of that name; `now` supplies `endAt` and date strings. Pure apart from the random
 * UUIDs, which `options.uuid` can replace.
 */
export function buildProbeRequest(
  operation: OpenApiOperation,
  components: OpenApiComponents | undefined,
  ids: Record<string, string>,
  now: Date,
  options: ProbeRequestOptions = {},
): ProbeRequestParts {
  const query: Record<string, string> = {};
  const declared = new Set<string>();
  for (const p of operation.parameters ?? []) {
    if (p.in === "query" && typeof p.name === "string") declared.add(p.name);
  }
  const useDates = !declared.has("startAt") && !declared.has("endAt");
  const ctx: SampleContext = { components, ids, now, uuid: options.uuid ?? randomUUID };
  for (const p of operation.parameters ?? []) {
    if (p.in !== "query" || typeof p.name !== "string") continue;
    if (p.required === true || ALWAYS_SENT.has(p.name)) {
      query[p.name] = queryValue(p.name, p.schema, ctx);
    } else if (useDates && (p.name === "startDate" || p.name === "endDate")) {
      query[p.name] = p.name === "startDate" ? EPOCH_ISO : now.toISOString();
    }
  }

  Object.assign(query, fillIds(options.override?.query ?? {}, ids));

  const parts: ProbeRequestParts = { query };
  const bodySchema = operation.requestBody?.content?.["application/json"]?.schema;
  if (bodySchema !== undefined) {
    let body = sample(bodySchema, ctx, 0);
    if (options.override?.body !== undefined) body = merge(body, fillIds(options.override.body, ids));
    const nameProp = deref(bodySchema, components).properties?.["name"];
    if (
      options.mutationName !== undefined &&
      isRecord(body) &&
      nameProp !== undefined &&
      typeOf(deref(nameProp, components)) === "string"
    ) {
      body["name"] = options.mutationName;
    }
    parts.body = body;
  }
  return parts;
}

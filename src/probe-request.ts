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
}

const MAX_DEPTH = 8;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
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

/** A value for `schema`: default, const, first enum value, else by type. Objects get their required properties. */
function sample(
  schema: JsonSchema | undefined,
  components: OpenApiComponents | undefined,
  ids: Record<string, string>,
  depth: number,
): unknown {
  const s = deref(schema, components);
  if (s.default !== undefined) return structuredClone(s.default);
  if (s.const !== undefined) return s.const;
  if (s.enum !== undefined && s.enum.length > 0) return s.enum[0];

  const alternatives = s.anyOf ?? s.oneOf;
  if (alternatives !== undefined && alternatives.length > 0) {
    const pick = alternatives.find((a) => typeOf(deref(a, components)) !== "null") ?? alternatives[0];
    return sample(pick, components, ids, depth);
  }
  if (s.allOf !== undefined && s.allOf.length > 0) {
    const parts = s.allOf.map((a) => sample(a, components, ids, depth));
    return parts.every(isRecord) ? Object.assign({}, ...parts) : parts[0];
  }

  switch (typeOf(s)) {
    case "object": {
      const out: Record<string, unknown> = {};
      if (depth >= MAX_DEPTH) return out;
      for (const name of s.required ?? []) {
        const prop = s.properties?.[name];
        const idValue = own(ids, name);
        out[name] = idValue !== undefined && typeOf(deref(prop, components)) === "string"
          ? idValue
          : sample(prop, components, ids, depth + 1);
      }
      return out;
    }
    case "array":
      return [];
    case "boolean":
      return true;
    case "integer":
    case "number":
      return numberFor(s);
    case "null":
      return null;
    case "string":
      return s.format === "uuid" ? NIL_UUID : "cc-probe";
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

function queryValue(
  name: string,
  schema: JsonSchema | undefined,
  components: OpenApiComponents | undefined,
  ids: Record<string, string>,
  now: Date,
): string {
  const s = deref(schema, components);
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
      return "cc-probe";
  }
}

/**
 * Pure: the query parameters and JSON body that make `operation` a valid request for its owner.
 * `ids` maps names such as `websiteId` to seeded ids, used for any required query parameter or
 * body property of that name; `now` supplies `endAt`.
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
  for (const p of operation.parameters ?? []) {
    if (p.in !== "query" || typeof p.name !== "string") continue;
    if (p.required === true || ALWAYS_SENT.has(p.name)) {
      query[p.name] = queryValue(p.name, p.schema, components, ids, now);
    } else if (useDates && (p.name === "startDate" || p.name === "endDate")) {
      query[p.name] = p.name === "startDate" ? EPOCH_ISO : now.toISOString();
    }
  }

  const parts: ProbeRequestParts = { query };
  const bodySchema = operation.requestBody?.content?.["application/json"]?.schema;
  if (bodySchema !== undefined) {
    const body = sample(bodySchema, components, ids, 0);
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildProbeRequest, type ProbeOverrides } from "./probe-request.js";
import type { OpenApiComponents, OpenApiOperation, OpenApiSpec } from "./surveyor.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const q = (name: string, schema: object = { type: "string" }, required = true) => ({
  name,
  in: "query",
  required,
  schema,
});

const build = (op: OpenApiOperation, components?: OpenApiComponents, ids: Record<string, string> = {}) =>
  buildProbeRequest(op, components, ids, NOW);

describe("buildProbeRequest query", () => {
  it("fills required query parameters by name", () => {
    const out = build({
      parameters: [
        q("startAt", { type: "integer" }),
        q("endAt", { type: "integer" }),
        q("unit"),
        q("timezone"),
        q("page", { type: "integer" }),
        q("pageSize", { type: "integer" }),
        q("limit", { type: "integer" }),
        q("type"),
      ],
    });
    expect(out.query).toEqual({
      startAt: "0",
      endAt: String(NOW.getTime()),
      unit: "day",
      timezone: "UTC",
      page: "1",
      pageSize: "10",
      limit: "10",
      type: "path",
    });
    expect(out.body).toBeUndefined();
  });

  it("prefers schema default, then first enum, over the name rules", () => {
    const out = build({
      parameters: [
        q("unit", { type: "string", default: "hour" }),
        q("type", { type: "string", enum: ["event", "path"] }),
        q("startAt", { type: "integer", enum: [5] }),
      ],
    });
    expect(out.query).toEqual({ unit: "hour", type: "event", startAt: "5" });
  });

  it("falls back to the schema type and respects bounds", () => {
    const out = build({
      parameters: [
        q("count", { type: "integer" }),
        q("ratio", { type: "number" }),
        q("flag", { type: "boolean" }),
        q("label"),
        q("steps", { type: "number", minimum: 2, maximum: 7 }),
        q("cap", { type: "integer", maximum: 0 }),
        q("window", { type: "number", exclusiveMinimum: 0 }),
        q("floor", { type: "number", exclusiveMinimum: 4.5 }),
        q("untyped", {}),
      ],
    });
    expect(out.query).toEqual({
      count: "1",
      ratio: "1",
      flag: "true",
      label: "cc-probe",
      steps: "2",
      cap: "0",
      window: "1",
      floor: "5",
      untyped: "cc-probe",
    });
  });

  it("skips optional, path and header parameters; uses ids for id-named query params", () => {
    const out = build(
      {
        parameters: [
          q("optional", { type: "string" }, false),
          { name: "websiteId", in: "path", required: true, schema: { type: "string" } },
          { name: "X-H", in: "header", required: true },
          { in: "query", required: true },
          q("teamId"),
          { name: "nameless-schema", in: "query", required: true },
        ],
      },
      undefined,
      { teamId: "t-1" },
    );
    expect(out.query).toEqual({ teamId: "t-1", "nameless-schema": "cc-probe" });
  });

  it("always sends the date window parameters when declared, even if optional", () => {
    const out = build({
      parameters: [
        q("startAt", { type: "integer" }, false),
        q("endAt", { type: "integer" }, false),
        q("unit", { type: "string" }, false),
        q("timezone", { type: "string" }, false),
        q("startDate", { type: "string" }, false),
        q("endDate", { type: "string" }, false),
        q("other", { type: "string" }, false),
      ],
    });
    expect(out.query).toEqual({
      startAt: "0",
      endAt: String(NOW.getTime()),
      unit: "day",
      timezone: "UTC",
    });
  });

  it("fills optional startDate/endDate when startAt/endAt are not declared", () => {
    const out = build({
      parameters: [q("startDate", { type: "string" }, false), q("endDate", { type: "string" }, false), q("unit", {}, false)],
    });
    expect(out.query).toEqual({
      startDate: "1970-01-01T00:00:00.000Z",
      endDate: NOW.toISOString(),
      unit: "day",
    });
    expect(build({ parameters: [q("endDate", {}, false)] }).query).toEqual({ endDate: NOW.toISOString() });
  });

  it("resolves $ref schemas for query parameters", () => {
    const out = build(
      { parameters: [q("field", { $ref: "#/components/schemas/Field" })] },
      { schemas: { Field: { type: "string", enum: ["device", "os"] } } },
    );
    expect(out.query).toEqual({ field: "device" });
  });
});

describe("buildProbeRequest body", () => {
  const components: OpenApiComponents = {
    schemas: {
      Update: {
        type: "object",
        required: ["name", "kind", "tags", "nested", "count", "on", "id", "opt", "ref"],
        properties: {
          name: { type: "string" },
          kind: { enum: ["a", "b"], type: "string" },
          tags: { type: "array", items: { type: "string" } },
          nested: { $ref: "#/components/schemas/Nested" },
          count: { type: "integer" },
          on: { type: "boolean" },
          id: { type: "string", format: "uuid" },
          opt: { anyOf: [{ type: "null" }, { const: "fixed" }] },
          ref: { $ref: "#/components/schemas/Missing" },
          ignored: { type: "string" },
        },
      },
      Nested: {
        type: "object",
        required: ["inner", "websiteId"],
        properties: { inner: { type: "string" }, websiteId: { type: "string" }, extra: { type: "string" } },
      },
      Loop: { $ref: "#/components/schemas/Loop" },
      Deep: { type: "object", required: ["d"], properties: { d: { $ref: "#/components/schemas/Deep" } } },
      Merged: {
        allOf: [
          { type: "object", required: ["a"], properties: { a: { type: "string" } } },
          { type: "object", required: ["b"], properties: { b: { type: "boolean" } } },
        ],
      },
      Nullable: { type: ["null", "string"] },
      OnlyNull: { type: "null" },
      Defaulted: { type: "object", default: { name: "d" }, properties: { name: { type: "string" } } },
    },
  };
  const withBody = (schema: object): OpenApiOperation => ({
    requestBody: { content: { "application/json": { schema } } },
  });

  it("fills every required property from a $ref schema", () => {
    const out = build(withBody({ $ref: "#/components/schemas/Update" }), components, { websiteId: "w-1" });
    expect(out.body).toEqual({
      name: "cc-probe",
      kind: "a",
      tags: [],
      nested: { inner: "cc-probe", websiteId: "w-1" },
      count: 1,
      on: true,
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      opt: "fixed",
      ref: "cc-probe",
    });
  });

  it("sets the mutation name when the schema has a string name property", () => {
    const op = withBody({ $ref: "#/components/schemas/Update" });
    const out = buildProbeRequest(op, components, {}, NOW, { mutationName: "mutated" });
    expect((out.body as { name: string }).name).toBe("mutated");
    const optionalName = buildProbeRequest(
      withBody({ type: "object", properties: { name: { type: "string" } } }),
      components,
      {},
      NOW,
      { mutationName: "mutated" },
    );
    expect(optionalName.body).toEqual({ name: "mutated" });
    const noName = buildProbeRequest(withBody({ type: "object", properties: { x: { type: "string" } } }), components, {}, NOW, {
      mutationName: "mutated",
    });
    expect(noName.body).toEqual({});
    const nonObject = buildProbeRequest(withBody({ type: "array" }), components, {}, NOW, { mutationName: "m" });
    expect(nonObject.body).toEqual([]);
  });

  it("handles allOf, nullable types, defaults, loops and depth limits", () => {
    expect(build(withBody({ $ref: "#/components/schemas/Merged" }), components).body).toEqual({ a: "cc-probe", b: true });
    expect(build(withBody({ $ref: "#/components/schemas/Nullable" }), components).body).toBe("cc-probe");
    expect(build(withBody({ $ref: "#/components/schemas/OnlyNull" }), components).body).toBeNull();
    expect(build(withBody({ $ref: "#/components/schemas/Loop" }), components).body).toBe("cc-probe");
    expect(build(withBody({ $ref: "#/components/schemas/Deep" }), components).body).toBeTypeOf("object");
    expect(build(withBody({ allOf: [{ type: "string" }, { type: "integer" }] }), components).body).toBe("cc-probe");
    expect(build(withBody({ oneOf: [{ type: "integer" }] }), components).body).toBe(1);
    expect(build(withBody({ anyOf: [{ type: "null" }] }), components).body).toBeNull();

    const defaulted = build(withBody({ $ref: "#/components/schemas/Defaulted" }), components, {});
    expect(defaulted.body).toEqual({ name: "d" });
    const again = buildProbeRequest(withBody({ $ref: "#/components/schemas/Defaulted" }), components, {}, NOW, {
      mutationName: "m",
    });
    expect(again.body).toEqual({ name: "m" });
    expect(components.schemas?.["Defaulted"]?.default).toEqual({ name: "d" });
  });

  it("sends no body without a JSON request body", () => {
    expect(build({}).body).toBeUndefined();
    expect(build({ requestBody: { content: { "text/plain": {} } } }).body).toBeUndefined();
    expect("body" in build({})).toBe(false);
  });
});

describe("buildProbeRequest formats, sizes and overrides", () => {
  const withBody = (properties: Record<string, object>): OpenApiOperation => ({
    requestBody: {
      content: { "application/json": { schema: { type: "object", required: Object.keys(properties), properties } } },
    },
  });
  const uuid = () => "random-uuid";

  it("fills date-time, date and uuid strings and respects minLength", () => {
    const op = withBody({
      at: { type: "string", format: "date-time" },
      day: { type: "string", format: "date" },
      websiteId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
      other: { type: "string", format: "uuid" },
      slug: { type: "string", minLength: 12 },
    });
    const out = buildProbeRequest(op, undefined, { websiteId: "w-1" }, NOW, { uuid });
    expect(out.body).toEqual({
      at: NOW.toISOString(),
      day: "2026-01-01",
      websiteId: "w-1",
      other: "random-uuid",
      slug: "cc-probexxxx",
    });
  });

  it("generates minItems array items, recursing into nested objects", () => {
    const op = withBody({
      steps: {
        type: "array",
        minItems: 2,
        items: { type: "object", required: ["at"], properties: { at: { type: "string", format: "date" } } },
      },
      loose: { type: "array", minItems: 1 },
    });
    expect(build(op).body).toEqual({ steps: [{ at: "2026-01-01" }, { at: "2026-01-01" }], loose: ["cc-probe"] });
  });

  it("skips an unsatisfiable empty enum in anyOf", () => {
    const op = withBody({ type: { anyOf: [{ type: "string", enum: [] }, { const: "open" }] } });
    expect(build(op).body).toEqual({ type: "open" });
  });

  it("formats required query parameters", () => {
    const out = buildProbeRequest(
      { parameters: [q("since", { type: "string", format: "date" }), q("ref", { type: "string", format: "uuid" })] },
      undefined,
      {},
      NOW,
      { uuid },
    );
    expect(out.query).toEqual({ since: "2026-01-01", ref: "random-uuid" });
  });

  it("merges an override into the query and body, replacing arrays", () => {
    const op = withBody({
      parameters: { type: "object", required: ["window"], properties: { window: { type: "number" } } },
    });
    const override = { query: { extra: "1" }, body: { parameters: { window: 60, steps: ["a"] }, more: true } };
    const out = buildProbeRequest(op, undefined, {}, NOW, { override });
    expect(out.query).toEqual({ extra: "1" });
    expect(out.body).toEqual({ parameters: { window: 60, steps: ["a"] }, more: true });
    (out.body as { parameters: { steps: string[] } }).parameters.steps.push("b");
    expect(override.body.parameters.steps).toEqual(["a"]);
  });
});

describe("buildProbeRequest on the fixture", () => {
  const spec = JSON.parse(readFileSync("fixtures/umami/openapi.json", "utf8")) as OpenApiSpec;
  const overrides = JSON.parse(readFileSync("fixtures/umami/probe-overrides.json", "utf8")) as ProbeOverrides;
  const IDS = { websiteId: "site-1", teamId: "team-1", userId: "owner-1", outsiderId: "outsider-1" };
  const STEPS = [
    { type: "path", value: "/" },
    { type: "path", value: "/" },
  ];

  const fixtureRequest = (method: "get" | "post", path: string) => {
    const op = spec.paths?.[path]?.[method] as OpenApiOperation;
    const override = overrides[`${method.toUpperCase()} ${path}`];
    return buildProbeRequest(op, spec.components, IDS, NOW, override ? { override } : {});
  };

  it("sends breakdown's undeclared fields parameter as a JSON array string", () => {
    const { query } = fixtureRequest("get", "/api/websites/{websiteId}/breakdown");
    expect(JSON.parse(query["fields"] as string)).toEqual(["path"]);
  });

  it("sends funnel stats' window and steps", () => {
    const { query } = fixtureRequest("get", "/api/websites/{websiteId}/funnels/stats");
    expect(query["window"]).toBe("60");
    expect(JSON.parse(query["steps"] as string)).toEqual(STEPS);
  });

  it("fills an annotation's required date and note", () => {
    const body = fixtureRequest("post", "/api/websites/{websiteId}/annotations").body as Record<string, string>;
    expect(body["note"]).toBeTypeOf("string");
    expect(Number.isNaN(Date.parse(body["date"] as string))).toBe(false);
  });

  it("fills a funnel's name and nested parameters", () => {
    const { body } = fixtureRequest("post", "/api/websites/{websiteId}/funnels");
    expect(body).toMatchObject({ name: expect.any(String), parameters: { window: 60, steps: STEPS } });
  });

  it("transfers a website into the seeded team, naming no user", () => {
    expect(fixtureRequest("post", "/api/websites/{websiteId}/transfer").body).toEqual({ teamId: "team-1" });
  });

  it("adds the outsider to the team as a member", () => {
    expect(fixtureRequest("post", "/api/teams/{teamId}/users").body).toEqual({
      userId: "outsider-1",
      role: "team-member",
    });
  });

  it("fills placeholders in queries and arrays, leaving unknown names as written", () => {
    const override = { query: { team: "{teamId}" }, body: { ids: ["{outsiderId}", "{nope}", 1] } };
    const op = { requestBody: { content: { "application/json": { schema: { type: "object" } } } } };
    const out = buildProbeRequest(op, undefined, IDS, NOW, { override });
    expect(out.query).toEqual({ team: "team-1" });
    expect(out.body).toEqual({ ids: ["outsider-1", "{nope}", 1] });
  });

  it("builds a request for every operation without throwing", () => {
    let ops = 0;
    for (const item of Object.values(spec.paths ?? {})) {
      for (const op of Object.values(item ?? {})) {
        const out = buildProbeRequest(op as OpenApiOperation, spec.components, {}, NOW);
        expect(out.query).toBeTypeOf("object");
        ops++;
      }
    }
    expect(ops).toBeGreaterThan(147);
  });

  it("fills the stats operation's required parameters and its declared date window", () => {
    const op = spec.paths?.["/api/websites/{websiteId}/stats"]?.["get"] as OpenApiOperation;
    const params = (op.parameters ?? []).filter((p) => p.in === "query");
    const names = params.map((p) => p.name as string);
    const expected = params
      .filter((p) => p.required || ["startAt", "endAt", "unit", "timezone"].includes(p.name as string))
      .map((p) => p.name);
    const query = build(op, spec.components).query;
    expect(Object.keys(query).sort()).toEqual([...expected].sort());
    if (names.includes("startAt")) expect(query["startAt"]).toBe("0");
    if (names.includes("endAt")) expect(query["endAt"]).toBe(String(NOW.getTime()));
    expect(names).toContain("startAt");
    expect(names).toContain("endAt");
  });
});

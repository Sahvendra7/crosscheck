import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildProbeRequest, type ProbeOverrides } from "./probe-request.js";
import type {
  ChildParam,
  Children,
  ChildScope,
  HttpClient,
  HttpRequest,
  SeedReportEntry,
  SeedResult,
} from "./prober.js";
import type { OpenApiSpec } from "./surveyor.js";

export interface SeedChildrenOptions {
  overrides?: ProbeOverrides;
  now?: () => Date;
  /** Random byte source for unique slugs (defaults to `node:crypto` randomBytes). */
  random?: (size: number) => Uint8Array;
}

/** Sent with the pageview: Umami silently drops requests whose user agent looks like a bot. */
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

/** Added to `endAt` so a server clock slightly ahead of ours still lists the pageview. */
const CLOCK_SKEW_MS = 60_000;

interface Target {
  scope: ChildScope;
  siteId: string;
  /** Set for the team scope only: links, pixels and boards are then created in the team. */
  teamId?: string;
}

interface Create {
  param: ChildParam;
  path: string;
  body: (target: Target, slug: string) => Record<string, unknown>;
}

const inTeam = ({ teamId }: Target): Record<string, unknown> => (teamId === undefined ? {} : { teamId });
const underSite = (): Record<string, unknown> => ({});

const CREATES: readonly Create[] = [
  { param: "segmentId", path: "/api/websites/{websiteId}/segments", body: underSite },
  { param: "goalId", path: "/api/websites/{websiteId}/goals", body: underSite },
  { param: "funnelId", path: "/api/websites/{websiteId}/funnels", body: underSite },
  { param: "annotationId", path: "/api/websites/{websiteId}/annotations", body: underSite },
  { param: "shareId", path: "/api/websites/{websiteId}/shares", body: underSite },
  {
    param: "linkId",
    path: "/api/links",
    body: (t, slug) => ({ slug, url: "https://cc-probe.test/", ...inTeam(t) }),
  },
  { param: "pixelId", path: "/api/pixels", body: (t, slug) => ({ slug, ...inTeam(t) }) },
  { param: "boardId", path: "/api/boards", body: inTeam },
];

/** Children Umami records from tracking data; a target may simply have none. */
const LISTED: ReadonlyArray<{ param: ChildParam; segment: string }> = [
  { param: "issueId", segment: "errors" },
  { param: "replayId", segment: "replays" },
];

type Found = Pick<SeedReportEntry, "status" | "id" | "error" | "empty">;

interface Session {
  client: HttpClient;
  spec: OpenApiSpec;
  token: string;
  parents: { teamId: string; userId: string };
  now: Date;
  overrides: ProbeOverrides;
  random: (size: number) => Uint8Array;
}

interface Reply {
  status: number;
  body: unknown;
  error?: string;
}

const is2xx = (status: number): boolean => status >= 200 && status < 300;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

async function call(session: Session, req: HttpRequest): Promise<Reply> {
  try {
    return await session.client(req);
  } catch (err) {
    return { status: 0, body: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** A short failure description, including Umami's `{ error: { message } }` when it sends one. */
function failure(reply: Reply, what: string): Found {
  const message = reply.error ?? asRecord(asRecord(reply.body)?.["error"])?.["message"];
  const detail = typeof message === "string" ? `: ${message.slice(0, 200)}` : "";
  return { status: reply.status, error: `${what} failed${detail}` };
}

/** The new id in a create response: `id`, else the first `...Id` field that is not a parent's id. */
function createdId(body: unknown, param: ChildParam, parents: ReadonlySet<string>): string | undefined {
  const rec = asRecord(Array.isArray(body) ? body[0] : body);
  if (!rec) return undefined;
  for (const key of ["id", param, ...Object.keys(rec).filter((k) => k.endsWith("Id"))]) {
    const value = rec[key];
    if (typeof value === "string" && value !== "" && !parents.has(value)) return value;
  }
  return undefined;
}

/** `GET path` as the owner and take the first item's id, from an array or a `{ data: [] }` page. */
async function firstListed(session: Session, path: string): Promise<Found> {
  const reply = await call(session, { method: "GET", path, token: session.token });
  if (!is2xx(reply.status)) return failure(reply, "list");
  const items = Array.isArray(reply.body) ? reply.body : asRecord(reply.body)?.["data"];
  const id = Array.isArray(items) ? asRecord(items[0])?.["id"] : undefined;
  return typeof id === "string" && id !== ""
    ? { status: reply.status, id }
    : { status: reply.status, error: "nothing listed", empty: true };
}

const siteUrl = (template: string, siteId: string): string =>
  template.replace("{websiteId}", encodeURIComponent(siteId));

async function create(session: Session, child: Create, target: Target): Promise<Found> {
  const operation = session.spec.paths?.[child.path]?.["post"];
  if (!operation) return { status: 0, error: "create operation not in the spec" };

  const declared = session.overrides[`POST ${child.path}`];
  const slug = `cc-${Buffer.from(session.random(8)).toString("hex")}`;
  const ids = { ...session.parents, websiteId: target.siteId };
  const built = buildProbeRequest(operation, session.spec.components, ids, session.now, {
    override: { ...declared, body: { ...declared?.body, ...child.body(target, slug) } },
  });
  const path = siteUrl(child.path, target.siteId);
  const query = new URLSearchParams(built.query).toString();
  const reply = await call(session, {
    method: "POST",
    path: query === "" ? path : `${path}?${query}`,
    token: session.token,
    body: built.body,
  });
  if (!is2xx(reply.status)) return failure(reply, "create");

  const id = createdId(reply.body, child.param, new Set(Object.values(ids)));
  if (id !== undefined) return { status: reply.status, id };
  // Some creates answer only `{ ok: true }`: the new child is then the one in the (fresh) list.
  const listed = await firstListed(session, path);
  return listed.id === undefined
    ? { status: reply.status, error: "created, but no id in the response or the list" }
    : listed;
}

const dateWindow = (session: Session): string => `startAt=0&endAt=${session.now.getTime() + CLOCK_SKEW_MS}`;

/** Record one pageview for the site, then find the session and event it produced. */
async function seedActivity(session: Session, target: Target): Promise<Array<[ChildParam, Found]>> {
  const sent = await call(session, {
    method: "POST",
    path: "/api/send",
    headers: { "User-Agent": BROWSER_UA },
    body: {
      type: "event",
      payload: {
        website: target.siteId,
        hostname: "cc-probe.test",
        url: "/",
        title: "cc",
        language: "en-US",
        screen: "1920x1080",
      },
    },
  });
  const rejectedAsBot = asRecord(sent.body)?.["beep"] !== undefined;
  const out: Array<[ChildParam, Found]> = [];
  for (const [param, segment] of [["sessionId", "sessions"], ["eventId", "events"]] as const) {
    if (!is2xx(sent.status)) {
      out.push([param, failure(sent, "/api/send")]);
    } else if (rejectedAsBot) {
      out.push([param, { status: sent.status, error: "/api/send dropped the pageview as bot traffic" }]);
    } else {
      const path = `${siteUrl("/api/websites/{websiteId}", target.siteId)}/${segment}?${dateWindow(session)}`;
      const { empty, ...found } = await firstListed(session, path);
      // We just sent a pageview, so an empty list here is a failure, not "none exists".
      out.push([param, empty ? { ...found, error: "nothing listed after /api/send" } : found]);
    }
  }
  return out;
}

async function seedTarget(session: Session, target: Target): Promise<Array<[ChildParam, Found]>> {
  const out: Array<[ChildParam, Found]> = [];
  for (const child of CREATES) out.push([child.param, await create(session, child, target)]);
  out.push(...(await seedActivity(session, target)));
  for (const { param, segment } of LISTED) {
    const path = `${siteUrl("/api/websites/{websiteId}", target.siteId)}/${segment}?${dateWindow(session)}`;
    out.push([param, await firstListed(session, path)]);
  }
  return out;
}

/**
 * Create one child of each kind, as the owner, under both the private and the team website (and
 * link/pixel/board for the owner and for the team), so hostile probes always aim at someone else's
 * object. Best-effort: failures are recorded in `seedReport`, never thrown. Without spec paths there
 * are no create endpoints to use, so the seed is returned unchanged.
 */
export async function seedChildren(
  client: HttpClient,
  seeded: SeedResult,
  spec: OpenApiSpec,
  { overrides = {}, now = () => new Date(), random = randomBytes }: SeedChildrenOptions = {},
): Promise<SeedResult> {
  if (!spec.paths) return seeded;
  const { identities, resources } = seeded;
  const session: Session = {
    client,
    spec,
    token: identities.owner.token,
    parents: { teamId: resources.team.id, userId: identities.owner.id },
    now: now(),
    overrides,
    random,
  };
  const targets: Target[] = [
    { scope: "private", siteId: resources.privateSite.id },
    { scope: "team", siteId: resources.teamSite.id, teamId: resources.team.id },
  ];

  const children: Children = { private: {}, team: {} };
  const seedReport: SeedReportEntry[] = [];
  for (const target of targets) {
    for (const [param, found] of await seedTarget(session, target)) {
      seedReport.push({ param, scope: target.scope, ...found });
      if (found.id !== undefined) children[target.scope][param] = found.id;
    }
  }
  return { identities, resources: { ...resources, children, seedReport } };
}

/** One line per child: its id, or why there is none. */
export function formatSeedReport(report: readonly SeedReportEntry[]): string[] {
  return report.map((e) =>
    e.id === undefined
      ? `seed ${e.scope} ${e.param} error ${e.status} ${e.error ?? ""}`.trimEnd()
      : `seed ${e.scope} ${e.param} ok ${e.id}`,
  );
}

/** `probe-overrides.json` next to the spec file, or `{}` if there is none. */
export function loadOverrides(specPath: string): ProbeOverrides {
  const path = join(dirname(specPath), "probe-overrides.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as ProbeOverrides) : {};
}

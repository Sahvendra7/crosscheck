/*
 * The `hostile-swap` read oracle. A 200 alone proves nothing: a route may check permission on the
 * attacker's own parent and then query by BOTH ids, answering `null`, `[]` or empty lists. So the
 * body is compared with what the owner gets for the same child.
 */
import { canonicalJson } from "./ledger.js";
import type { HttpClient, HttpRequest, HttpResponse, ProbeVerdict } from "./prober.js";

const EXCERPT_LENGTH = 500;

/** The first characters of a body, for the evidence file. */
export function excerpt(body: unknown): string {
  const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return text.slice(0, EXCERPT_LENGTH);
}

/** `null`, `[]`, `[3 items]`, `{keys}` or the scalar's type. */
export function shapeOf(body: unknown): string {
  if (body === null || body === undefined) return "null";
  if (Array.isArray(body)) return body.length === 0 ? "[]" : `[${body.length} items]`;
  if (typeof body === "object") return `{${Object.keys(body).join(", ")}}`;
  return typeof body;
}

/** Nothing but nulls, blanks, zeros and containers of those. */
export function isEmptyBody(body: unknown): boolean {
  if (body !== null && typeof body === "object") return Object.values(body).every(isEmptyBody);
  return body === null || body === undefined || body === "" || body === 0 || body === false;
}

/** The leaf values telling enough to identify someone's data: long strings and numbers other than 0 and 1. */
function leavesOf(body: unknown, into = new Set<string | number>()): Set<string | number> {
  if (body !== null && typeof body === "object") {
    for (const value of Object.values(body)) leavesOf(value, into);
  } else if ((typeof body === "string" && body.length >= 8) || (typeof body === "number" && body !== 0 && body !== 1)) {
    into.add(body);
  }
  return into;
}

/** Whether `swap` carries something of `owner` that the route's default answer does not. */
function sharesVictimData(swap: unknown, owner: unknown, fallback: unknown): boolean {
  const serialized = canonicalJson(swap);
  if (serialized === canonicalJson(owner ?? null) && serialized !== canonicalJson(fallback ?? null)) return true;
  const victim = leavesOf(owner);
  const usual = leavesOf(fallback);
  return [...leavesOf(swap)].some((leaf) => victim.has(leaf) && !usual.has(leaf));
}

async function attempt(client: HttpClient, req: HttpRequest): Promise<HttpResponse | undefined> {
  try {
    return await client(req);
  } catch {
    return undefined;
  }
}

const succeeded = (res: HttpResponse | undefined): res is HttpResponse =>
  res !== undefined && res.status >= 200 && res.status < 300;

export interface SwapReadInput {
  client: HttpClient;
  /** Body of the swap probe's 2xx answer. */
  swapBody: unknown;
  /** The owner's child id(s) the swap probe asked for. */
  childIds: readonly string[];
  /** The same request through the owner's own parent, as the owner. */
  ownerRequest: HttpRequest;
  /** The swap request for a child that does not exist: the route's empty/default answer. */
  absentRequest: HttpRequest;
}

export interface SwapJudgement {
  verdict: ProbeVerdict;
  reason: string;
  /** Shape of a swap body that leaked nothing. */
  shape?: string;
  /** Excerpt of the owner's comparison read, when it answered. */
  ownerBody?: string;
}

export async function judgeSwapRead(input: SwapReadInput): Promise<SwapJudgement> {
  const { client, swapBody, childIds } = input;
  const owner = await attempt(client, input.ownerRequest);
  const seen = owner ? { ownerBody: excerpt(owner.body) } : {};
  const leaked: SwapJudgement = { verdict: "breach", reason: "victim_data_returned", ...seen };
  const scoped: SwapJudgement = { verdict: "pass", reason: "scoped_empty", shape: shapeOf(swapBody), ...seen };

  const text = canonicalJson(swapBody ?? null);
  if (childIds.some((id) => text.includes(id))) return leaked;
  if (isEmptyBody(swapBody)) return scoped;
  // Without the owner's answer a non-empty body cannot be cleared.
  if (!succeeded(owner)) return { verdict: "broken", reason: "readback_failed", ...seen };
  const absent = await attempt(client, input.absentRequest);
  const fallback = succeeded(absent) ? absent.body : undefined;
  return sharesVictimData(swapBody, owner.body, fallback) ? leaked : scoped;
}

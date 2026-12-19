import { createHash } from "node:crypto";

/** Keeps `cc-<id>-<profile>` within Tirion's 128-character session id limit. */
const MAX_CLEANED_LENGTH = 96;

/**
 * A unit id made safe for a git ref, a file name and a Tirion session id. The suffix is the first
 * 8 hex chars of the raw id's sha256, so ids that clean to the same text stay distinct.
 */
export function safeUnitId(unitId: string): string {
  const cleaned = unitId
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[-.]+/, "")
    .slice(0, MAX_CLEANED_LENGTH)
    .replace(/(?<![-.])[-.]+$/, "");
  const hash = createHash("sha256").update(unitId).digest("hex").slice(0, 8);
  return `${cleaned === "" ? "unit" : cleaned}-${hash}`;
}

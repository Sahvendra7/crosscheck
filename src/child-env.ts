/** Fall back to the host when the call does not set them. macOS needs USER/LOGNAME/TMPDIR for the keychain sign-in. */
const HOST_ENV = ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR"] as const;
const CALL_ONLY_ENV = ["TIRION_BUILD_PROVIDER_PROFILE", "TIRION_BUILD_BASE_MODEL"] as const;
export const SECRET_ENV = "GEMINI_API_KEY";

/** `google-<N>` (N >= 2) is a ladder alias: Tirion's `google` profile, signed in with the host's GEMINI_API_KEY_<N>. */
const GOOGLE_ALIAS_RE = /^google-([2-9]\d*)$/;

/** The host variable holding an alias tier's Gemini key; undefined for every other profile. */
export function aliasKeyName(profile: string | undefined): string | undefined {
  const n = GOOGLE_ALIAS_RE.exec(profile ?? "")?.[1];
  return n === undefined ? undefined : `${SECRET_ENV}_${n}`;
}

/**
 * Exactly the variables a Tirion child may see: PATH, HOME, USER, LOGNAME, TMPDIR (from the call,
 * falling back to the host) and the two TIRION_BUILD_* values, plus GEMINI_API_KEY only when the host sets it.
 * Everything else (GITHUB_TOKEN, GH_TOKEN, SONAR_TOKEN, ...) is dropped.
 *
 * For a `google-<N>` alias the child sees profile `google`, and its GEMINI_API_KEY is the host's
 * GEMINI_API_KEY_<N>, or nothing when that is unset: never another key.
 */
export function buildSandboxEnv(
  callEnv: Record<string, string | undefined>,
  hostEnv: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of HOST_ENV) {
    const value = callEnv[key] ?? hostEnv[key];
    if (value !== undefined) out[key] = value;
  }
  for (const key of CALL_ONLY_ENV) {
    const value = callEnv[key];
    if (value !== undefined) out[key] = value;
  }
  const keyName = aliasKeyName(out["TIRION_BUILD_PROVIDER_PROFILE"]);
  if (keyName !== undefined) out["TIRION_BUILD_PROVIDER_PROFILE"] = "google";
  const secret = hostEnv[keyName ?? SECRET_ENV];
  if (secret !== undefined && secret !== "") out[SECRET_ENV] = secret;
  return out;
}

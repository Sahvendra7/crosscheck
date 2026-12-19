/** Fall back to the host when the call does not set them. macOS needs USER/LOGNAME/TMPDIR for the keychain sign-in. */
const HOST_ENV = ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR"] as const;
const CALL_ONLY_ENV = ["TIRION_BUILD_PROVIDER_PROFILE", "TIRION_BUILD_BASE_MODEL"] as const;
export const SECRET_ENV = "GEMINI_API_KEY";

/**
 * Exactly the variables a Tirion child may see: PATH, HOME, USER, LOGNAME, TMPDIR (from the call,
 * falling back to the host) and the two TIRION_BUILD_* values, plus GEMINI_API_KEY only when the host sets it.
 * Everything else (GITHUB_TOKEN, GH_TOKEN, SONAR_TOKEN, ...) is dropped.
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
  const secret = hostEnv[SECRET_ENV];
  if (secret !== undefined && secret !== "") out[SECRET_ENV] = secret;
  return out;
}

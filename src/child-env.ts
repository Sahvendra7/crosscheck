const ALLOWED_CALL_ENV = ["PATH", "HOME", "TIRION_BUILD_PROVIDER_PROFILE", "TIRION_BUILD_BASE_MODEL"] as const;
export const SECRET_ENV = "GEMINI_API_KEY";

/**
 * Exactly the variables a Tirion child may see: PATH, HOME and the two TIRION_BUILD_* values
 * (from the call, falling back to the host for PATH/HOME), plus GEMINI_API_KEY only when the host sets it.
 * Everything else (GITHUB_TOKEN, GH_TOKEN, SONAR_TOKEN, ...) is dropped.
 */
export function buildSandboxEnv(
  callEnv: Record<string, string | undefined>,
  hostEnv: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ALLOWED_CALL_ENV) {
    const value = callEnv[key] ?? (key === "PATH" || key === "HOME" ? hostEnv[key] : undefined);
    if (value !== undefined) out[key] = value;
  }
  const secret = hostEnv[SECRET_ENV];
  if (secret !== undefined && secret !== "") out[SECRET_ENV] = secret;
  return out;
}

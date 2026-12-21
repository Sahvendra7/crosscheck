import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

interface Manifest {
  dependencies: Record<string, string>;
  packages?: Record<string, { dependencies?: Record<string, string> }>;
}

describe("repository configuration", () => {
  it("installs in CI without running install scripts", () => {
    const installs = read(".github/workflows/sonar.yml").match(/npm (ci|install)\b.*/g);
    expect(installs).toEqual(["npm ci --ignore-scripts"]);
  });

  it("does not depend on the unused omega SDK", () => {
    const manifest = JSON.parse(read("package.json")) as Manifest;
    const lock = JSON.parse(read("package-lock.json")) as Manifest;
    expect(lock.packages?.[""]?.dependencies).toEqual(manifest.dependencies);
    expect(read("package-lock.json")).not.toMatch(/omega-sdk|omega-studio-protocol/);
  });
});

import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { applySafeFixes } from "../server/engine/fixer.js";
import { bundleId } from "../server/engine/verification.js";

describe("fix completion boundary", () => {
  it("does not equate a clean scan with verified behavior", () => {
    const result = applySafeFixes(DEMO_FILES);
    expect(result.report.score).toBe(100);
    expect(result.verification).toMatchObject({
      scope: "static_only", status: "awaiting_runtime", canClaimFixed: false, canArchive: false,
      bundleId: bundleId(result.files),
    });
    expect(result.verification.fixes).toHaveLength(5);
    expect(result.verification.fixes.every((fix) => fix.status === "awaiting_runtime")).toBe(true);
    expect(result.verification.checks.filter((check) => check.status === "not_run").map((check) => check.id))
      .toEqual(["build", "tests", "runtime", "browser"]);
  });

  it("never marks a runtime-crashing bundle fixed even when the static rules pass", () => {
    const files = { ...DEMO_FILES, "server/index.js": "throw new Error('runtime failure');\n" + DEMO_FILES["server/index.js"] };
    const result = applySafeFixes(files);
    expect(result.report.score).toBe(100);
    expect(result.files["server/index.js"]).toContain("runtime failure");
    expect(result.verification.canClaimFixed).toBe(false);
    expect(result.verification.canArchive).toBe(false);
    expect(result.verification.checks.find((check) => check.id === "runtime")?.status).toBe("not_run");
  });

  it("keeps a partially repaired finding open", () => {
    const files = { ...DEMO_FILES, "server/index.js": DEMO_FILES["server/index.js"].replace("const PORT = 3000;", "const PORT = choosePort();") };
    const result = applySafeFixes(files);
    expect(result.applied.some((fix) => fix.ruleId === "RUNTIME_PORT")).toBe(true);
    expect(result.verification.status).toBe("blocked");
    expect(result.verification.fixes.find((fix) => fix.findingId === "RUNTIME_PORT:server/index.js")?.status).toBe("still_detected");
    expect(result.verification.canArchive).toBe(false);
  });

  it("does not ignore warnings just because report.ready is true", () => {
    const files = { ...DEMO_FILES };
    delete files[".env.example"];
    const result = applySafeFixes(files);
    expect(result.report.ready).toBe(true);
    expect(result.report.counts.warnings).toBeGreaterThan(0);
    expect(result.verification.status).toBe("blocked");
    expect(result.verification.checks[0].status).toBe("failed");
  });

  it("binds the report to exact contents and paths regardless of input key order", () => {
    const original = bundleId(DEMO_FILES);
    expect(bundleId(Object.fromEntries(Object.entries(DEMO_FILES).reverse()))).toBe(original);
    expect(bundleId({ ...DEMO_FILES, "README.md": "changed" })).not.toBe(original);
    expect(bundleId({ ...DEMO_FILES, "new.txt": "" })).not.toBe(original);
    const removed = { ...DEMO_FILES };
    delete removed["README.md"];
    expect(bundleId(removed)).not.toBe(original);
  });

  it("does not reuse evidence or invent fixes on a second run", () => {
    const first = applySafeFixes(DEMO_FILES);
    const second = applySafeFixes(first.files);
    expect(second.applied).toHaveLength(0);
    expect(second.verification.fixes).toHaveLength(0);
    expect(second.verification.canClaimFixed).toBe(false);
  });
});

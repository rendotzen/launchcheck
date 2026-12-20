import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { applySafeFixes } from "../server/engine/fixer.js";
import { publicReport, scanFiles } from "../server/engine/scanner.js";

describe("LaunchCheck preflight", () => {
  it("finds the four deployment blockers and one warning in the demo", () => {
    const report = scanFiles(DEMO_FILES);
    expect(report.ready).toBe(false);
    expect(report.verdict).toBe("blocked");
    expect(report.counts).toEqual({ blockers: 4, warnings: 1, passed: 3 });
    expect(report.findings.filter((f) => f.severity === "blocker").map((f) => f.ruleId).sort()).toEqual([
      "ENV_LOCALHOST", "PKG_START", "RUNTIME_PORT", "RUNTIME_STATIC",
    ]);
    expect(report.findings.find((f) => f.ruleId === "ENV_UNDECLARED")?.evidence).toContain("APP_NAME");
  });

  it("applies safe fixes, resolves every finding, and emits a patch", () => {
    const result = applySafeFixes(DEMO_FILES);
    expect(result.report.ready).toBe(true);
    expect(result.report.verdict).toBe("ready");
    expect(result.report.score).toBe(100);
    expect(result.report.counts).toEqual({ blockers: 0, warnings: 0, passed: 8 });
    expect(result.applied.map((a) => a.ruleId).sort()).toEqual(["ENV_LOCALHOST", "ENV_UNDECLARED", "PKG_START", "RUNTIME_PORT", "RUNTIME_STATIC"]);
    expect(result.files["package.json"]).toContain('"start": "node server/index.js"');
    expect(result.files["server/index.js"]).toContain("process.env.PORT || 3000");
    expect(result.files["server/index.js"]).toContain("'0.0.0.0'");
    expect(result.files["server/index.js"]).not.toContain("../public");
    expect(result.files[".env.production"]).toBe("VITE_API_URL=\n");
    expect(result.files[".env.example"]).toContain("APP_NAME=\n");
    expect(result.diff).toContain("--- a/server/index.js");
    expect(result.diff).toContain("+++ b/server/index.js");
  });

  it("does not change the original bundle", () => {
    const copy = structuredClone(DEMO_FILES);
    applySafeFixes(copy);
    expect(copy).toEqual(DEMO_FILES);
  });

  it("flags secret-like public Vite variables without auto-fixing them", () => {
    const report = scanFiles({ ...DEMO_FILES, ".env.production": "VITE_STRIPE_SECRET_KEY=not-a-real-key\n" });
    const hit = report.findings.find((f) => f.ruleId === "SECRET_EXPOSURE");
    expect(hit?.severity).toBe("blocker");
    expect(hit?.autofix).toBe(false);
    expect(hit?.evidence).not.toContain("not-a-real-key");
  });

  it("does not claim a loopback-only listener is ready", () => {
    const report = scanFiles({ ...DEMO_FILES, "server/index.js": DEMO_FILES["server/index.js"].replace("const PORT = 3000;", "const PORT = process.env.PORT || 3000;") });
    expect(report.findings.some((f) => f.ruleId === "RUNTIME_PORT")).toBe(true);
  });

  it("strips private repair instructions from public reports", () => {
    const pub = publicReport(scanFiles(DEMO_FILES));
    expect(JSON.stringify(pub)).not.toContain('"repair"');
    expect(pub.findings.filter((f) => f.autofix).length).toBeGreaterThan(0);
  });
});

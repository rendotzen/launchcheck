import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { applySafeFixes } from "../server/engine/fixer.js";
import { scanFiles } from "../server/engine/scanner.js";

describe("optional deployment preflight", () => {
  it("reports not_run, never passed, when the optional preflight is skipped", () => {
    const report = scanFiles(DEMO_FILES);
    expect(report.deploymentPreflight).toMatchObject({ scope: "static_bundle", status: "not_run", ranAt: null });
    expect(report.deploymentPreflight.checks.length).toBeGreaterThan(0);
    expect(report.deploymentPreflight.checks.every((check) => check.status === "not_run")).toBe(true);
    expect(report.deploymentPreflight.checks.every((check) => /not selected|not a passed/i.test(check.detail))).toBe(true);
  });

  it("reports static deployment-contract failures when selected before repair", () => {
    const report = scanFiles(DEMO_FILES, { runDeploymentPreflight: true });
    expect(report.deploymentPreflight.status).toBe("failed");
    expect(report.deploymentPreflight.ranAt).toEqual(expect.any(String));
    expect(report.deploymentPreflight.checks.find((check) => check.id === "render-blueprint")?.status).toBe("passed");
    expect(report.deploymentPreflight.checks.find((check) => check.id === "health-route")?.status).toBe("passed");
    expect(report.deploymentPreflight.checks.find((check) => check.id === "production-network")?.status).toBe("failed");
    expect(report.deploymentPreflight.checks.find((check) => check.id === "runtime-binding")?.status).toBe("failed");
  });

  it("can pass the static preflight after deterministic repairs without claiming runtime verification", () => {
    const result = applySafeFixes(DEMO_FILES, { runDeploymentPreflight: true });
    expect(result.report.deploymentPreflight.status).toBe("passed");
    expect(result.report.deploymentPreflight.checks.every((check) => check.status === "passed")).toBe(true);
    expect(result.verification).toMatchObject({ scope: "static_only", canClaimFixed: false, canArchive: false, status: "awaiting_runtime" });
  });

  it("fails the preflight for a missing Render blueprint", () => {
    const files = { ...DEMO_FILES };
    delete files["render.yaml"];
    const report = scanFiles(files, { runDeploymentPreflight: true });
    expect(report.deploymentPreflight.status).toBe("failed");
    expect(report.deploymentPreflight.checks.find((check) => check.id === "render-blueprint")?.status).toBe("failed");
  });

  it("does not pass a declared health path when no matching route can be confirmed", () => {
    const files = { ...DEMO_FILES, "server/index.js": "const express = require('express');\nconst app = express();\napp.listen(process.env.PORT || 3000, '0.0.0.0');\n" };
    const report = scanFiles(files, { runDeploymentPreflight: true });
    expect(report.deploymentPreflight.checks.find((check) => check.id === "health-route")).toMatchObject({ status: "failed" });
  });
});

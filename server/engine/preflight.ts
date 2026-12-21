import type { DeploymentPreflightCheck, DeploymentPreflightResult, FileMap, ScanReport } from "./types.js";

export type DeploymentPreflightInput = Pick<ScanReport, "findings" | "passed" | "stack"> & { files?: FileMap };

const CHECKS = [
  { id: "render-blueprint", title: "Render blueprint", findingRules: ["RENDER_SERVICE", "RENDER_INVALID"], passedIds: [], missing: "No render.yaml blueprint was included." },
  { id: "build-and-start", title: "Build and start contract", findingRules: ["PKG_BUILD", "PKG_START", "RENDER_BUILD", "PKG_MISSING", "PKG_INVALID"], passedIds: ["PKG_BUILD", "PKG_START"], missing: "Build or start commands could not be confirmed." },
  { id: "runtime-binding", title: "Runtime binding and static output", findingRules: ["RUNTIME_ENTRY", "RUNTIME_LISTEN", "RUNTIME_PORT", "RUNTIME_STATIC"], passedIds: ["RUNTIME_PORT", "RUNTIME_STATIC"], missing: "The production listener and static output were not confirmed." },
  { id: "production-network", title: "Production network configuration", findingRules: ["ENV_LOCALHOST"], passedIds: ["ENV_PRODUCTION"], missing: "Production network configuration was not confirmed." },
  { id: "health-route", title: "Configured health route", findingRules: ["RUNTIME_HEALTH"], passedIds: ["RUNTIME_HEALTH"], missing: "No configured Render health path was found to verify." },
  { id: "secret-boundary", title: "Public secret exposure", findingRules: ["SECRET_EXPOSURE"], passedIds: ["SECRET_EXPOSURE"], missing: "The public secret boundary was not confirmed." },
] as const;

export function skippedDeploymentPreflight(): DeploymentPreflightResult {
  return {
    scope: "static_bundle",
    status: "not_run",
    ranAt: null,
    checks: CHECKS.map((check) => ({
      id: check.id,
      title: check.title,
      status: "not_run",
      detail: "Deployment preflight was not selected. This is not a passed check.",
    })),
  };
}

/**
 * Runs only static deployment-contract checks from the current bundle. It never
 * contacts Render and never marks remote deployment or runtime behavior verified.
 */
export function runDeploymentPreflight(report: DeploymentPreflightInput): DeploymentPreflightResult {
  const checks: DeploymentPreflightCheck[] = CHECKS.map((check) => {
    const failedFindings = report.findings.filter((finding) => (check.findingRules as readonly string[]).includes(finding.ruleId));
    if (failedFindings.length) {
      return {
        id: check.id,
        title: check.title,
        status: "failed",
        detail: failedFindings.map((finding) => finding.title).join(" · "),
      };
    }

    if (check.id === "render-blueprint") {
      return report.stack.target === "Render"
        ? { id: check.id, title: check.title, status: "passed", detail: "A web service is declared in render.yaml. Nothing was deployed or contacted." }
        : { id: check.id, title: check.title, status: "failed", detail: check.missing };
    }

    const passedEvidence = report.passed.some((item) => (check.passedIds as readonly string[]).includes(item.id));
    if (passedEvidence) {
      return {
        id: check.id,
        title: check.title,
        status: "passed",
        detail: check.id === "health-route"
          ? "The configured health route exists in the server entry. It was not requested over HTTP."
          : "The supported static deployment rule passed for this bundle.",
      };
    }

    // These checks are conditional on a relevant configuration being present.
    // An absent optional health route is not silently reported as passed.
    if (check.id === "health-route") {
      const declaresHealthPath = /(?:^|\n)\s*healthCheckPath\s*:/.test(report.files?.["render.yaml"] ?? "");
      return declaresHealthPath
        ? { id: check.id, title: check.title, status: "failed", detail: "render.yaml declares a health path, but a matching server route could not be confirmed." }
        : { id: check.id, title: check.title, status: "passed", detail: "No custom Render health path was declared, so no health-route finding applies." };
    }

    return { id: check.id, title: check.title, status: "failed", detail: check.missing };
  });

  return {
    scope: "static_bundle",
    status: checks.some((check) => check.status === "failed") ? "failed" : "passed",
    ranAt: new Date().toISOString(),
    checks,
  };
}

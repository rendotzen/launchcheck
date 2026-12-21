import { createHash } from "node:crypto";
import { scanFiles } from "./scanner.js";
import type { AppliedFix, FileMap, FixVerification } from "./types.js";

/** Identifies the exact supplied bundle; not a signature or runtime attestation. */
export function bundleId(files: FileMap): string {
  const entries = Object.keys(files).sort().map((file) => [file, files[file]]);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

/**
 * Completion boundary for the current scanner. It never accepts an agent's
 * "done" message, client-supplied verification, or a clean scan as runtime proof.
 * A trusted execution runner is required before verified/archive can be enabled.
 */
export function verifyStaticFixes(files: FileMap, applied: AppliedFix[]): FixVerification {
  const report = scanFiles(files);
  const hasFindings = report.findings.length > 0;
  return {
    bundleId: bundleId(files),
    checkedAt: report.scannedAt,
    scope: "static_only",
    status: hasFindings ? "blocked" : "awaiting_runtime",
    canClaimFixed: false,
    canArchive: false,
    checks: [
      {
        id: "static", title: "Supported source and configuration checks",
        status: hasFindings ? "failed" : "passed",
        detail: hasFindings
          ? `${report.counts.blockers} blockers and ${report.counts.warnings} warnings remain in the static scan.`
          : "No findings remain in the supported static rules. This does not prove runtime behavior.",
      },
      { id: "build", title: "Production build", status: "not_run", detail: "The patched project has not been installed or built by this scan." },
      { id: "tests", title: "Acceptance and regression tests", status: "not_run", detail: "Issue-specific acceptance scenarios and regression tests have not run." },
      { id: "runtime", title: "Startup and health checks", status: "not_run", detail: "The patched application has not been started or probed by this scan." },
      { id: "browser", title: "Browser walkthrough", status: "not_run", detail: "No browser has exercised the repaired user journey or checked its network responses." },
    ],
    fixes: applied.map((fix) => ({
      findingId: fix.findingId, title: fix.title, file: fix.file,
      status: report.findings.some((finding) => finding.id === fix.findingId) ? "still_detected" : "awaiting_runtime",
    })),
  };
}

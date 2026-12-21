import { Download, ShieldCheck } from "lucide-react";
import type { FixVerification } from "../types";

export default function VerificationPanel({ verification, onDownload }: { verification: FixVerification; onDownload: () => void }) {
  const passed = verification.status === "passed";
  const resolved = verification.fixes.filter((fix) => fix.status === "resolved_static").length;
  return (
    <section className="verification-panel card" aria-labelledby="verification-title">
      <div className="verification-heading">
        <div><div className="micro-label">FIX VERIFICATION</div><h2 id="verification-title"><ShieldCheck size={19} /> {passed ? "Static verification passed" : "Verification incomplete"}</h2></div>
        <span className="verification-status">{passed ? `${resolved} fix${resolved === 1 ? "" : "es"} resolved in static rescan` : "0 verified fixes"}</span>
      </div>
      {passed ? (
        <p>The workflow applied these changes and re-scanned the bundle. Static checks passed; build, tests, runtime, and browser checks were not run. This evidence unlocks Archive for the change in the Workflow view.</p>
      ) : (
        <p>Changes were applied to the source. The application has not been built, started, or exercised in a browser by this scan. These changes cannot be marked fixed or archived yet.</p>
      )}
      <ul className="verification-checks">
        {verification.checks.map((check) => (
          <li key={check.id}><div><strong>{check.title}</strong><p>{check.detail}</p></div><span className={`verification-status is-${check.status}`}>{check.status === "passed" ? "Passed" : check.status === "failed" ? "Findings remain" : "Not run"}</span></li>
        ))}
      </ul>
      <details className="verification-fixes">
        <summary>Review {verification.fixes.length} applied change{verification.fixes.length === 1 ? "" : "s"}</summary>
        <ul>{verification.fixes.map((fix) => <li key={fix.findingId}><strong>{fix.title}</strong><span>{fix.file} · {fix.status === "still_detected" ? "Still detected in rescan" : fix.status === "resolved_static" ? "No longer detected in the static rescan" : "Not detected in rescan; runtime verification pending"}</span></li>)}</ul>
      </details>
      <div className="verification-footer"><code title={verification.bundleId}>Bundle: {verification.bundleId.slice(0, 12)}</code><button className="btn btn-secondary btn-small" onClick={onDownload}><Download size={15} /> Download verification report</button></div>
    </section>
  );
}

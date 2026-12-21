import { CheckCircle2, Cpu, LoaderCircle, LockKeyhole, RefreshCw, Sparkles } from "lucide-react";
import type { AdvisorBrief, ModelInfo, ScanReport } from "../types";

interface Props {
  models: ModelInfo[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  onGenerate: () => void;
  loading: boolean;
  brief: AdvisorBrief | null;
  error: string | null;
  report: ScanReport;
  aiConfigured: boolean | null;
}

function localBrief(report: ScanReport): AdvisorBrief {
  if (!report.ready) {
    return {
      headline: report.counts.blockers + " blocker" + (report.counts.blockers === 1 ? "" : "s") + " still stand between this build and launch.",
      summary: "The deterministic preflight found issues that can stop the service from booting, serving the frontend, or reaching its API. Apply the supported fixes, then rerun every check.",
      priorities: report.findings.filter((f) => f.severity === "blocker").slice(0, 3).map((f) => ({ title: f.title, action: f.fixSummary, why: f.impact })),
      model: { id: "local", label: "Local rules", vendor: "Spec Screen" }, grounded: true,
    };
  }
  return {
    headline: report.counts.warnings ? "Preflight is nearly clear." : "Preflight is clear. Verify the live path.",
    summary: `${report.counts.warnings ? "Warnings remain in the static scan." : "The supported static checks passed."} Build, acceptance tests, runtime, and browser checks have not run. Changes remain unverified until those checks pass.`,
    priorities: report.findings.slice(0, 3).map((f) => ({ title: f.title, action: f.fixSummary, why: f.impact })).concat(
      report.findings.length ? [] : [{ title: "Smoke-test the deployed path", action: "Open the Render URL, load the page, and submit one task through the API.", why: "Static checks cannot prove runtime behavior in the hosting environment." }],
    ),
    model: { id: "local", label: "Local rules", vendor: "Spec Screen" }, grounded: true,
  };
}

export default function AdvisorPanel({ models, selectedModel, onSelectModel, onGenerate, loading, brief, error, report, aiConfigured }: Props) {
  const displayed = brief ?? (error || aiConfigured === false ? localBrief(report) : null);
  const selected = models.find((m) => m.id === selectedModel);
  return (
    <aside className="advisor-panel card" aria-label="AI launch brief">
      <div className="advisor-heading">
        <div className="advisor-title-row"><span className="advisor-icon"><Sparkles size={18} /></span><div><div className="micro-label">AI LAUNCH BRIEF</div><h2>What should we fix first?</h2></div></div>
        <span className="grounded-pill"><CheckCircle2 size={13} /> Grounded</span>
      </div>
      <p className="advisor-intro">Turns the deterministic report into a short launch memo. It explains the verdict and cannot change it.</p>

      <label className="model-label" htmlFor="advisor-model">Explainer model</label>
      <div className="model-select-wrap">
        <Cpu size={17} />
        <select id="advisor-model" value={selectedModel} onChange={(event) => onSelectModel(event.target.value)} disabled={loading}>
          {models.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.vendor}</option>)}
        </select>
      </div>
      <div className="advisor-policy"><span><i /> Standard inference only</span><span>No Ultra-fast</span></div>

      <button className="btn btn-ai" onClick={onGenerate} disabled={loading || !selectedModel}>
        {loading ? <LoaderCircle className="spin" size={18} /> : brief ? <RefreshCw size={17} /> : <Sparkles size={17} />}
        {loading ? selected?.label + " is reviewing…" : brief ? "Refresh launch brief" : "Generate launch brief"}
      </button>

      {loading && (
        <div className="brief-skeleton" aria-label="Generating launch brief">
          <div className="skeleton-line w-70" /><div className="skeleton-line w-100" /><div className="skeleton-line w-90" />
          <div className="skeleton-card" /><div className="skeleton-card" />
        </div>
      )}

      {!loading && displayed && (
        <div className="brief-content" aria-live="polite">
          {(error || aiConfigured === false) && (
            <div className="fallback-notice"><LockKeyhole size={14} /><span>{aiConfigured === false ? "AI key is not configured on this server. Showing the local rules brief." : "The model request failed. Showing the local rules brief."}</span></div>
          )}
          <div className="brief-model-tag"><span>{displayed.model.vendor}</span><span>{displayed.model.label}</span></div>
          <h3>{displayed.headline}</h3>
          <p className="brief-summary">{displayed.summary}</p>
          <div className="brief-priorities">
            {displayed.priorities.map((item, index) => (
              <div className="brief-priority" key={item.title + index}>
                <span className="priority-number">{String(index + 1).padStart(2, "0")}</span>
                <div><strong>{item.title}</strong><p>{item.action}</p><small>{item.why}</small></div>
              </div>
            ))}
          </div>
          {error && <details className="error-details"><summary>Technical detail</summary><code>{error}</code></details>}
          <div className="brief-footer"><LockKeyhole size={13} /> Only finding metadata is sent to Fireworks.</div>
        </div>
      )}

      {!loading && !displayed && (
        <div className="brief-empty">
          <div className="brief-orbit"><Sparkles size={22} /><i /><i /><i /></div>
          <strong>Your launch memo appears here.</strong>
          <p>Pick Kimi K3.1 Pro for a more considered explanation or DeepSeek V4.1 Flash for a fast triage note.</p>
        </div>
      )}
    </aside>
  );
}

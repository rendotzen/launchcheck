import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Clock3,
  FileSearch,
  Lightbulb,
  LoaderCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type { LiveStatus, ProjectState, ProjectView, WorkflowFocus } from "../types";
import ArchitectureDiagram from "./ArchitectureDiagram";

interface Props {
  project: ProjectState;
  busyAction: string | null;
  liveStatus: LiveStatus;
  liveCheckedAt: string | null;
  archivedCount: number;
  pendingMergeCount: number;
  onTogglePreflight: (enabled: boolean) => void;
  onToggleDocDrift: (enabled: boolean) => void;
  onToggleBrainstorm: (show: boolean) => void;
  onRunScan: () => void;
  onOpenView: (view: ProjectView) => void;
  onOpenWorkflowStage: (stage: WorkflowFocus) => void;
}

function preflightLabel(status: ProjectState["report"]["deploymentPreflight"]["status"]) {
  if (status === "passed") return "Static checks passed";
  if (status === "failed") return "Issues found";
  return "Not run";
}

/** Map legacy and current Brainstorm/Propose stage labels into the task rings. */
function brainstormBucket(stage: string): "brainstorm" | "propose" | "other" {
  if (stage === "explore" || stage === "brainstorm") return "brainstorm";
  if (stage === "proposal" || stage === "propose") return "propose";
  return "other";
}

export default function OverviewView({ project, busyAction, liveStatus, liveCheckedAt, archivedCount, pendingMergeCount, onTogglePreflight, onToggleDocDrift, onToggleBrainstorm, onRunScan, onOpenView, onOpenWorkflowStage }: Props) {
  const { report, source } = project;
  const drift = report.documentationDrift;
  const preflight = report.deploymentPreflight;
  const brainstormItems = report.brainstormItems.filter((item) => brainstormBucket(String(item.stage)) === "brainstorm");
  const proposalItems = report.brainstormItems.filter((item) => brainstormBucket(String(item.stage)) === "propose");
  const blockerLabel = report.counts.blockers === 1 ? "blocker" : "blockers";
  const warningLabel = report.counts.warnings === 1 ? "warning" : "warnings";
  const driftLabel = drift.status === "not_run" ? "Not run" : drift.driftCount === 0 ? "No drift found" : `${drift.driftCount} drift item${drift.driftCount === 1 ? "" : "s"}`;
  const totalChecks = report.counts.passed + report.findings.length;
  const passRate = totalChecks === 0 ? 0 : Math.round((report.counts.passed / totalChecks) * 100);
  const scanTone = report.counts.blockers > 0 ? "danger" : report.counts.warnings > 0 ? "warning" : "success";
  const driftTone = drift.status === "not_run" ? "neutral" : drift.driftCount > 0 ? "warning" : "success";
  const driftProgress = drift.status === "not_run" ? 0 : drift.driftCount === 0 ? 100 : Math.min(100, drift.driftCount * 20);
  const brainstormTotal = Math.max(1, report.brainstormItems.length);
  const snapshotLabel = (() => {
    const date = new Date(report.scannedAt);
    if (Number.isNaN(date.getTime())) return "Unknown";
    return date.toLocaleString([], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  })();
  const matrixNodes = [
    { id: "scan", position: "tl", label: "Scan findings", count: report.findings.length, note: `${report.counts.blockers} ${blockerLabel} · ${report.counts.warnings} ${warningLabel}`, tone: scanTone, progress: passRate, action: () => onOpenView("scan"), actionLabel: "Open Find and Fix" },
    { id: "drift", position: "bl", label: "Drift", count: drift.status === "not_run" ? "—" : drift.driftCount, note: drift.status === "not_run" ? "Not run" : "Implementation vs docs", tone: driftTone, progress: driftProgress, action: () => onOpenWorkflowStage("drift"), actionLabel: "Open documentation drift" },
    { id: "brainstorm", position: "tm", label: "Brainstorm", count: brainstormItems.length, note: "Brainstorm pending", tone: brainstormItems.length ? "info" : "neutral", progress: report.brainstormItems.length ? (brainstormItems.length / brainstormTotal) * 100 : 0, action: () => onOpenWorkflowStage("brainstorm"), actionLabel: "Open brainstorm items" },
    { id: "propose", position: "tr", label: proposalItems.length > 0 ? "Proposals" : "Propose", count: proposalItems.length, note: proposalItems.length > 0 ? "Pending proposals" : "No proposals pending", tone: proposalItems.length ? "warning" : "neutral", progress: report.brainstormItems.length ? (proposalItems.length / brainstormTotal) * 100 : 0, action: () => onOpenWorkflowStage("propose"), actionLabel: "Open pending proposals" },
    { id: "merge", position: "bm", label: "Merge pending", count: pendingMergeCount, note: pendingMergeCount ? "Ready to integrate" : "Nothing waiting", tone: pendingMergeCount ? "warning" : "success", progress: 100, action: () => onOpenWorkflowStage("verify"), actionLabel: "Open pending merges" },
    { id: "archive", position: "br", label: "Archived", count: archivedCount, note: archivedCount ? "Changes archived" : "Nothing archived", tone: archivedCount ? "success" : "neutral", progress: archivedCount ? 100 : 0, action: () => onOpenWorkflowStage("archive"), actionLabel: "Open archived changes" },
  ];

  return (
    <div className="overview-view">
      <section className="overview-dashboard card" aria-labelledby="project-summary-title">
        <div className="overview-dashboard-head">
          <div>
            <h1 id="project-summary-title">{project.name}</h1>
            <p className="overview-description">{project.description}</p>
          </div>
          <div className="overview-snapshot">
            <Clock3 size={14} />
            <span>Snapshot {snapshotLabel}</span>
            {liveStatus === "live" && <em><i />Live</em>}
          </div>
        </div>

        <div className="circle-matrix" aria-label="Project health dashboard">
          {matrixNodes.map((node) => (
            <article key={node.id} className={`matrix-node is-${node.position} is-${node.tone}`} style={{ "--node-progress": `${Math.max(0, Math.min(100, node.progress))}%` } as React.CSSProperties}>
              <div className="matrix-disc">
                <div className="matrix-disc-copy">
                  <span className="matrix-disc-count">{node.count}</span>
                  <strong className="matrix-disc-label">{node.label}</strong>
                  <small className="matrix-disc-note">{node.note}</small>
                </div>
              </div>
              <button type="button" className="matrix-play" onClick={node.action} aria-label={node.actionLabel} title={node.actionLabel}>
                <Play size={14} fill="currentColor" />
              </button>
            </article>
          ))}

          <div className={`circle-matrix-hub is-${report.verdict}`} style={{ "--score": report.score } as React.CSSProperties} role="group" aria-label={`Readiness score ${report.score} out of 100`}>
            <div className="circle-hub-ring">
              <div className="circle-hub-inner">
                <strong>{report.score}<small>/100</small></strong>
                <button type="button" className="hub-scan-button" onClick={onRunScan} disabled={busyAction !== null} aria-label="Scan project again">
                  {busyAction === "scan" ? <LoaderCircle className="spin" size={13} /> : <RefreshCw size={13} />}
                  {busyAction === "scan" ? "Scanning…" : "Scan"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="overview-main-grid">
        <div className="overview-primary-column">
          <ArchitectureDiagram
            code={report.architecture.mermaid}
            projectId={project.id}
            summary={report.architecture.summary}
            features={report.architecture.features}
            live={liveStatus === "live" || liveStatus === "syncing"}
            generatedAt={report.architecture.generatedAt}
            checkedAt={liveCheckedAt}
            refreshing={busyAction === "scan" || liveStatus === "syncing"}
            onRefresh={onRunScan}
          />

          <section id="project-checks" className="overview-checks card" aria-labelledby="overview-checks-title">
            <div className="architecture-heading">
              <div className="runner-title-row">
                <span className="runner-icon"><ShieldCheck size={19} /></span>
                <div><div className="micro-label">PROJECT CHECKS</div><h2 id="overview-checks-title">Preflight, drift, and brainstorm</h2></div>
              </div>
              <span className="check-scope-note">Only this page runs these project-level checks</span>
            </div>

            <div className="overview-check-grid">
              <label className={`overview-check-card is-${preflight.status}`}>
                <input type="checkbox" aria-label="Run deployment preflight" checked={project.deploymentPreflightEnabled} disabled={busyAction !== null} onChange={(event) => onTogglePreflight(event.target.checked)} />
                <span className="overview-check-icon">{busyAction === "preflight" ? <LoaderCircle className="spin" size={18} /> : <ShieldCheck size={18} />}</span>
                <span className="overview-check-copy"><strong>Run deployment preflight</strong><small>Checks the static Render deployment contract. It does not contact Render or deploy anything.</small></span>
                <span className={`overview-check-status is-${preflight.status}`}>{busyAction === "preflight" ? "Running…" : preflightLabel(preflight.status)}</span>
              </label>

              <label className={`overview-check-card is-${drift.status === "not_run" ? "not_run" : drift.driftCount ? "failed" : "passed"}`}>
                <input type="checkbox" aria-label="Run documentation drift check" checked={project.documentationDriftEnabled} disabled={busyAction !== null} onChange={(event) => onToggleDocDrift(event.target.checked)} />
                <span className="overview-check-icon">{busyAction === "drift" ? <LoaderCircle className="spin" size={18} /> : <FileSearch size={18} />}</span>
                <span className="overview-check-copy"><strong>Check documentation drift</strong><small>Compares README/docs links, npm scripts, and endpoints with the implemented bundle.</small></span>
                <span className={`overview-check-status is-${drift.status === "not_run" ? "not_run" : drift.driftCount ? "failed" : "passed"}`}>{busyAction === "drift" ? "Checking…" : driftLabel}</span>
              </label>

              <label className={`overview-check-card is-brainstorm ${project.showBrainstorm ? "is-passed" : "is-not_run"}`}>
                <input type="checkbox" aria-label="Show brainstormed items" checked={project.showBrainstorm} onChange={(event) => onToggleBrainstorm(event.target.checked)} />
                <span className="overview-check-icon"><Lightbulb size={18} /></span>
                <span className="overview-check-copy"><strong>Brainstormed items</strong><small>Show Brainstorm prompts and Proposals derived from current findings and drift items.</small></span>
                <span className={`overview-check-status ${project.showBrainstorm ? "is-passed" : "is-not_run"}`}>{project.showBrainstorm ? `${report.brainstormItems.length} items` : "Hidden"}</span>
              </label>
            </div>

            {preflight.status !== "not_run" && (
              <div className="overview-result-block" aria-label="Deployment preflight results">
                <div className="result-block-head"><strong>Deployment preflight result</strong><span>{preflight.ranAt ? new Date(preflight.ranAt).toLocaleString() : ""}</span></div>
                <ul className="overview-result-list">
                  {preflight.checks.map((check) => (
                    <li key={check.id} className={`is-${check.status}`}>
                      {check.status === "passed" ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}
                      <div><strong>{check.title}</strong><span>{check.detail}</span></div>
                      <em>{check.status === "passed" ? "Passed" : "Failed"}</em>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {drift.status === "checked" && (
              <div className="overview-result-block" aria-label="Documentation drift results">
                <div className="result-block-head"><strong>Documentation drift result</strong><span>{drift.summary}</span></div>
                {drift.findings.length === 0 ? (
                  <div className="drift-clear"><CheckCircle2 size={17} /><span>No drift found between the checked documents and the implementation.</span></div>
                ) : (
                  <ul className="overview-result-list drift-list">
                    {drift.findings.map((finding) => (
                      <li key={finding.id} className="is-failed">
                        <CircleAlert size={15} />
                        <div><strong>{finding.title}</strong><span>{finding.detail}</span><code>{finding.evidence}</code></div>
                        <em>{finding.kind.replace(/_/g, " ")}</em>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {project.showBrainstorm && (
              <div className="brainstorm-block" aria-label="Brainstormed items">
                <div className="result-block-head"><strong>Brainstormed items</strong><span>Open ideas in Brainstorm or Proposals phase · derived from the current bundle</span><button type="button" className="text-button" onClick={() => onOpenView("workflow")}>Open workflow <ArrowRight size={13} /></button></div>
                {report.brainstormItems.length === 0 ? (
                  <div className="drift-clear"><CircleDashed size={17} /><span>No brainstorm items yet. Add findings or run documentation drift to populate them.</span></div>
                ) : (
                  <div className="brainstorm-grid">
                    {report.brainstormItems.map((item) => (
                      <article className="brainstorm-item" key={item.id}>
                        <div className="brainstorm-item-top">
                          <span className={`brainstorm-stage is-${brainstormBucket(String(item.stage)) === "propose" ? "propose" : "brainstorm"}`}>{brainstormBucket(String(item.stage)) === "propose" ? "Proposals" : "Brainstorm"}</span>
                          {item.file && <code>{item.file}</code>}
                        </div>
                        <strong>{item.title}</strong>
                        <p>{item.summary}</p>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

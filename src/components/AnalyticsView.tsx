import { useEffect, useState } from "react";
import { BarChart3, CheckCircle2, CircleAlert, FileCode2, FileSearch, GitCompare, GitMerge, Network, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import type { LiveStatus, ProjectState } from "../types";

interface Props {
  projects: ProjectState[];
  initialProjectId: string;
  archivedByProject: Record<string, number>;
  pendingMergeByProject: Record<string, number>;
  liveStatusById: Record<string, LiveStatus>;
}

const CATEGORIES = ["build", "runtime", "network", "config", "security"] as const;

function passRateFor(project: ProjectState): number {
  const { report } = project;
  const total = report.counts.passed + report.findings.length;
  return total === 0 ? 0 : Math.round((report.counts.passed / total) * 100);
}

function liveLabel(status: LiveStatus): string {
  if (status === "live") return "Live";
  if (status === "syncing") return "Syncing";
  if (status === "offline") return "Offline";
  return "Snapshot";
}

function verdictText(verdict: ProjectState["report"]["verdict"]): string {
  if (verdict === "ready") return "Static checks passed";
  if (verdict === "almost") return "Warnings remain";
  return "Blockers remain";
}

function brainstormBucket(stage: string): "brainstorm" | "propose" | "other" {
  if (stage === "explore" || stage === "brainstorm") return "brainstorm"; // "explore" is the legacy label for Brainstorm
  if (stage === "proposal" || stage === "propose") return "propose";
  return "other";
}

export default function AnalyticsView({ projects, initialProjectId, archivedByProject, pendingMergeByProject, liveStatusById }: Props) {
  const [selectedId, setSelectedId] = useState(initialProjectId);

  useEffect(() => {
    if (projects.some((project) => project.id === initialProjectId)) setSelectedId(initialProjectId);
  }, [initialProjectId, projects]);

  useEffect(() => {
    if (projects.length > 0 && !projects.some((project) => project.id === selectedId)) setSelectedId(projects[0].id);
  }, [projects, selectedId]);

  const project = projects.find((item) => item.id === selectedId) ?? projects[0];
  if (!project) return null;

  const { report } = project;
  const drift = report.documentationDrift;
  const preflight = report.deploymentPreflight;
  const passRate = passRateFor(project);
  const brainstormItems = report.brainstormItems.filter((item) => brainstormBucket(String(item.stage)) === "brainstorm");
  const proposalItems = report.brainstormItems.filter((item) => brainstormBucket(String(item.stage)) === "propose");
  const archivedRuns = archivedByProject[project.id] ?? 0;
  const pendingMerges = pendingMergeByProject[project.id] ?? 0;
  const liveStatus: LiveStatus = liveStatusById[project.id] ?? (project.source.kind === "folder" ? "live" : "static");
  const categoryRows = CATEGORIES.map((category) => ({
    category,
    count: report.findings.filter((finding) => finding.category === category).length,
  }));
  const maxCategory = Math.max(1, ...categoryRows.map((row) => row.count));
  const preflightFailed = preflight.checks.filter((check) => check.status === "failed").length;
  const appliedFiles = new Set(project.applied.map((item) => item.file)).size;

  return (
    <div className="analytics-view">
      <div className="view-heading">
        <div><div className="micro-label">ANALYTICS & METRICS</div><h1>Detailed analytics for every connected project</h1><p>Compare projects at a glance, then open one project for scan, drift, workflow, verification, and archive detail.</p></div>
        <div className="stack-tags"><span>{projects.length} project{projects.length === 1 ? "" : "s"}</span><span>Per-project drilldown</span></div>
      </div>

      <section className="analytics-card analytics-portfolio card" aria-labelledby="portfolio-title">
        <div className="analytics-card-head">
          <div><div className="micro-label">PROJECT PORTFOLIO</div><h2 id="portfolio-title">Every connected project</h2></div>
          <BarChart3 size={18} />
        </div>
        <div className="analytics-project-grid">
          {projects.map((item) => {
            const itemDrift = item.report.documentationDrift;
            const itemBrainstorm = item.report.brainstormItems.filter((brainstorm) => brainstormBucket(String(brainstorm.stage)) === "brainstorm").length;
            const itemProposals = item.report.brainstormItems.filter((brainstorm) => brainstormBucket(String(brainstorm.stage)) === "propose").length;
            const itemArchived = archivedByProject[item.id] ?? 0;
            const itemPendingMerges = pendingMergeByProject[item.id] ?? 0;
            const itemLive: LiveStatus = liveStatusById[item.id] ?? (item.source.kind === "folder" ? "live" : "static");
            return (
              <button type="button" key={item.id} className={`analytics-project-card ${item.id === project.id ? "is-active" : ""}`} onClick={() => setSelectedId(item.id)} aria-pressed={item.id === project.id}>
                <span className="analytics-project-card-top">
                  <span className="analytics-project-avatar">{item.name.slice(0, 1).toUpperCase()}</span>
                  <span className="analytics-project-name"><strong>{item.name}</strong><small><i className={`analytics-live-dot is-${itemLive}`} />{liveLabel(itemLive)} · {item.source.label}</small></span>
                  <span className={`analytics-score is-${item.report.verdict}`}>{item.report.score}<small>/100</small></span>
                </span>
                <span className="analytics-project-description">{item.description}</span>
                <span className="analytics-project-stats">
                  <span><b>{item.report.counts.blockers}</b> blockers</span>
                  <span><b>{item.report.counts.warnings}</b> warnings</span>
                  <span><b>{itemDrift.status === "not_run" ? "—" : itemDrift.driftCount}</b> drift</span>
                  <span><b>{itemBrainstorm}</b> brainstorm</span>
                  <span><b>{itemProposals}</b> proposals</span>
                  <span><b>{itemPendingMerges}</b> merge pending</span>
                  <span><b>{itemArchived}</b> archived</span>
                </span>
                <span className="analytics-project-meter" aria-label={`${item.name} static pass rate ${passRateFor(item)}%`}><i style={{ width: `${passRateFor(item)}%` }} /></span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="analytics-detail-head">
        <div>
          <div className="micro-label">DETAILED ANALYTICS</div>
          <h2>{project.name}</h2>
          <p>{project.description}</p>
        </div>
        <div className="analytics-detail-badges">
          <span className={`live-pill is-${liveStatus}`}><i />{liveStatus === "live" ? "Live · watching edits" : liveLabel(liveStatus)}</span>
          <span className={`analytics-verdict-pill is-${report.verdict}`}>{report.verdict === "blocked" ? "Blockers remain" : verdictText(report.verdict)}</span>
        </div>
      </div>

      <div className="analytics-metric-grid">
        <article className="metric-card card"><span className="metric-icon"><BarChart3 size={18} /></span><div className="micro-label">READINESS SCORE</div><strong>{report.score}<small>/100</small></strong><p>{verdictText(report.verdict)}</p></article>
        <article className="metric-card card"><span className="metric-icon"><ShieldCheck size={18} /></span><div className="micro-label">STATIC PASS RATE</div><strong>{passRate}<small>%</small></strong><p>{report.counts.passed} passed · {report.findings.length} open</p></article>
        <article className="metric-card card"><span className="metric-icon"><FileCode2 size={18} /></span><div className="micro-label">FILES MAPPED</div><strong>{report.files.length}</strong><p>{report.architecture.routes.length} routes · {report.stack.frontend}</p></article>
        <article className="metric-card card"><span className="metric-icon"><Sparkles size={18} /></span><div className="micro-label">WORKFLOW ITEMS</div><strong>{report.brainstormItems.length}</strong><p>{proposalItems.length} proposals · {brainstormItems.length} brainstorm</p></article>
      </div>

      <div className="analytics-grid">
        <section className="analytics-card card" aria-labelledby="category-chart-title">
          <div className="analytics-card-head"><div><div className="micro-label">FINDINGS BY CATEGORY</div><h2 id="category-chart-title">Where the work is concentrated</h2></div><CircleAlert size={18} /></div>
          <div className="category-bars">
            {categoryRows.map((row) => (
              <div className="category-bar-row" key={row.category}>
                <span>{row.category}</span>
                <div className="category-bar-track"><i style={{ width: `${(row.count / maxCategory) * 100}%` }} /></div>
                <strong>{row.count}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="analytics-card card" aria-labelledby="checks-chart-title">
          <div className="analytics-card-head"><div><div className="micro-label">CHECK COVERAGE</div><h2 id="checks-chart-title">Passed vs open work</h2></div><CheckCircle2 size={18} /></div>
          <div className="coverage-stats">
            <div className="is-passed"><CheckCircle2 size={17} /><div><strong>{report.counts.passed}</strong><span>checks passed</span></div></div>
            <div className="is-blocker"><CircleAlert size={17} /><div><strong>{report.counts.blockers}</strong><span>blockers</span></div></div>
            <div className="is-warning"><TriangleAlert size={17} /><div><strong>{report.counts.warnings}</strong><span>warnings</span></div></div>
          </div>
          <div className="coverage-meter" role="progressbar" aria-label="Static check pass rate" aria-valuemin={0} aria-valuemax={100} aria-valuenow={passRate}><i style={{ width: `${passRate}%` }} /></div>
          <p className="analytics-note">Pass rate covers supported static rules only. Runtime and browser evidence are tracked separately.</p>
        </section>

        <section className="analytics-card card" aria-labelledby="project-checks-title">
          <div className="analytics-card-head"><div><div className="micro-label">PROJECT CHECKS</div><h2 id="project-checks-title">Preflight and documentation drift</h2></div><FileSearch size={18} /></div>
          <div className="project-check-metrics">
            <div><span>Deployment preflight</span><strong>{preflight.status === "not_run" ? "Not run" : preflight.status === "passed" ? "Static checks passed" : `${preflightFailed} failed`}</strong><small>{preflight.status === "not_run" ? "Enable it on Overview." : `${preflight.checks.length} static checks · ${preflight.scope.replace(/_/g, " ")}`}</small></div>
            <div><span>Documentation drift</span><strong>{drift.status === "not_run" ? "Not run" : drift.driftCount === 0 ? "No drift" : `${drift.driftCount} items`}</strong><small>{drift.status === "not_run" ? "Enable it on Overview." : `${drift.docsChecked.length} document${drift.docsChecked.length === 1 ? "" : "s"} checked`}</small></div>
          </div>
          {drift.findings.length > 0 && (
            <ul className="analytics-drift-list">
              {drift.findings.slice(0, 4).map((finding) => <li key={finding.id}><span>{finding.kind.replace(/_/g, " ")}</span><strong>{finding.title}</strong></li>)}
            </ul>
          )}
        </section>

        <section className="analytics-card card" aria-labelledby="pipeline-title">
          <div className="analytics-card-head"><div><div className="micro-label">TASK PIPELINE</div><h2 id="pipeline-title">Scan, workflow, and archive readiness</h2></div><GitMerge size={18} /></div>
          <div className="analytics-pipeline-list">
            <div><span>Scan findings</span><strong>{report.findings.length}</strong><i><b style={{ width: `${passRate}%` }} /></i></div>
            <div><span>Documentation drift</span><strong>{drift.status === "not_run" ? "—" : drift.driftCount}</strong><i><b style={{ width: `${drift.status === "not_run" ? 0 : Math.min(100, drift.driftCount * 20)}%` }} /></i></div>
            <div><span>Brainstorm</span><strong>{brainstormItems.length}</strong><i><b style={{ width: `${report.brainstormItems.length ? (brainstormItems.length / report.brainstormItems.length) * 100 : 0}%` }} /></i></div>
            <div><span>{proposalItems.length > 0 ? "Proposals" : "Propose"}</span><strong>{proposalItems.length}</strong><i><b style={{ width: `${report.brainstormItems.length ? (proposalItems.length / report.brainstormItems.length) * 100 : 0}%` }} /></i></div>
            <div className={pendingMerges ? "is-warning" : ""}><span>Merge pending</span><strong>{pendingMerges}</strong><i><b style={{ width: `${pendingMerges ? 100 : 0}%` }} /></i></div>
            <div className={archivedRuns ? "is-success" : ""}><span>Archived runs</span><strong>{archivedRuns}</strong><i><b style={{ width: `${archivedRuns ? 100 : 0}%` }} /></i></div>
          </div>
        </section>

        <section className="analytics-card card" aria-labelledby="architecture-metrics-title">
          <div className="analytics-card-head"><div><div className="micro-label">ARCHITECTURE COVERAGE</div><h2 id="architecture-metrics-title">Detected components</h2></div><Network size={18} /></div>
          <div className="architecture-stat-row"><strong>{report.architecture.components.length}</strong><span>mapped components</span></div>
          <div className="architecture-stat-row"><strong>{report.architecture.routes.length}</strong><span>server routes</span></div>
          <div className="architecture-stat-row"><strong>{report.architecture.features.length}</strong><span>detected features</span></div>
          <div className="analytics-feature-list">{report.architecture.features.slice(0, 6).map((feature) => <span key={feature}>{feature}</span>)}</div>
        </section>

        <section className="analytics-card card" aria-labelledby="verification-metrics-title">
          <div className="analytics-card-head"><div><div className="micro-label">FIXES & ARCHIVE</div><h2 id="verification-metrics-title">Edits and verification state</h2></div><GitCompare size={18} /></div>
          <div className="project-check-metrics">
            <div><span>Applied edits</span><strong>{project.applied.length}</strong><small>{appliedFiles} changed file{appliedFiles === 1 ? "" : "s"}</small></div>
            <div><span>Verification</span><strong>{project.verification ? (project.verification.status === "blocked" ? "Blocked" : project.verification.status === "passed" ? "Static checks passed" : "Awaiting runtime") : "Not started"}</strong><small>{project.verification ? `${project.verification.checks.filter((check) => check.status === "passed").length}/${project.verification.checks.length} checks passed` : "Apply fixes to create a verification receipt."}</small></div>
            <div><span>Merge pending</span><strong>{pendingMerges}</strong><small>{pendingMerges ? "Executed changes are waiting to integrate." : "No verified change is waiting to merge."}</small></div>
            <div><span>Archived runs</span><strong>{archivedRuns}</strong><small>{archivedRuns ? "Verified workflow runs have been archived." : "No archived runs yet."}</small></div>
          </div>
        </section>
      </div>

      <div className="analytics-detail-grid">
        <section className="analytics-card card analytics-findings-card" aria-labelledby="findings-detail-title">
          <div className="analytics-card-head"><div><div className="micro-label">FINDING DETAIL</div><h2 id="findings-detail-title">All scan findings for {project.name}</h2></div><span className="count-pill">{report.findings.length}</span></div>
          {report.findings.length === 0 ? (
            <div className="drift-clear"><CheckCircle2 size={17} /><span>No static findings in this project.</span></div>
          ) : (
            <div className="analytics-table-wrap">
              <table className="analytics-table">
                <thead><tr><th>Finding</th><th>Severity</th><th>Category</th><th>File</th><th>Fix</th></tr></thead>
                <tbody>
                  {report.findings.map((finding) => (
                    <tr key={finding.id}>
                      <td><strong>{finding.title}</strong><code>{finding.ruleId}</code></td>
                      <td><span className={`analytics-severity is-${finding.severity}`}>{finding.severity}</span></td>
                      <td>{finding.category}</td>
                      <td><code>{finding.file}</code></td>
                      <td>{finding.autofix ? "Safe fix" : "Manual"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="analytics-card card analytics-workflow-card" aria-labelledby="workflow-detail-title">
          <div className="analytics-card-head"><div><div className="micro-label">WORKFLOW DETAIL</div><h2 id="workflow-detail-title">Brainstorm and Proposals queues</h2></div><Sparkles size={18} /></div>
          <div className="analytics-workflow-columns">
            <div>
              <div className="analytics-subhead"><span className="brainstorm-stage is-brainstorm">Brainstorm</span><strong>{brainstormItems.length}</strong></div>
              {brainstormItems.length === 0 ? <p className="analytics-empty-copy">No brainstorm items are pending.</p> : <ul className="analytics-item-list" tabIndex={0}>{brainstormItems.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.summary}</span></li>)}</ul>}
            </div>
            <div>
              <div className="analytics-subhead"><span className="brainstorm-stage is-propose">{proposalItems.length > 0 ? "Proposals" : "Propose"}</span><strong>{proposalItems.length}</strong></div>
              {proposalItems.length === 0 ? <p className="analytics-empty-copy">No proposals are pending.</p> : <ul className="analytics-item-list" tabIndex={0}>{proposalItems.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.summary}</span></li>)}</ul>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

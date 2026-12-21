import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Bug,
  Check,
  CheckCircle2,
  CircleAlert,
  Download,
  FileDiff,
  FileSearch,
  FolderUp,
  GitCompare,
  GitMerge,
  Lightbulb,
  LoaderCircle,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
  TriangleAlert,
  WandSparkles,
  Wrench,
} from "lucide-react";
import type {
  AdvisorBrief,
  AppliedFix,
  BrainstormItem,
  FixSelection,
  FixVerification,
  ModelInfo,
  RunSummary,
  ScanReport,
  WorkflowFocus,
} from "../types";
import AdvisorPanel from "./AdvisorPanel";
import FindingCard from "./FindingCard";
import VerificationPanel from "./VerificationPanel";

interface Props {
  projectId: string;
  projectName: string;
  projectDescription: string;
  files: Record<string,string>;
  report: ScanReport;
  runs: RunSummary[];
  applied: AppliedFix[];
  verification: FixVerification | null;
  diff: string;
  busyAction: string | null;
  onApplyFixes: (scope?: FixSelection) => void;
  onApplyAiFixes: (scope?: FixSelection) => void;
  onRunScan: () => void;
  onOpenWorkflow: (stage?: WorkflowFocus) => void;
  onResetProject: () => void;
  onDownloadZip: () => void;
  onDownloadPatch: () => void;
  onDownloadVerification: () => void;
  onFolder: () => void;
  onFiles: () => void;
  models: ModelInfo[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  onGenerateBrief: () => void;
  briefLoading: boolean;
  brief: AdvisorBrief | null;
  briefError: string | null;
  aiConfigured: boolean | null;
}

type Tab = "findings" | "passed" | "patch";
type GroupId = "findings" | "brainstorm" | "propose" | "drift" | "merge" | "archive";
type DriftFinding = ScanReport["documentationDrift"]["findings"][number];

interface QueueItem {
  key: string;
  title: string;
  meta: string;
  badge?: string;
  badgeTone?: "fix" | "manual" | "info";
  selectable: boolean;
  fixable: boolean;
  source?: { findingId?: string; driftId?: string };
  runStage?: WorkflowFocus;
}

interface QueueGroup {
  id: GroupId;
  label: string;
  kicker: string;
  icon: typeof Bug;
  empty: string;
  items: QueueItem[];
}

function fileIcon(file: string) {
  if (file.endsWith(".json")) return "{ }";
  if (file.startsWith(".env")) return "ENV";
  if (file.endsWith(".css")) return "#";
  if (file.endsWith(".html")) return "<>";
  return "JS";
}

function isDriftFixable(finding: DriftFinding): boolean {
  return finding.kind === "undocumented_endpoint" || finding.kind === "missing_docs";
}

function shortText(value: string, max = 86): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
}

export default function FindFixView(props: Props) {
  const { projectId, projectName, projectDescription, files, report, runs, applied, diff, busyAction, onApplyFixes, onApplyAiFixes, onRunScan, onOpenWorkflow, onResetProject, onDownloadZip, onDownloadPatch, onFolder, onFiles } = props;
  const [activeTab, setActiveTab] = useState<Tab>("findings");
  const [expandedId, setExpandedId] = useState<string | null>(report.findings[0]?.id ?? null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const fixable = report.findings.filter((f) => f.autofix).length;
  const changedFiles = useMemo(() => new Set(applied.map((item) => item.file)), [applied]);
  const fileEntries = useMemo(() => Object.entries(files).sort(([a], [b]) => a.localeCompare(b)), [files]);
  const blocker = report.verdict === "blocked";
  const almost = report.verdict === "almost";

  const groups = useMemo<QueueGroup[]>(() => {
    const findingsById = new Map(report.findings.map((finding) => [finding.id, finding]));
    const driftById = new Map(report.documentationDrift.findings.map((finding) => [finding.id, finding]));
    const projectRuns = runs.filter((run) => run.projectId ? run.projectId === projectId : run.projectName === projectName);

    const ideaSource = (item: BrainstormItem): QueueItem["source"] => {
      if (item.sourceFindingId) return { findingId: item.sourceFindingId };
      if (item.sourceDriftId) return { driftId: item.sourceDriftId };
      const finding = item.file ? report.findings.find((candidate) => candidate.file === item.file) : undefined;
      if (finding) return { findingId: finding.id };
      const drift = item.file
        ? report.documentationDrift.findings.find((candidate) => candidate.docFile === item.file || candidate.targetFile === item.file)
        : undefined;
      return drift ? { driftId: drift.id } : undefined;
    };

    const ideaItem = (item: BrainstormItem, stage: "brainstorm" | "propose"): QueueItem => {
      const source = ideaSource(item);
      const finding = source?.findingId ? findingsById.get(source.findingId) : undefined;
      const driftFinding = source?.driftId ? driftById.get(source.driftId) : undefined;
      const isFixable = finding ? finding.autofix : driftFinding ? isDriftFixable(driftFinding) : false;
      return {
        key: `${stage === "brainstorm" ? "idea" : "proposal"}:${item.id}`,
        title: item.title,
        meta: item.file ?? "Derived from the latest scan",
        badge: isFixable ? "auto-fixable" : "manual",
        badgeTone: isFixable ? "fix" : "manual",
        selectable: Boolean(source),
        fixable: isFixable,
        source,
      };
    };

    // Legacy scans may still label brainstorm items as "explore"; they belong to Brainstorm.
    const brainstormItems = report.brainstormItems.filter((item) => item.stage === "brainstorm" || String(item.stage) === "explore");
    const proposeItems = report.brainstormItems.filter((item) => item.stage === "propose");
    const driftFindings = report.documentationDrift.status === "checked" ? report.documentationDrift.findings : [];
    const mergeRuns = projectRuns.filter((run) => !run.archived && run.status === "executed");
    const archivedRuns = projectRuns.filter((run) => run.archived || run.status === "archived");

    return [
      {
        id: "findings",
        label: "Scan findings",
        kicker: "Bugs & checks",
        icon: Bug,
        empty: "No open bugs in the current scan.",
        items: report.findings.map((finding) => ({
          key: `finding:${finding.id}`,
          title: finding.title,
          meta: `${finding.severity} · ${finding.file}`,
          badge: finding.autofix ? "auto-fixable" : "manual",
          badgeTone: finding.autofix ? "fix" : "manual",
          selectable: true,
          fixable: finding.autofix,
          source: { findingId: finding.id },
        })),
      },
      {
        id: "brainstorm",
        label: "Brainstorm",
        kicker: "Ideas to interview",
        icon: Lightbulb,
        empty: "Run Scan to populate brainstorm ideas.",
        items: brainstormItems.map((item) => ideaItem(item, "brainstorm")),
      },
      {
        id: "propose",
        label: proposeItems.length > 0 ? "Proposals" : "Propose",
        kicker: proposeItems.length > 0 ? "Pending proposals" : "Planned changes",
        icon: FileDiff,
        empty: "No proposal items yet.",
        items: proposeItems.map((item) => ideaItem(item, "propose")),
      },
      {
        id: "drift",
        label: "Drift",
        kicker: "Docs vs implementation",
        icon: FileSearch,
        empty: report.documentationDrift.status === "checked" ? "No documentation drift found." : "Run Scan to populate drift items.",
        items: driftFindings.map((finding) => ({
          key: `drift:${finding.id}`,
          title: finding.title,
          meta: `${finding.kind.replace(/_/g, " ")} · ${finding.docFile ?? finding.targetFile ?? "documentation"}`,
          badge: isDriftFixable(finding) ? "auto-fixable" : "manual",
          badgeTone: isDriftFixable(finding) ? "fix" : "manual",
          selectable: true,
          fixable: isDriftFixable(finding),
          source: { driftId: finding.id },
        })),
      },
      {
        id: "merge",
        label: "Merge pending",
        kicker: "Ready to integrate",
        icon: GitMerge,
        empty: "Nothing waiting to merge.",
        items: mergeRuns.map((run) => ({
          key: `run:${run.id}`,
          title: run.proposalTitle ?? shortText(run.taskSummary),
          meta: `${run.executionSummary?.applied ?? 0} fixes · ${run.executionSummary?.verificationStatus ?? "static"}`,
          badge: "workflow",
          badgeTone: "info",
          selectable: false,
          fixable: false,
          runStage: "merge",
        })),
      },
      {
        id: "archive",
        label: "Archived",
        kicker: "Closed changes",
        icon: Archive,
        empty: "No archived changes yet.",
        items: archivedRuns.map((run) => ({
          key: `run:${run.id}`,
          title: run.proposalTitle ?? shortText(run.taskSummary),
          meta: run.executionSummary ? `${run.executionSummary.applied} fixes · archived` : "Archived",
          badge: "workflow",
          badgeTone: "info",
          selectable: false,
          fixable: false,
          runStage: "archive",
        })),
      },
    ];
  }, [projectId, projectName, report, runs]);

  const selectableItems = useMemo(() => groups.flatMap((group) => group.items.filter((item) => item.selectable)), [groups]);
  const fixableKeys = useMemo(() => new Set(selectableItems.filter((item) => item.fixable).map((item) => item.key)), [selectableItems]);
  const selectedItems = useMemo(() => selectableItems.filter((item) => selectedIds.has(item.key)), [selectableItems, selectedIds]);
  const selectedFixable = selectedItems.filter((item) => item.fixable).length;
  const allFixableSelected = fixableKeys.size > 0 && [...fixableKeys].every((key) => selectedIds.has(key));

  useEffect(() => {
    setSelectedIds(new Set());
  }, [projectId, report.scannedAt]);

  useEffect(() => {
    setExpandedId(report.findings[0]?.id ?? null);
    if (report.findings.length === 0 && diff) setActiveTab("patch");
  }, [report.scannedAt, diff]);

  function toggleItem(key: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleGroup(group: QueueGroup) {
    const keys = group.items.filter((item) => item.selectable).map((item) => item.key);
    if (keys.length === 0) return;
    setSelectedIds((previous) => {
      const next = new Set(previous);
      const allSelected = keys.every((key) => next.has(key));
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  function toggleAllFixable() {
    if (fixableKeys.size === 0) return;
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const key of fixableKeys) {
        if (allFixableSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  function selectedScope(): FixSelection {
    const findingIds = new Set<string>();
    const driftIds = new Set<string>();
    for (const item of selectedItems) {
      if (item.source?.findingId) findingIds.add(item.source.findingId);
      if (item.source?.driftId) driftIds.add(item.source.driftId);
    }
    return { findingIds: [...findingIds], driftIds: [...driftIds] };
  }

  function fixSelected() {
    if (selectedItems.length === 0) return;
    onApplyFixes(selectedScope());
  }

  function fixSelectedWithAi() {
    if (selectedItems.length === 0) return;
    onApplyAiFixes(selectedScope());
  }

  const verdictLabel = blocker ? "Not ready" : almost ? "Warnings remain" : "Static checks passed";
  const headline = blocker
    ? `${report.counts.blockers} blocker${report.counts.blockers === 1 ? "" : "s"} between ${projectName} and launch.`
    : almost
      ? `No blockers. ${report.counts.warnings} warning${report.counts.warnings === 1 ? "" : "s"} to review.`
      : applied.length ? `${applied.length} changes applied. Runtime verification pending.` : `${report.counts.passed} static checks passed. Runtime not verified.`;
  const subline = blocker
    ? "Select items in the left panel or fix all safe changes at once. The local build can still look healthy while these findings break the deployed path."
    : almost ? "Select the findings and drift items you want to repair, then run one fix command. Runtime and browser checks have not run." : "The score covers supported source and configuration rules only. Build, runtime, and browser checks have not run.";

  return (
    <div className="find-fix-view">
      <div className="view-heading">
        <div><div className="micro-label">FIND AND FIX</div><h1>Scan, select, and fix findings</h1><p>{projectDescription}</p></div>
        <div className="stack-tags"><span>{report.stack.frontend}</span><span>{report.stack.backend}</span><span>{report.stack.target}</span></div>
      </div>

      <div className="workspace-grid">
        <aside className="fix-queue card" aria-label="Find and Fix items">
          <div className="fix-queue-head">
            <div><div className="micro-label">SCAN ITEMS</div><h2>Scan &amp; select</h2></div>
            <button type="button" className="fix-scan-button" onClick={onRunScan} disabled={busyAction !== null} aria-label="Scan and brainstorm all items">
              {busyAction === "scan" ? <LoaderCircle className="spin" size={13} /> : <Play size={13} fill="currentColor" />}
              <span>{busyAction === "scan" ? "Scanning…" : "Scan"}</span>
            </button>
          </div>
          <div className="fix-queue-stats" aria-label="Item counts">
            <span className="fix-queue-stat"><Bug size={11} />{report.findings.length} bugs</span>
            <span className="fix-queue-stat"><Lightbulb size={11} />{report.brainstormItems.length} ideas</span>
            <span className="fix-queue-stat"><FileSearch size={11} />{report.documentationDrift.driftCount} drift</span>
          </div>
          <div className="fix-queue-toolbar">
            <span>{selectedItems.length} selected{selectedItems.length > 0 ? ` · ${selectedFixable} auto-fixable` : ""}</span>
            <button type="button" className="text-button" onClick={toggleAllFixable} disabled={fixableKeys.size === 0}>
              {allFixableSelected ? "Clear fixable" : "Select fixable"}
            </button>
          </div>
          <div className="fix-groups">
            {groups.map((group) => {
              const Icon = group.icon;
              const groupSelectable = group.items.filter((item) => item.selectable);
              const selectedInGroup = groupSelectable.filter((item) => selectedIds.has(item.key)).length;
              const allSelected = groupSelectable.length > 0 && selectedInGroup === groupSelectable.length;
              const someSelected = selectedInGroup > 0 && !allSelected;
              return (
                <section className={`fix-group is-${group.id}`} key={group.id} aria-labelledby={`fix-group-${group.id}`}>
                  <header className="fix-group-head">
                    {groupSelectable.length > 0 ? (
                      <label>
                        <input
                          type="checkbox"
                          checked={allSelected}
                          ref={(element) => { if (element) element.indeterminate = someSelected; }}
                          onChange={() => toggleGroup(group)}
                          aria-label={`Select all ${group.label}`}
                        />
                        <span className="fix-group-icon"><Icon size={13} /></span>
                        <span><strong id={`fix-group-${group.id}`}>{group.label}</strong><small>{group.kicker}</small></span>
                      </label>
                    ) : (
                      <div className="fix-group-label">
                        <span className="fix-group-icon"><Icon size={13} /></span>
                        <span><strong id={`fix-group-${group.id}`}>{group.label}</strong><small>{group.kicker}</small></span>
                      </div>
                    )}
                    <span className="count-pill" aria-label={`${group.items.length} items`}>{group.items.length}</span>
                  </header>
                  {group.items.length === 0 ? (
                    <p className="fix-group-empty">{group.empty}</p>
                  ) : (
                    <ul className="fix-item-list">
                      {group.items.map((item) => (
                        <li className={`fix-item ${selectedIds.has(item.key) ? "is-selected" : ""}`} key={item.key}>
                          {item.selectable && (
                            <input
                              type="checkbox"
                              checked={selectedIds.has(item.key)}
                              onChange={() => toggleItem(item.key)}
                              aria-label={`Select ${item.title}`}
                            />
                          )}
                          <div className="fix-item-copy">
                            <strong>{item.title}</strong>
                            <small title={item.meta}>{item.meta}</small>
                            {item.badge && <em className={`fix-item-badge is-${item.badgeTone ?? "info"}`}>{item.badge}</em>}
                            {item.runStage && (
                              <button type="button" className="text-button fix-item-link" onClick={() => onOpenWorkflow(item.runStage)}>Open in Workflow</button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
          <div className="fix-queue-footer">
            <button type="button" className="btn btn-primary btn-small" onClick={fixSelectedWithAi} disabled={selectedItems.length === 0 || busyAction !== null}>
              {busyAction === "ai-fix" ? <LoaderCircle className="spin" size={15} /> : <Terminal size={15} />}
              {busyAction === "ai-fix" ? "OpenCode working…" : "Fix selected with OpenCode"}
            </button>
            <button type="button" className="btn btn-secondary btn-small" onClick={fixSelected} disabled={selectedItems.length === 0 || busyAction !== null}>
              {busyAction === "fix" ? <LoaderCircle className="spin" size={15} /> : <WandSparkles size={15} />}
              {busyAction === "fix" ? "Applying fixes…" : selectedFixable > 0 ? `Fix selected (${selectedFixable})` : "Fix selected"}
            </button>
            <div className="bundle-actions">
              <button type="button" className="btn btn-secondary btn-small" onClick={onFolder}><FolderUp size={15} /> Upload folder</button>
              <button type="button" className="text-button" onClick={onFiles}>Choose files</button>
            </div>
            <div className="bundle-foot"><ShieldCheck size={15} /><span>Bundles are scanned in memory and never stored. Selected fixes are deterministic and static-only.</span></div>
          </div>
        </aside>

        <div className="report-column">
          <section className={`verdict-card verdict-${report.verdict}`}>
            <div className="verdict-top">
              <div className="score-ring" style={{ "--score": report.score } as React.CSSProperties}>
                <div className="score-ring-inner"><span>{report.score}</span><small>/100</small></div>
              </div>
              <div className="verdict-copy">
                <div className={`status-chip ${blocker ? "status-blocked" : almost ? "status-warning" : "status-ready"}`}><span />{verdictLabel.toUpperCase()}</div>
                <h2>{headline}</h2>
                <p>{subline}</p>
              </div>
              <div className="verdict-actions">
                {(fixable > 0 || report.documentationDrift.driftCount > 0) && (
                  <button type="button" className="btn btn-primary" onClick={() => onApplyAiFixes()} disabled={busyAction !== null}>
                    {busyAction === "ai-fix" ? <LoaderCircle className="spin" size={18} /> : <Terminal size={18} />}
                    {busyAction === "ai-fix" ? "Running OpenCode agent…" : "Fix with OpenCode agent"}
                  </button>
                )}
                {fixable > 0 && (
                  <button type="button" className="btn btn-secondary" onClick={() => onApplyFixes()} disabled={busyAction !== null}>
                    {busyAction === "fix" ? <LoaderCircle className="spin" size={18} /> : <WandSparkles size={18} />}
                    {busyAction === "fix" ? "Applying fixes…" : `Apply ${fixable} safe fix${fixable === 1 ? "" : "es"}`}
                  </button>
                )}
                {(report.ready || diff) && (
                  <button type="button" className="btn btn-primary" onClick={onDownloadZip} disabled={busyAction !== null}>
                    {busyAction === "zip" ? <LoaderCircle className="spin" size={18} /> : <Download size={18} />}
                    {busyAction === "zip" ? "Packaging…" : "Download project bundle"}
                  </button>
                )}
                {diff && <button type="button" className="btn btn-secondary" onClick={onDownloadPatch}><Download size={16} /> Download .patch</button>}
              </div>
            </div>
            <div className="verdict-stats">
              <div className="stat stat-blocker"><CircleAlert size={16} /><strong>{report.counts.blockers}</strong><span>blocker{report.counts.blockers === 1 ? "" : "s"}</span></div>
              <div className="stat stat-warning"><TriangleAlert size={16} /><strong>{report.counts.warnings}</strong><span>warning{report.counts.warnings === 1 ? "" : "s"}</span></div>
              <div className="stat stat-passed"><CheckCircle2 size={16} /><strong>{report.counts.passed}</strong><span>passed</span></div>
              <div className="verdict-stamp"><ShieldCheck size={16} /> Rules decide. AI explains.</div>
            </div>
            {busyAction === "ai-fix" && (
              <div className="applied-banner is-partial" role="status">
                <div className="applied-icon"><LoaderCircle className="spin" size={18} /></div>
                <div><strong>OpenCode coding agent is working in an isolated OpenSpec workspace…</strong><span>Reading source files, inspecting findings, editing code, and re-scanning. This takes a real agent turn.</span></div>
              </div>
            )}
            {applied.length > 0 && (
              <div className="applied-banner is-partial">
                <div className="applied-icon"><WandSparkles size={18} /></div>
                <div><strong>{applied.length} changes applied. Not yet verified at runtime.</strong><span>{applied.map((item) => item.file).filter((file, i, all) => all.indexOf(file) === i).join(" · ")}</span></div>
                <button type="button" className="text-button" onClick={onResetProject}><RotateCcw size={14} /> Restore original</button>
              </div>
            )}
          </section>

          {applied.length > 0 && (
            <section className="fix-results card" aria-label="Fixes applied to selected items">
              <div className="fix-results-head">
                <div className="runner-title-row">
                  <span className="runner-icon"><Wrench size={16} /></span>
                  <div><div className="micro-label">FIXES APPLIED</div><h2>Repairs against the selected items</h2></div>
                </div>
                <span className="count-pill">{applied.length}</span>
              </div>
              <ul className="fix-results-list">
                {applied.map((fix) => {
                  const receipt = props.verification?.fixes.find((item) => item.findingId === fix.findingId);
                  const status = receipt?.status === "still_detected" ? "Still detected" : receipt?.status === "resolved_static" ? "No longer in static scan" : "Static rescan recorded";
                  return (
                    <li key={`${fix.findingId}:${fix.file}`}>
                      <CheckCircle2 size={15} />
                      <div><strong>{fix.title}</strong><span>{fix.file} · {fix.summary}</span></div>
                      <em>{status}</em>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {props.verification && <VerificationPanel verification={props.verification} onDownload={props.onDownloadVerification} />}

          <section className="report-card card">
            <div className="tab-row" role="tablist" aria-label="Report views">
              <button type="button" role="tab" aria-selected={activeTab === "findings"} className={activeTab === "findings" ? "is-active" : ""} onClick={() => setActiveTab("findings")}>Findings <span>{report.findings.length}</span></button>
              <button type="button" role="tab" aria-selected={activeTab === "passed"} className={activeTab === "passed" ? "is-active" : ""} onClick={() => setActiveTab("passed")}>Passed <span>{report.passed.length}</span></button>
              {diff && <button type="button" role="tab" aria-selected={activeTab === "patch"} className={activeTab === "patch" ? "is-active" : ""} onClick={() => setActiveTab("patch")}><GitCompare size={15} /> Patch <span>{applied.length}</span></button>}
            </div>
            {activeTab === "findings" && (
              <div className="findings-list">
                {report.findings.length === 0 ? (
                  <div className="clear-state"><div className="clear-icon"><Check size={28} /></div><h3>No static findings.</h3><p>No blockers or warnings were detected in the supported source and configuration rules. Runtime and browser behavior remain unverified.</p>{diff && <button type="button" className="btn btn-secondary btn-small" onClick={() => setActiveTab("patch")}><GitCompare size={15} /> Review applied patch</button>}</div>
                ) : report.findings.map((finding, index) => <FindingCard key={finding.id} finding={finding} index={index} expanded={expandedId === finding.id} onToggle={() => setExpandedId(expandedId === finding.id ? null : finding.id)} />)}
              </div>
            )}
            {activeTab === "passed" && (
              <div className="passed-list">
                <div className="tab-intro"><CheckCircle2 size={18} /><div><strong>{report.passed.length} checks already passed</strong><span>These rules have direct evidence in the current bundle.</span></div></div>
                {report.passed.map((check) => <div className="passed-row" key={check.id}><span className="passed-check"><Check size={15} /></span><div><strong>{check.title}</strong><span>{check.category}{check.file ? " · " + check.file : ""}</span></div><span className="passed-label">PASSED</span></div>)}
              </div>
            )}
            {activeTab === "patch" && diff && (
              <div className="patch-view">
                <div className="patch-head"><div><GitCompare size={18} /><div><strong>Unified diff</strong><span>{applied.length} edits across {changedFiles.size} files</span></div></div><button type="button" className="btn btn-secondary btn-small" onClick={onDownloadPatch}><Download size={15} /> Download patch</button></div>
                <pre className="diff-code" tabIndex={0} aria-label="Applied patch">{diff.split("\n").map((line, index) => <span key={index} className={line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-del" : line.startsWith("@@") ? "diff-hunk" : line.startsWith("+++") || line.startsWith("---") || line.startsWith("===") ? "diff-file" : ""}>{line || " "}</span>)}</pre>
              </div>
            )}
          </section>
        </div>

        <AdvisorPanel models={props.models} selectedModel={props.selectedModel} onSelectModel={props.onSelectModel} onGenerate={props.onGenerateBrief} loading={props.briefLoading} brief={props.brief} error={props.briefError} report={report} aiConfigured={props.aiConfigured} />
      </div>
    </div>
  );
}

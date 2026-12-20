import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, CircleAlert, Download, FileCode, FileText, FolderOpen, FolderUp, GitCompare, LoaderCircle, RotateCcw, ShieldCheck, Sparkles, TriangleAlert, WandSparkles } from "lucide-react";
import type { AdvisorBrief, AppliedFix, ModelInfo, ScanReport } from "../types";
import AdvisorPanel from "./AdvisorPanel";
import FindingCard from "./FindingCard";

interface Props {
  projectName: string;
  projectDescription: string;
  files: Record<string,string>;
  report: ScanReport;
  applied: AppliedFix[];
  diff: string;
  busyAction: string | null;
  onBack: () => void;
  onApplyFixes: () => void;
  onResetProject: () => void;
  onDownloadZip: () => void;
  onDownloadPatch: () => void;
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

function fileIcon(file: string) {
  if (file.endsWith(".json")) return "{ }";
  if (file.startsWith(".env")) return "ENV";
  if (file.endsWith(".css")) return "#";
  if (file.endsWith(".html")) return "<>";
  return "JS";
}

export default function Workspace(props: Props) {
  const { projectName, projectDescription, files, report, applied, diff, busyAction, onApplyFixes, onResetProject, onDownloadZip, onDownloadPatch, onFolder, onFiles, onBack } = props;
  const [activeTab, setActiveTab] = useState<Tab>("findings");
  const [expandedId, setExpandedId] = useState<string | null>(report.findings[0]?.id ?? null);
  const fixable = report.findings.filter((f) => f.autofix).length;
  const changedFiles = useMemo(() => new Set(applied.map((item) => item.file)), [applied]);
  const fileEntries = useMemo(() => Object.entries(files).sort(([a], [b]) => a.localeCompare(b)), [files]);
  const blocker = report.verdict === "blocked";
  const almost = report.verdict === "almost";

  useEffect(() => {
    setExpandedId(report.findings[0]?.id ?? null);
    if (report.findings.length === 0 && diff) setActiveTab("patch");
  }, [report.scannedAt, diff]);

  const verdictLabel = blocker ? "Not ready" : almost ? "Almost ready" : "Ready for preflight";
  const headline = blocker
    ? `${report.counts.blockers} blocker${report.counts.blockers === 1 ? "" : "s"} between ${projectName} and launch.`
    : almost
      ? `No blockers. ${report.counts.warnings} warning${report.counts.warnings === 1 ? "" : "s"} to review.`
      : applied.length ? `All clear. ${applied.length} fixes changed the verdict.` : `All clear. ${report.counts.passed} launch checks passed.`;
  const subline = blocker
    ? "The local build can still look healthy. These findings break the deployed path."
    : almost ? "Nothing is stopping the deploy in the supported rules. Resolve the remaining warning for a clean report." : "Every supported launch rule passed on the current bundle.";

  return (
    <div className="workspace">
      <div className="workspace-top">
        <button className="text-button back-button" onClick={onBack}><ArrowLeft size={16} /> New scan</button>
        <div className="project-heading">
          <div className="project-mark">{projectName.slice(0, 1).toUpperCase()}</div>
          <div><div className="project-title-row"><h1>{projectName}</h1><span className="preflight-pill"><span /> PREFLIGHT</span></div><p>{projectDescription}</p></div>
        </div>
        <div className="stack-tags"><span>{report.stack.frontend}</span><span>{report.stack.backend}</span><span>{report.stack.target}</span></div>
      </div>

      <div className="workspace-grid">
        <aside className="bundle-panel card" aria-label="Project files">
          <div className="bundle-head"><div><div className="micro-label">PROJECT BUNDLE</div><h2>Files inspected</h2></div><span className="count-pill">{files ? Object.keys(files).length : report.files.length}</span></div>
          <div className="bundle-files">
            {fileEntries.map(([name, content]) => (
              <div className={`bundle-file ${changedFiles.has(name) ? "is-changed" : ""}`} key={name}>
                <span className="file-badge">{fileIcon(name)}</span>
                <div><strong>{name.split("/").pop()}</strong><small>{name.includes("/") ? name.slice(0, name.lastIndexOf("/")) + "/" : "project root"}</small></div>
                {changedFiles.has(name) ? <span className="changed-dot" title="Changed by LaunchCheck">fixed</span> : <span className="file-size">{(new Blob([content]).size / 1024).toFixed(1)}k</span>}
              </div>
            ))}
          </div>
          <div className="bundle-actions">
            <button className="btn btn-secondary btn-small" onClick={onFolder}><FolderUp size={15} /> Upload folder</button>
            <button className="text-button" onClick={onFiles}>Choose files</button>
          </div>
          <div className="bundle-foot"><ShieldCheck size={15} /><span>Bundles are scanned in memory and never stored.</span></div>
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
                {fixable > 0 && (
                  <button className="btn btn-primary" onClick={onApplyFixes} disabled={busyAction !== null}>
                    {busyAction === "fix" ? <LoaderCircle className="spin" size={18} /> : <WandSparkles size={18} />}
                    {busyAction === "fix" ? "Applying fixes…" : `Apply ${fixable} safe fix${fixable === 1 ? "" : "es"}`}
                  </button>
                )}
                {report.ready && (
                  <button className="btn btn-primary" onClick={onDownloadZip} disabled={busyAction !== null}>
                    {busyAction === "zip" ? <LoaderCircle className="spin" size={18} /> : <Download size={18} />}
                    {busyAction === "zip" ? "Packaging…" : "Download fixed bundle"}
                  </button>
                )}
                {diff && <button className="btn btn-secondary" onClick={onDownloadPatch}><Download size={16} /> Download .patch</button>}
              </div>
            </div>
            <div className="verdict-stats">
              <div className="stat stat-blocker"><CircleAlert size={16} /><strong>{report.counts.blockers}</strong><span>blocker{report.counts.blockers === 1 ? "" : "s"}</span></div>
              <div className="stat stat-warning"><TriangleAlert size={16} /><strong>{report.counts.warnings}</strong><span>warning{report.counts.warnings === 1 ? "" : "s"}</span></div>
              <div className="stat stat-passed"><CheckCircle2 size={16} /><strong>{report.counts.passed}</strong><span>passed</span></div>
              <div className="verdict-stamp"><ShieldCheck size={16} /> Rules decide. AI explains.</div>
            </div>
            {applied.length > 0 && (
              <div className={`applied-banner ${report.ready ? "is-clear" : "is-partial"}`}>
                <div className="applied-icon">{report.ready ? <Check size={18} /> : <WandSparkles size={18} />}</div>
                <div><strong>{report.ready ? `${applied.length} safe fixes applied. Preflight rerun is clean.` : `${applied.length} safe fixes applied. ${report.counts.blockers} blocker${report.counts.blockers === 1 ? "" : "s"} still need attention.`}</strong><span>{applied.map((item) => item.file).filter((file, i, all) => all.indexOf(file) === i).join(" · ")}</span></div>
                <button className="text-button" onClick={onResetProject}><RotateCcw size={14} /> Restore original</button>
              </div>
            )}
          </section>

          <section className="report-card card">
            <div className="tab-row" role="tablist" aria-label="Report views">
              <button role="tab" aria-selected={activeTab === "findings"} className={activeTab === "findings" ? "is-active" : ""} onClick={() => setActiveTab("findings")}>Findings <span>{report.findings.length}</span></button>
              <button role="tab" aria-selected={activeTab === "passed"} className={activeTab === "passed" ? "is-active" : ""} onClick={() => setActiveTab("passed")}>Passed <span>{report.passed.length}</span></button>
              {diff && <button role="tab" aria-selected={activeTab === "patch"} className={activeTab === "patch" ? "is-active" : ""} onClick={() => setActiveTab("patch")}><GitCompare size={15} /> Patch <span>{applied.length}</span></button>}
            </div>
            {activeTab === "findings" && (
              <div className="findings-list">
                {report.findings.length === 0 ? (
                  <div className="clear-state"><div className="clear-icon"><Check size={28} /></div><h3>No unresolved findings.</h3><p>The rerun checked the patched bundle and found no blockers or warnings in the supported rules.</p>{diff && <button className="btn btn-secondary btn-small" onClick={() => setActiveTab("patch")}><GitCompare size={15} /> Review applied patch</button>}</div>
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
                <div className="patch-head"><div><GitCompare size={18} /><div><strong>Unified diff</strong><span>{applied.length} edits across {changedFiles.size} files</span></div></div><button className="btn btn-secondary btn-small" onClick={onDownloadPatch}><Download size={15} /> Download patch</button></div>
                <pre className="diff-code">{diff.split("\n").map((line, index) => <span key={index} className={line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-del" : line.startsWith("@@") ? "diff-hunk" : line.startsWith("+++") || line.startsWith("---") || line.startsWith("===") ? "diff-file" : ""}>{line || " "}</span>)}</pre>
              </div>
            )}
          </section>
        </div>

        <AdvisorPanel models={props.models} selectedModel={props.selectedModel} onSelectModel={props.onSelectModel} onGenerate={props.onGenerateBrief} loading={props.briefLoading} brief={props.brief} error={props.briefError} report={report} aiConfigured={props.aiConfigured} />
      </div>
    </div>
  );
}

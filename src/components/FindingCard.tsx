import { CheckCircle2, ChevronDown, CircleAlert, FileCode, TriangleAlert, WandSparkles } from "lucide-react";
import type { Finding } from "../types";

interface Props { finding: Finding; index: number; expanded: boolean; onToggle: () => void; }

export default function FindingCard({ finding, index, expanded, onToggle }: Props) {
  const blocker = finding.severity === "blocker";
  return (
    <article className={`finding-card ${blocker ? "is-blocker" : "is-warning"} ${expanded ? "is-open" : ""}`} style={{ animationDelay: `${index * 55}ms` }}>
      <button className="finding-summary" onClick={onToggle} aria-expanded={expanded}>
        <span className="finding-status-icon">{blocker ? <CircleAlert size={19} /> : <TriangleAlert size={19} />}</span>
        <span className="finding-summary-main">
          <span className="finding-kicker"><span className="severity-label">{blocker ? "Blocker" : "Warning"}</span><span>{finding.category}</span></span>
          <strong>{finding.title}</strong>
        </span>
        <span className="finding-file"><FileCode size={14} />{finding.file}{finding.line ? <em>:{finding.line}</em> : null}</span>
        <span className="finding-chevron"><ChevronDown size={18} /></span>
      </button>
      {expanded && (
        <div className="finding-detail">
          <div className="evidence-block">
            <div className="detail-label">EVIDENCE</div>
            <pre><code>{finding.evidence}</code></pre>
          </div>
          <div className="detail-grid">
            <div><div className="detail-label">WHAT’S WRONG</div><p>{finding.explanation}</p></div>
            <div><div className="detail-label">WHY IT BREAKS</div><p>{finding.impact}</p></div>
          </div>
          <div className="fix-callout">
            <span className="fix-callout-icon">{finding.autofix ? <WandSparkles size={18} /> : <CheckCircle2 size={18} />}</span>
            <div><div className="detail-label">{finding.autofix ? "SAFE FIX AVAILABLE" : "RECOMMENDED FIX"}</div><p>{finding.fixSummary}</p></div>
            <span className="fix-mode">{finding.autofix ? "Autofix" : "Manual"}</span>
          </div>
        </div>
      )}
    </article>
  );
}

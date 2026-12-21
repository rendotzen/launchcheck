import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, Clock3, Code2, LoaderCircle, Network, Radio, RefreshCw } from "lucide-react";

let mermaidLoader: Promise<(typeof import("mermaid"))["default"]> | null = null;

function loadMermaid() {
  if (!mermaidLoader) {
    mermaidLoader = import("mermaid").then((module) => {
      const mermaid = module.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        fontFamily: "Manrope Variable, Manrope, sans-serif",
        themeVariables: {
          primaryColor: "#fffdf8",
          primaryTextColor: "#173d2d",
          primaryBorderColor: "#8da691",
          lineColor: "#607c69",
          secondaryColor: "#e8f1df",
          tertiaryColor: "#f3f5ec",
          clusterBkg: "#f7f8f1",
          clusterBorder: "#cbd7c8",
          edgeLabelBackground: "#fffdf8",
          fontSize: "13px",
        },
      });
      return mermaid;
    });
  }
  return mermaidLoader;
}

function compactTime(value?: string | null): string {
  if (!value) return "not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "not recorded";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function ArchitectureDiagram({
  code,
  projectId,
  summary,
  features,
  live = false,
  generatedAt,
  checkedAt,
  refreshing = false,
  onRefresh,
}: {
  code: string;
  projectId: string;
  summary: string;
  features: string[];
  live?: boolean;
  generatedAt?: string;
  checkedAt?: string | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const rawId = useId();
  const renderSequence = useRef(0);
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    renderSequence.current += 1;
    const renderId = `lc-mermaid-${projectId}-${rawId}-${renderSequence.current}`.replace(/[^A-Za-z0-9_-]/g, "-");
    loadMermaid()
      .then((mermaid) => mermaid.render(renderId, code))
      .then((result) => {
        if (cancelled) return;
        const accessibleSvg = result.svg.replace(/<svg\b([^>]*)>/, '<svg$1 aria-label="Project architecture diagram"><title>Project architecture diagram</title>');
        setSvg(accessibleSvg);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : "The Mermaid diagram could not be rendered.");
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [code, projectId, rawId]);

  return (
    <section
      className={`architecture-card card ${live ? "is-live" : ""}`}
      aria-labelledby="architecture-title"
      data-architecture-generated-at={generatedAt ?? ""}
      data-architecture-checked-at={checkedAt ?? ""}
    >
      <div className="architecture-heading">
        <div className="runner-title-row">
          <span className="runner-icon"><Network size={19} /></span>
          <div><div className="micro-label">CURRENT ARCHITECTURE</div><h2 id="architecture-title">How this project fits together</h2></div>
        </div>
        <div className="architecture-actions">
          {live
            ? <span className="architecture-source is-live"><Radio size={13} /> Live data flow</span>
            : <span className="architecture-source"><CheckCircle2 size={13} /> Generated from bundle evidence</span>}
          {onRefresh && (
            <button type="button" className="architecture-refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh architecture" title="Re-scan the current bundle and regenerate this diagram">
              <RefreshCw className={refreshing ? "spin" : ""} size={13} />
            </button>
          )}
        </div>
      </div>
      <p className="architecture-summary">{summary}</p>
      <p className="architecture-freshness">
        <Clock3 size={12} />
        <span>Diagram generated {compactTime(generatedAt)}</span>
        {live && <><i /> <span>source checked {refreshing ? "now…" : compactTime(checkedAt)}</span></>}
        {refreshing && <><i /> <span>refreshing…</span></>}
      </p>
      <div className="architecture-canvas">
        {loading && <div className="architecture-loading"><LoaderCircle className="spin" size={19} /> Rendering Mermaid diagram…</div>}
        {!loading && !error && <div className="mermaid-output" dangerouslySetInnerHTML={{ __html: svg }} />}
        {!loading && error && (
          <div className="architecture-error" role="alert">
            <strong>Mermaid rendering failed.</strong>
            <span>{error}</span>
            <pre>{code}</pre>
          </div>
        )}
      </div>
      <div className="architecture-features">
        {features.map((feature) => <span key={feature}>{feature}</span>)}
      </div>
      <details className="architecture-source-code">
        <summary><Code2 size={14} /> View Mermaid source</summary>
        <pre>{code}</pre>
      </details>
    </section>
  );
}

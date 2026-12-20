import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Code2, ShieldCheck, Upload, X } from "lucide-react";
import { api } from "./lib/api";
import type { AdvisorBrief, AppliedFix, DemoResponse, ModelInfo, ScanReport } from "./types";
import Landing from "./components/Landing";
import Workspace from "./components/Workspace";

const FALLBACK_MODELS: ModelInfo[] = [
  { id: "deepseek-v4p1-flash-1214", label: "DeepSeek V4.1 Flash", vendor: "DeepSeek", note: "Standard · fast triage" },
  { id: "kimi-latest", label: "Kimi K3.1 Pro", vendor: "Moonshot AI", note: "Standard · deeper review" },
];

const TEXT_FILE = /\.(json|ya?ml|toml|js|jsx|ts|tsx|mjs|cjs|css|html|md|txt|patch|gitignore)$/i;
const SKIP_PATH = /(^|\/)(node_modules|\.git|dist|dist-server|coverage|\.next|vendor)(\/|$)/;
const MAX_FILES = 120;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
}

export default function App() {
  const [files, setFiles] = useState<Record<string,string>>({});
  const [report, setReport] = useState<ScanReport | null>(null);
  const [originalFiles, setOriginalFiles] = useState<Record<string,string> | null>(null);
  const [originalReport, setOriginalReport] = useState<ScanReport | null>(null);
  const [projectName, setProjectName] = useState("Tasklight");
  const [projectDescription, setProjectDescription] = useState("");
  const [applied, setApplied] = useState<AppliedFix[]>([]);
  const [diff, setDiff] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [advisorModel, setAdvisorModel] = useState("deepseek-v4p1-flash-1214");
  const [brief, setBrief] = useState<AdvisorBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    api.health().then((health) => {
      setAiConfigured(health.aiConfigured);
      if (health.allowedModels?.length) {
        const standardOnly = health.allowedModels.filter((model) => !model.id.toLowerCase().includes("ultrafast"));
        setModels(standardOnly);
        if (!standardOnly.some((model) => model.id === advisorModel) && standardOnly[0]) setAdvisorModel(standardOnly[0].id);
      }
    }).catch(() => setAiConfigured(null));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function clearAi() { setBrief(null); setBriefError(null); setBriefLoading(false); }

  async function loadDemo() {
    setBusyAction("demo");
    clearAi();
    try {
      const demo: DemoResponse = await api.demo();
      setFiles(demo.files);
      setOriginalFiles(demo.files);
      setReport(demo.report);
      setOriginalReport(demo.report);
      setProjectName(demo.name);
      setProjectDescription(demo.description);
      setApplied([]);
      setDiff("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  async function handleFileList(list: FileList | File[]) {
    const candidates = Array.from(list);
    if (!candidates.length) return;
    setBusyAction("upload");
    clearAi();
    try {
      const usable = candidates.filter((file) => {
        const path = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, "/");
        const base = path.split("/").pop() || "";
        return !SKIP_PATH.test(path) && (TEXT_FILE.test(base) || base.startsWith(".env")) && file.size <= 320_000 && !base.endsWith("package-lock.json");
      }).slice(0, MAX_FILES);
      if (!usable.length) throw new Error("No supported source or configuration files were found. Choose a React + Express project folder.");
      const rawPaths = usable.map((file) => ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, "/"));
      const firstSegment = rawPaths[0].includes("/") ? rawPaths[0].split("/")[0] + "/" : "";
      const stripRoot = firstSegment && rawPaths.every((item) => item.startsWith(firstSegment));
      const uploaded: Record<string,string> = {};
      for (let index = 0; index < usable.length; index += 1) {
        const path = stripRoot ? rawPaths[index].slice(firstSegment.length) : rawPaths[index];
        uploaded[path] = await usable[index].text();
      }
      const result = await api.scan(uploaded);
      let detectedName = stripRoot ? firstSegment.slice(0, -1) : "Uploaded project";
      try { const pkg = JSON.parse(uploaded["package.json"] || "{}"); if (typeof pkg.name === "string" && pkg.name.trim()) detectedName = pkg.name.replace(/^@[^/]+\//, ""); } catch { /* use folder name */ }
      setFiles(uploaded);
      setOriginalFiles(uploaded);
      setReport(result.report);
      setOriginalReport(result.report);
      setProjectName(detectedName);
      setProjectDescription(`Uploaded bundle · ${usable.length} source and configuration files scanned in memory.`);
      setApplied([]);
      setDiff("");
      window.scrollTo({ top: 0, behavior: "smooth" });
      setToast(`Scanned ${usable.length} files.`);
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  async function handleApplyFixes() {
    if (!report) return;
    setBusyAction("fix");
    clearAi();
    try {
      const result = await api.fix(files);
      setFiles(result.files);
      setReport(result.report);
      setApplied(result.applied);
      setDiff(result.diff);
      setToast(result.report.ready ? `${result.applied.length} fixes applied. Preflight rerun is clean.` : `${result.applied.length} fixes applied. Some blockers still need manual work.`);
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  function handleResetProject() {
    if (!originalFiles || !originalReport) return;
    setFiles(originalFiles);
    setReport(originalReport);
    setApplied([]);
    setDiff("");
    clearAi();
    setToast("Restored the original bundle and report.");
  }

  async function handleGenerateBrief() {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const result = await api.advisor(files, advisorModel);
      setBrief(result.brief);
    } catch (error) { setBriefError((error as Error).message); }
    finally { setBriefLoading(false); }
  }

  async function handleDownloadZip() {
    if (!report) return;
    setBusyAction("zip");
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const folder = zip.folder(slugify(projectName) + "-fixed");
      for (const [name, content] of Object.entries(files)) folder?.file(name, content);
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBlob(blob, slugify(projectName) + "-fixed.zip");
      setToast("Fixed project bundle downloaded.");
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  function handleDownloadPatch() {
    if (!diff) return;
    downloadBlob(new Blob([diff], { type: "text/x-patch;charset=utf-8" }), slugify(projectName) + "-launchcheck.patch");
    setToast("Unified patch downloaded.");
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (event.dataTransfer.files?.length) handleFileList(event.dataTransfer.files);
  }

  return (
    <div className="app-shell" onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDragActive(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { event.preventDefault(); dragDepth.current -= 1; if (dragDepth.current <= 0) setDragActive(false); }} onDrop={onDrop}>
      <header className="topbar">
        <button className="brand" onClick={() => { setReport(null); setApplied([]); setDiff(""); clearAi(); window.scrollTo(0, 0); }} aria-label="LaunchCheck home">
          <span className="brand-mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 17.5 12.2 22.5 25 8.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 6.5h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity=".45" /></svg></span>
          <span className="brand-name">LaunchCheck</span><span className="brand-edition">PREFLIGHT</span>
        </button>
        <div className="topbar-right">
          <span className="model-policy"><ShieldCheck size={15} /><span>Kimi + DeepSeek</span><i />Standard only</span>
          {report && <button className="btn btn-secondary btn-small topbar-upload" onClick={() => folderInput.current?.click()}><Upload size={15} /> Upload</button>}
          <a className="topbar-link" href="https://github.com/rendotzen/launchcheck" target="_blank" rel="noreferrer"><Code2 size={17} /><span>Source</span></a>
        </div>
      </header>

      <main>
        {report ? (
          <Workspace projectName={projectName} projectDescription={projectDescription} files={files} report={report} applied={applied} diff={diff} busyAction={busyAction} onBack={() => { setReport(null); clearAi(); window.scrollTo(0, 0); }} onApplyFixes={handleApplyFixes} onResetProject={handleResetProject} onDownloadZip={handleDownloadZip} onDownloadPatch={handleDownloadPatch} onFolder={() => folderInput.current?.click()} onFiles={() => fileInput.current?.click()} models={models} selectedModel={advisorModel} onSelectModel={setAdvisorModel} onGenerateBrief={handleGenerateBrief} briefLoading={briefLoading} brief={brief} briefError={briefError} aiConfigured={aiConfigured} />
        ) : (
          <Landing onDemo={loadDemo} onFolder={() => folderInput.current?.click()} onFiles={() => fileInput.current?.click()} loading={busyAction !== null} />
        )}
      </main>

      <footer className="footer">
        <div><span className="brand-mark brand-mark-small"><CheckCircle2 size={16} /></span><strong>LaunchCheck</strong><span>Preflight for the last mile.</span></div>
        <div className="footer-meta"><span>Deterministic checks</span><i /><span>Grounded AI briefs</span><i /><span>Built with Fireworks Nexus</span></div>
      </footer>

      <input ref={folderInput} className="visually-hidden" type="file" multiple {...({ webkitdirectory: "", directory: "" } as Record<string,string>)} onChange={(event) => { if (event.target.files) handleFileList(event.target.files); event.target.value = ""; }} />
      <input ref={fileInput} className="visually-hidden" type="file" multiple onChange={(event) => { if (event.target.files) handleFileList(event.target.files); event.target.value = ""; }} />

      {dragActive && <div className="drop-overlay"><div className="drop-card"><Upload size={30} /><strong>Drop the project bundle to scan it.</strong><span>Source and config files only · up to 120 files</span></div></div>}
      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">{toast && <><CheckCircle2 size={17} /><span>{toast}</span><button onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={15} /></button></>}</div>
    </div>
  );
}

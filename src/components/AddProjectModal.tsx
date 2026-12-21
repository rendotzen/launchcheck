import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, FileSearch, FolderGit2, FolderUp, GitBranch, LoaderCircle, Sparkles, Upload, X } from "lucide-react";
import type { GitHubRepoSummary, ProjectState } from "../types";

type Mode = "folder" | "github" | "upload";

interface Props {
  open: boolean;
  localImportAvailable: boolean;
  connectedProjects: ProjectState[];
  onClose: () => void;
  onAddDemo: () => Promise<void>;
  onAddFolder: (path: string) => Promise<void>;
  onAddGithub: (url: string) => Promise<void>;
  onUploadFolder: () => void;
  onUploadFiles: () => void;
}

export default function AddProjectModal({ open, localImportAvailable, connectedProjects, onClose, onAddDemo, onAddFolder, onAddGithub, onUploadFolder, onUploadFiles }: Props) {
  const demoConnected = connectedProjects.some((project) => project.source.kind === "demo");
  const [mode, setMode] = useState<Mode>("folder");
  const [folderPath, setFolderPath] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [profileOwner, setProfileOwner] = useState<string | null>(null);
  const [profileRepos, setProfileRepos] = useState<GitHubRepoSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(null);
    setProfileOwner(null);
    setProfileRepos([]);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  async function submitFolder(event: React.FormEvent) {
    event.preventDefault();
    if (!folderPath.trim()) { setError("Enter an absolute folder path."); return; }
    setBusy("folder"); setError(null);
    try { await onAddFolder(folderPath.trim()); setFolderPath(""); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  }

  async function submitGithubUrl(url: string) {
    setBusy("github"); setError(null);
    try {
      await onAddGithub(url);
      setGithubUrl("");
      setProfileOwner(null);
      setProfileRepos([]);
    } catch (reason) {
      const failure = reason as Error & { code?: string; repos?: GitHubRepoSummary[]; owner?: string };
      if (failure.code === "GITHUB_CHOOSE_REPO" && failure.repos?.length) {
        setProfileOwner(failure.owner ?? "this profile");
        setProfileRepos(failure.repos);
        setError(null);
      } else {
        setProfileRepos([]);
        setProfileOwner(null);
        setError(failure.message);
      }
    } finally { setBusy(null); }
  }

  function submitGithub(event: React.FormEvent) {
    event.preventDefault();
    if (!githubUrl.trim()) { setError("Enter a GitHub repository or profile URL."); return; }
    void submitGithubUrl(githubUrl.trim());
  }

  async function submitDemo() {
    setBusy("demo"); setError(null);
    try { await onAddDemo(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="project-modal" role="dialog" aria-modal="true" aria-labelledby="add-project-title" ref={dialogRef}>
        <div className="project-modal-head">
          <div><div className="micro-label">CONNECT NEW PROJECT</div><h2 id="add-project-title">Connect a new project</h2></div>
          <button className="modal-close" onClick={onClose} disabled={busy !== null} aria-label="Close add project dialog"><X size={18} /></button>
        </div>
        <p className="project-modal-intro">This creates a <strong>new connection</strong>. It will be added as a separate project in the sidebar without changing any already connected project.</p>
        <div className="connection-context-row">
          <span className="new-connection-badge"><span /> NEW CONNECTION</span>
          <span className="already-connected-count"><CheckCircle2 size={13} /> {connectedProjects.length} already connected</span>
          {connectedProjects.length > 0 && <span className="connected-project-names">{connectedProjects.map((project) => project.name).join(" · ")}</span>}
        </div>

        <div className="project-mode-tabs" role="tablist" aria-label="Project source">
          <button role="tab" aria-selected={mode === "folder"} className={mode === "folder" ? "is-active" : ""} onClick={() => { setMode("folder"); setError(null); }}><FolderGit2 size={15} /> Folder path</button>
          <button role="tab" aria-selected={mode === "github"} className={mode === "github" ? "is-active" : ""} onClick={() => { setMode("github"); setError(null); }}><GitBranch size={15} /> GitHub repo</button>
          <button role="tab" aria-selected={mode === "upload"} className={mode === "upload" ? "is-active" : ""} onClick={() => { setMode("upload"); setError(null); }}><Upload size={15} /> Upload files</button>
        </div>

        {mode === "folder" && (
          <form className="project-source-form" onSubmit={submitFolder}>
            <label htmlFor="project-folder-path">Local project folder</label>
            <div className="source-input-row"><FolderGit2 size={17} /><input id="project-folder-path" value={folderPath} onChange={(event) => setFolderPath(event.target.value)} placeholder="/home/you/projects/my-app" autoComplete="off" disabled={busy !== null} autoFocus /></div>
            {!localImportAvailable && <div className="source-warning"><CircleAlert size={15} /><span>Folder-path import only works when Spec Screen is running locally. On a hosted deployment, use GitHub or upload files.</span></div>}
            <div className="source-form-foot"><span>Source and config files are read in memory. Real <code>.env</code> files are skipped; secret-like values are redacted.</span><button className="btn btn-primary btn-small" disabled={busy !== null || !localImportAvailable}>{busy === "folder" ? <LoaderCircle className="spin" size={15} /> : <FolderUp size={15} />}{busy === "folder" ? "Scanning folder…" : "Scan folder"}</button></div>
          </form>
        )}

        {mode === "github" && (
          <form className="project-source-form" onSubmit={submitGithub}>
            <label htmlFor="project-github-url">Public GitHub repository or profile</label>
            <div className="source-input-row"><GitBranch size={17} /><input id="project-github-url" value={githubUrl} onChange={(event) => setGithubUrl(event.target.value)} placeholder="https://github.com/owner/repo or https://github.com/owner" autoComplete="off" disabled={busy !== null} autoFocus /></div>
            <div className="source-form-foot"><span>Paste a repository URL to import it, or a profile URL to choose from its public repositories. Private access requires a server-side <code>GITHUB_TOKEN</code>.</span><button className="btn btn-primary btn-small" disabled={busy !== null}>{busy === "github" ? <LoaderCircle className="spin" size={15} /> : <GitBranch size={15} />}{busy === "github" ? "Checking GitHub…" : "Import or find repos"}</button></div>
            {profileOwner && profileRepos.length > 0 && (
              <div className="github-profile-results" aria-label={`Repositories for ${profileOwner}`}>
                <div className="profile-results-head"><strong>Choose a repository</strong><span>{profileOwner} · {profileRepos.length} public repos</span></div>
                <div className="profile-repo-list">
                  {profileRepos.map((repo) => (
                    <button key={repo.fullName} onClick={() => { void submitGithubUrl(`https://github.com/${repo.fullName}`); }} disabled={busy !== null}>
                      <span><GitBranch size={14} /></span>
                      <div><strong>{repo.fullName}</strong><small>{repo.description || "No description"}{repo.fork ? " · fork" : ""}</small></div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {mode === "upload" && (
          <div className="project-upload-panel">
            <button className="upload-choice" onClick={onUploadFolder} disabled={busy !== null}><span><FolderUp size={22} /></span><div><strong>Upload a project folder</strong><small>Select the root folder; Spec Screen skips dependencies and build output.</small></div></button>
            <button className="upload-choice" onClick={onUploadFiles} disabled={busy !== null}><span><FileSearch size={22} /></span><div><strong>Choose source files</strong><small>Select the files you want to scan directly.</small></div></button>
          </div>
        )}

        {error && <div className="modal-error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}

        <div className={`project-modal-demo ${demoConnected ? "is-connected" : ""}`}>
          <div>
            <span className="micro-label">{demoConnected ? "ALREADY CONNECTED" : "DEMO PROJECT"}</span>
            <strong>{demoConnected ? "Tasklight demo is already in your sidebar" : "Connect the Tasklight demo project"}</strong>
            <small>{demoConnected ? "Use the existing demo to browse architecture, preflight, drift, fixes, and analytics." : "Includes a sample architecture, deployment issues, drift items, and brainstorm examples."}</small>
          </div>
          <button className="btn btn-secondary btn-small" onClick={submitDemo} disabled={busy !== null}>
            {busy === "demo" ? <LoaderCircle className="spin" size={15} /> : demoConnected ? <CheckCircle2 size={15} /> : <Sparkles size={15} />}
            {busy === "demo" ? "Opening demo…" : demoConnected ? "Open connected demo" : "Connect demo"}
          </button>
        </div>
      </div>
    </div>
  );
}

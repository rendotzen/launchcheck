import { CheckCircle2, FileSearch, FolderGit2, GitBranch, PanelLeftClose, PanelLeftOpen, Plus, ShieldCheck, Sparkles, X } from "lucide-react";
import type { LiveStatus, ProjectState } from "../types";

interface Props {
  projects: ProjectState[];
  selectedId: string | null;
  open: boolean;
  collapsed: boolean;
  liveStatusById: Record<string, LiveStatus>;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onHome: () => void;
  onToggleCollapse: () => void;
  onClose: () => void;
}

function SourceIcon({ kind }: { kind: ProjectState["source"]["kind"] }) {
  if (kind === "github") return <GitBranch size={14} />;
  if (kind === "folder") return <FolderGit2 size={14} />;
  if (kind === "upload") return <FileSearch size={14} />;
  return <Sparkles size={14} />;
}

export default function ProjectSidebar({ projects, selectedId, open, collapsed, liveStatusById, onSelect, onAdd, onHome, onToggleCollapse, onClose }: Props) {
  return (
    <aside className={`project-sidebar ${open ? "is-open" : ""} ${collapsed ? "is-collapsed" : ""}`} aria-label="Projects">
      <div className="sidebar-brand-row">
        <button className="brand sidebar-brand" onClick={onHome} title="Spec Screen home">
          <span className="brand-mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 17.5 12.2 22.5 25 8.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 6.5h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity=".45" /></svg></span>
          <span className="sidebar-brand-copy"><span className="brand-name">Spec Screen</span><span className="brand-edition">OPENSPEC</span></span>
        </button>
        <button className="sidebar-collapse" onClick={onToggleCollapse} aria-label={collapsed ? "Expand project sidebar" : "Collapse project sidebar"} aria-expanded={!collapsed} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <button className="sidebar-close" onClick={onClose} aria-label="Close project sidebar"><X size={17} /></button>
      </div>

      <div className="sidebar-section-head">
        <span className="micro-label">CONNECTED PROJECTS</span>
        <span className="count-pill">{projects.length}</span>
      </div>

      <button className="sidebar-add-button" onClick={onAdd} title="Connect new project"><span><Plus size={16} /></span><div><strong>Connect new project</strong><small>Start a separate project connection</small></div></button>

      <nav className="sidebar-project-list" aria-label="Saved projects">
        {projects.length === 0 ? (
          <div className="sidebar-empty"><FileSearch size={20} /><strong>No connected projects</strong><span>Connect a project to start mapping architecture and bugs.</span></div>
        ) : projects.map((project) => {
          const selected = project.id === selectedId;
          const liveStatus: LiveStatus = liveStatusById[project.id] ?? (project.source.kind === "folder" ? "live" : "static");
          const liveLabel = liveStatus === "live" ? "Live" : liveStatus === "syncing" ? "Syncing" : liveStatus === "offline" ? "Offline" : "Connected";
          return (
            <div className={`sidebar-project ${selected ? "is-selected" : ""}`} key={project.id} title={collapsed ? project.name : undefined}>
              <button className="sidebar-project-main" onClick={() => onSelect(project.id)} aria-current={selected ? "page" : undefined}>
                <span className="sidebar-project-avatar">
                  {project.name.slice(0, 1).toUpperCase()}
                  {liveStatus === "live" && <i className="sidebar-live-dot is-live" aria-hidden="true" />}
                </span>
                <span className="sidebar-project-copy">
                  <strong>{project.name}{project.source.kind === "demo" && <em className="demo-chip">DEMO</em>}</strong>
                  <small className={`sidebar-connected-line is-${liveStatus}`}>
                    {liveStatus === "static" ? <CheckCircle2 size={11} /> : <i className={`sidebar-status-dot is-${liveStatus}`} />}
                    <span>{liveLabel}</span><i className="sidebar-line-dot" /> <SourceIcon kind={project.source.kind} />{project.source.label}
                  </small>
                  <span className="sidebar-project-meta"><i className={`status-dot is-${project.report.verdict}`} />{project.report.score}/100 · {project.report.findings.length} open</span>
                </span>
              </button>
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-policy"><ShieldCheck size={14} /><span>Kimi + DeepSeek</span><i />Standard only</div>
        <div className="sidebar-safe"><CheckCircle2 size={13} /><span>Projects stay in this session. Secrets are not stored.</span></div>
      </div>
    </aside>
  );
}

import { useState, type FormEvent } from "react";
import { Check, FileSearch, FolderGit2, FolderUp, GitBranch, Pencil, Settings2, Trash2, Upload, Workflow, X } from "lucide-react";
import type { ProjectState } from "../types";
import RunnerPanel from "./RunnerPanel";
import OpenSpecPanel from "./OpenSpecPanel";

interface Props {
  project: ProjectState;
  onFolder: () => void;
  onFiles: () => void;
  onRenameProject: (name: string) => void;
  onRemoveProject?: () => void;
  onOpenWorkflow: () => void;
  onWorkflowStarted: (runId: string) => void;
}

export default function SettingsView({ project, onFolder, onFiles, onRenameProject, onRemoveProject, onOpenWorkflow, onWorkflowStarted }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);

  function submitRename(event: FormEvent) {
    event.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) return;
    onRenameProject(cleaned);
    setNameDraft(cleaned);
    setRenaming(false);
  }

  return (
    <div className="settings-view">
      <div className="view-heading">
        <div><div className="micro-label">PROJECT SETTINGS</div><h1>Routing, runner, and project source</h1><p>Settings are isolated from the Overview and Find and Fix views.</p></div>
      </div>

      <section className="settings-project-card card" aria-labelledby="settings-project-title">
        <div className="settings-project-main">
          <span className="runner-icon"><Settings2 size={19} /></span>
          <div>
            <div className="micro-label">PROJECT SOURCE</div>
            {renaming ? (
              <form className="project-rename-form" onSubmit={submitRename}>
                <input aria-label="Project display name" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} maxLength={80} autoFocus />
                <button type="submit" className="project-rename-action" aria-label="Save project name" disabled={!nameDraft.trim()}><Check size={15} /></button>
                <button type="button" className="project-rename-action" aria-label="Cancel rename" onClick={() => { setNameDraft(project.name); setRenaming(false); }}><X size={15} /></button>
              </form>
            ) : (
              <div className="settings-project-title-row">
                <h2 id="settings-project-title">{project.name}</h2>
                <button type="button" className="project-rename-button" aria-label={`Rename ${project.name}`} onClick={() => { setNameDraft(project.name); setRenaming(true); }}><Pencil size={12} /> Rename</button>
              </div>
            )}
            <p>{project.source.kind === "github" ? <GitBranch size={14} /> : project.source.kind === "folder" ? <FolderGit2 size={14} /> : project.source.kind === "upload" ? <FileSearch size={14} /> : <Upload size={14} />}<span>{project.source.detail ?? project.source.label}</span></p>
          </div>
        </div>
        <div className="settings-project-actions">
          <button className="btn btn-primary btn-small" onClick={onOpenWorkflow}><Workflow size={15} /> Open workflow</button>
          <button className="btn btn-secondary btn-small" onClick={onFolder}><FolderUp size={15} /> Replace from folder</button>
          <button className="btn btn-secondary btn-small" onClick={onFiles}><Upload size={15} /> Replace from files</button>
          {onRemoveProject && (
            <button type="button" className="btn btn-secondary btn-small" onClick={onRemoveProject}><Trash2 size={15} /> Remove from sidebar</button>
          )}
        </div>
      </section>

      <OpenSpecPanel />

      <RunnerPanel projectId={project.id} projectName={project.name} report={project.report} files={project.files} runDeploymentPreflight={project.deploymentPreflightEnabled} runDocumentationDrift={project.documentationDriftEnabled} onWorkflowStarted={onWorkflowStarted} onOpenWorkflow={onOpenWorkflow} />
    </div>
  );
}

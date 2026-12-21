import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Wrench,
  CheckCircle2,
  Code2,
  LayoutDashboard,
  Menu,
  Settings,
  ShieldCheck,
  Upload,
  Workflow,
  X,
} from "lucide-react";
import { api } from "./lib/api";
import type {
  AppliedFix,
  FixSelection,
  FixVerification,
  LiveSyncState,
  LiveStatus,
  ModelInfo,
  ProjectBundleResponse,
  ProjectSource,
  ProjectState,
  ProjectView,
  RunsSnapshot,
  RunSummary,
  ScanFlags,
  ScanReport,
  WorkflowFocus,
} from "./types";
import AddProjectModal from "./components/AddProjectModal";
import AnalyticsView from "./components/AnalyticsView";
import FindFixView from "./components/FindFixView";
import Landing from "./components/Landing";
import OverviewView from "./components/OverviewView";
import ProjectSidebar from "./components/ProjectSidebar";
import SettingsView from "./components/SettingsView";
import WorkflowView from "./components/WorkflowView";

const FALLBACK_MODELS: ModelInfo[] = [
  { id: "deepseek-v4p1-flash-1214", label: "DeepSeek V4.1 Flash", vendor: "DeepSeek", note: "Standard · fast triage" },
  { id: "kimi-latest", label: "Kimi K3.1 Pro", vendor: "Moonshot AI", note: "Standard · deeper review" },
];

// Intake policy mirrors server/projectImport.ts and server/index.ts — keep in sync.
const TEXT_FILE = /\.(json|jsonc|json5|ya?ml|toml|[cm]?[jt]sx?|css|s[ac]ss|less|html?|md|mdx|txt|text|patch|diff|py|pyi|go|rs|rb|php|java|kt|kts|scala|groovy|gradle|cs|fs|c|cc|cpp|cxx|h|hh|hpp|swift|dart|lua|r|jl|exs?|erl|hrl|clj|cljs|hs|ml|mli|sql|sh|bash|zsh|fish|ps1|bat|cmd|vue|svelte|astro|ejs|hbs|pug|jade|twig|liquid|jinja2?|erb|xml|svg|csv|tsv|ini|cfg|conf|properties|graphql|gql|proto|tf|hcl|mod|sum|gitignore|gitattributes|gitmodules|dockerignore|editorconfig|npmrc|yarnrc|nvmrc|babelrc|eslintrc|prettierrc|browserslistrc|pylintrc|stylelintrc)$/i;
const SPECIAL_FILE = /^(?:Dockerfile(?:\.[A-Za-z0-9._-]+)?|Containerfile|Makefile|Procfile|Gemfile|Rakefile|Podfile|Justfile|Brewfile|Caddyfile|Vagrantfile|Fastfile|Appfile|Pipfile|LICENSE(?:\.[A-Za-z0-9._-]+)?|NOTICE|AUTHORS|README|CHANGELOG|CHANGES|HISTORY|CONTRIBUTING|CODEOWNERS|\.node-version|\.python-version|\.ruby-version|\.tool-versions)$/i;
const ENV_FILE = /^\.env\.(?:example|sample|template|production(?:\.local)?)$/i;
const LOCK_FILE = /^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|composer\.lock|Gemfile\.lock|Cargo\.lock|Pipfile\.lock)$/i;
const SKIP_PATH = /(^|\/)(node_modules|\.git|dist|dist-server|coverage|\.next|vendor|__pycache__|\.venv|venv|target|build|out|obj|Pods|\.dart_tool|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.turbo|\.parcel-cache|\.cache|\.idea|\.vscode)(\/|$)/;
const MAX_FILES = 240;
const MAX_FILE_BYTES = 512_000;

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

function newProjectId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `project-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function flagsFor(project: Pick<ProjectState, "deploymentPreflightEnabled" | "documentationDriftEnabled">): ScanFlags {
  return {
    runDeploymentPreflight: project.deploymentPreflightEnabled,
    runDocumentationDrift: project.documentationDriftEnabled,
  };
}

const SELF_PROJECT_ALIAS = "Pulseboard";

function defaultProjectAlias(importedName: string): string | undefined {
  return importedName.trim().toLowerCase() === "spec-screen" ? SELF_PROJECT_ALIAS : undefined;
}

function createProject(bundle: ProjectBundleResponse, source: ProjectSource): ProjectState {
  const originalFiles = structuredClone(bundle.files);
  const originalReport = structuredClone(bundle.report);
  return {
    id: newProjectId(),
    name: source.displayName?.trim() || bundle.name,
    description: bundle.description,
    source,
    sourceFingerprint: bundle.fingerprint ?? null,
    files: bundle.files,
    originalFiles,
    report: bundle.report,
    originalReport,
    applied: [],
    verification: null,
    diff: "",
    deploymentPreflightEnabled: bundle.report.deploymentPreflight.status !== "not_run",
    documentationDriftEnabled: bundle.report.documentationDrift.status !== "not_run",
    showBrainstorm: false,
    brief: null,
    briefLoading: false,
    briefError: null,
    workflowRunId: null,
    addedAt: new Date().toISOString(),
  };
}

function initialLiveSync(kind: ProjectSource["kind"]): LiveSyncState {
  const now = new Date().toISOString();
  const watched = kind === "folder" || kind === "github";
  return {
    status: watched ? "live" : "static",
    lastCheckedAt: now,
    lastSyncedAt: now,
    error: null,
  };
}

function isWatchedSource(project: ProjectState): boolean {
  return Boolean(project.source.detail) && (project.source.kind === "folder" || project.source.kind === "github");
}

function normalizeGithubProjectKey(value: string): string | null {
  const cleaned = value.trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const parts = cleaned.split("/").filter(Boolean);
  return parts.length >= 2 ? `${parts[0].toLowerCase()}/${parts[1].toLowerCase()}` : null;
}

function sameFileMaps(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
}

const VIEW_ITEMS: Array<{ id: ProjectView; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "workflow", label: "Workflow", icon: Workflow },
  { id: "scan", label: "Find and Fix", icon: Wrench },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
];

interface StoredProjectSource {
  kind: ProjectSource["kind"];
  detail?: string;
  displayName?: string;
}

const STORED_PROJECTS_KEY = "launchcheck:projects";

export default function App() {
  const [projects, setProjects] = useState<ProjectState[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ProjectView>("overview");
  const [workflowFocus, setWorkflowFocus] = useState<WorkflowFocus | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem("launchcheck:sidebar-collapsed") === "true"; } catch { return false; }
  });
  const [addOpen, setAddOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [localImportAvailable, setLocalImportAvailable] = useState(false);
  const [advisorModel, setAdvisorModel] = useState("deepseek-v4p1-flash-1214");
  const [toast, setToast] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [liveSyncById, setLiveSyncById] = useState<Record<string, LiveSyncState>>({});
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const revisions = useRef<Record<string, number>>({});
  const hydratedRef = useRef(false);
  const projectsRef = useRef<ProjectState[]>([]);
  const sourceSyncInFlight = useRef<Set<string>>(new Set());
  const githubFailureCount = useRef<Record<string, number>>({});
  const githubRetryAfter = useRef<Record<string, number>>({});
  const lastSelectedId = useRef<string | null>(null);

  const selectedProject = projects.find((project) => project.id === selectedId) ?? null;
  projectsRef.current = projects;

  useEffect(() => {
    api.health().then((health) => {
      setAiConfigured(health.aiConfigured);
      setLocalImportAvailable(Boolean(health.localProjectImport));
      if (health.allowedModels?.length) {
        const standardOnly = health.allowedModels.filter((model) => !model.id.toLowerCase().includes("ultrafast"));
        setModels(standardOnly);
        if (!standardOnly.some((model) => model.id === advisorModel) && standardOnly[0]) setAdvisorModel(standardOnly[0].id);
      }
    }).catch(() => setAiConfigured(null));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    try { window.localStorage.setItem("launchcheck:sidebar-collapsed", String(sidebarCollapsed)); } catch { /* optional */ }
  }, [sidebarCollapsed]);

  useEffect(() => {
    let cancelled = false;
    let instanceId: string | null = null;
    const seenInstances = new Set<string>();
    let latestRevision = -1;
    let streamConnected = false;
    let stream: EventSource | null = null;
    const applySnapshot = (snapshot: RunsSnapshot) => {
      if (cancelled || !Array.isArray(snapshot.runs) || typeof snapshot.instanceId !== "string") return;
      if (instanceId !== null && snapshot.instanceId !== instanceId) {
        // A previously seen instance is a late response from an old server process: ignore it.
        if (seenInstances.has(snapshot.instanceId)) return;
        seenInstances.add(snapshot.instanceId);
        instanceId = snapshot.instanceId;
        latestRevision = snapshot.revision;
        const liveRunIds = new Set(snapshot.runs.map((run) => run.id));
        setProjects((current) => {
          let changed = false;
          const next = current.map((project) => {
            if (!project.workflowRunId || liveRunIds.has(project.workflowRunId)) return project;
            changed = true;
            revisions.current[project.id] = (revisions.current[project.id] ?? 0) + 1;
            return { ...project, workflowRunId: null };
          });
          return changed ? next : current;
        });
      } else {
        if (instanceId === null) {
          instanceId = snapshot.instanceId;
          seenInstances.add(snapshot.instanceId);
        }
        if (snapshot.revision < latestRevision) return;
        latestRevision = snapshot.revision;
      }
      setRuns(snapshot.runs);
    };
    const refresh = () => {
      api.runs().then(applySnapshot).catch(() => { /* The reconnect loop and fallback poll will retry. */ });
    };
    const wake = () => { if (!document.hidden) refresh(); };
    refresh();
    if (typeof EventSource !== "undefined") {
      stream = new EventSource("/api/runs/events");
      stream.onopen = () => { streamConnected = true; };
      stream.onerror = () => { streamConnected = false; };
      stream.addEventListener("runs", (message) => {
        try { applySnapshot(JSON.parse((message as MessageEvent<string>).data) as RunsSnapshot); } catch { /* Reconnect replays a full snapshot. */ }
      });
    }
    const fallback = window.setInterval(() => { if (!streamConnected) refresh(); }, 10_000);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      cancelled = true;
      window.clearInterval(fallback);
      stream?.close();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
    };
  }, []);

  const watchedSourceKey = projects
    .filter(isWatchedSource)
    .map((project) => `${project.id}:${project.source.kind}:${project.source.detail ?? ""}`)
    .join("|");

  useEffect(() => {
    if (!hydrated) return;
    const refreshFolders = async () => {
      if (document.hidden) return;
      const targets = projectsRef.current.filter((project) => project.source.kind === "folder" && project.source.detail);
      await Promise.all(targets.map((project) => syncSourceProject(project)));
    };
    const refreshGithub = async () => {
      if (document.hidden) return;
      const now = Date.now();
      const targets = projectsRef.current.filter((project) => project.source.kind === "github" && project.source.detail);
      await Promise.all(targets.map(async (project) => {
        if ((githubRetryAfter.current[project.id] ?? 0) > now) return;
        const result = await syncSourceProject(project);
        if (result === "offline") {
          const failures = (githubFailureCount.current[project.id] ?? 0) + 1;
          githubFailureCount.current[project.id] = failures;
          githubRetryAfter.current[project.id] = Date.now() + Math.min(5 * 60_000, 60_000 * 2 ** (failures - 1));
        } else if (result === "updated" || result === "unchanged") {
          delete githubFailureCount.current[project.id];
          delete githubRetryAfter.current[project.id];
        }
      }));
    };
    let lastWakeAt = 0;
    const wake = () => {
      if (document.hidden || Date.now() - lastWakeAt < 750) return;
      lastWakeAt = Date.now();
      void refreshFolders();
      void refreshGithub();
    };
    const online = () => {
      githubFailureCount.current = {};
      githubRetryAfter.current = {};
      lastWakeAt = 0;
      wake();
    };
    void refreshFolders();
    void refreshGithub();
    const folderTimer = window.setInterval(() => { void refreshFolders(); }, 2500);
    const githubTimer = window.setInterval(() => { void refreshGithub(); }, 60_000);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", online);
    window.addEventListener("pageshow", wake);
    return () => {
      window.clearInterval(folderTimer);
      window.clearInterval(githubTimer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", online);
      window.removeEventListener("pageshow", wake);
    };
  }, [hydrated, watchedSourceKey]);

  function updateProject(id: string, updater: (project: ProjectState) => ProjectState): number {
    revisions.current[id] = (revisions.current[id] ?? 0) + 1;
    setProjects((current) => current.map((project) => project.id === id ? updater(project) : project));
    return revisions.current[id];
  }

  function updateLiveSync(id: string, kind: ProjectSource["kind"], patch: Partial<LiveSyncState>) {
    setLiveSyncById((previous) => ({
      ...previous,
      [id]: { ...(previous[id] ?? initialLiveSync(kind)), ...patch },
    }));
  }

  async function syncSourceProject(snapshot: ProjectState): Promise<"updated" | "unchanged" | "offline" | "skipped"> {
    const { kind, detail } = snapshot.source;
    if (!detail || (kind !== "folder" && kind !== "github")) return "skipped";
    if (sourceSyncInFlight.current.has(snapshot.id)) return "skipped";
    sourceSyncInFlight.current.add(snapshot.id);
    const checkedAt = new Date().toISOString();
    try {
      const current = projectsRef.current.find((project) => project.id === snapshot.id);
      if (!current || current.source.kind !== kind || current.source.detail !== detail) return "skipped";
      const status = kind === "folder"
        ? await api.folderStatus(detail)
        : await api.githubStatus(detail);
      const latest = projectsRef.current.find((project) => project.id === snapshot.id);
      if (!latest || latest.source.kind !== kind || latest.source.detail !== detail) return "skipped";
      if (latest.sourceFingerprint && latest.sourceFingerprint === status.fingerprint) {
        updateLiveSync(latest.id, kind, { status: "live", lastCheckedAt: checkedAt, error: null });
        return "unchanged";
      }

      updateLiveSync(latest.id, kind, { status: "syncing", lastCheckedAt: checkedAt, error: null });
      const revision = revisions.current[latest.id] ?? 0;
      let imported: ProjectBundleResponse;
      if (kind === "folder") {
        imported = await api.importFolder(detail, flagsFor(latest));
      } else {
        const github = await api.importGithub(detail, flagsFor(latest));
        if (github.kind !== "project") throw new Error("The GitHub source did not resolve to a repository project.");
        imported = github;
      }
      if ((revisions.current[latest.id] ?? 0) !== revision) return "skipped";

      const nextFiles = structuredClone(imported.files);
      const nextReport = structuredClone(imported.report);
      const syncedAt = new Date().toISOString();
      const displayName = latest.source.displayName?.trim() || imported.name;
      updateProject(latest.id, (project) => ({
        ...project,
        name: displayName,
        description: imported.description,
        files: nextFiles,
        originalFiles: structuredClone(nextFiles),
        report: nextReport,
        originalReport: structuredClone(nextReport),
        applied: [],
        verification: null,
        diff: "",
        sourceFingerprint: imported.fingerprint ?? status.fingerprint,
        deploymentPreflightEnabled: nextReport.deploymentPreflight.status !== "not_run",
        documentationDriftEnabled: nextReport.documentationDrift.status !== "not_run",
        brief: null,
        briefError: null,
        briefLoading: false,
        workflowRunId: null,
      }));
      updateLiveSync(latest.id, kind, {
        status: "live",
        lastCheckedAt: syncedAt,
        lastSyncedAt: syncedAt,
        error: null,
      });
      setToast(kind === "folder"
        ? `Live edits detected in ${displayName} — architecture and statuses refreshed automatically.`
        : `New GitHub revision detected in ${displayName} — architecture and statuses refreshed automatically.`);
      return "updated";
    } catch (error) {
      updateLiveSync(snapshot.id, kind, {
        status: "offline",
        lastCheckedAt: checkedAt,
        error: error instanceof Error ? error.message : "The live source could not be checked.",
      });
      return "offline";
    } finally {
      sourceSyncInFlight.current.delete(snapshot.id);
    }
  }

  function addProject(bundle: ProjectBundleResponse, source: ProjectSource, options: { demonstrate?: boolean; select?: boolean } = {}) {
    const project = createProject(bundle, source);
    if (options.demonstrate) project.showBrainstorm = true;
    revisions.current[project.id] = 1;
    setProjects((current) => [...current, project]);
    setLiveSyncById((previous) => ({ ...previous, [project.id]: initialLiveSync(source.kind) }));
    if (options.select !== false) {
      lastSelectedId.current = project.id;
      setSelectedId(project.id);
      setActiveView("overview");
      setAddOpen(false);
      setSidebarOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    return project;
  }

  function openConnectedProject(project: ProjectState, message: string) {
    lastSelectedId.current = project.id;
    setSelectedId(project.id);
    setActiveView("overview");
    setAddOpen(false);
    setSidebarOpen(false);
    setToast(message);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function addDemoProject(options: { select?: boolean } = {}) {
    const shouldSelect = options.select !== false;
    const existing = projects.find((project) => project.source.kind === "demo");
    if (existing) {
      if (shouldSelect) openConnectedProject(existing, "Demo project is already connected — opened the existing project.");
      return;
    }
    setBusyAction("demo");
    try {
      const demo = await api.demo({ runDeploymentPreflight: true, runDocumentationDrift: true });
      addProject(demo, { kind: "demo", label: "Demo project", detail: "Built-in demonstration · connected" }, { demonstrate: true, select: shouldSelect });
      if (shouldSelect) setToast("Demo project connected with preflight, drift, and brainstorm examples ready.");
    } catch (error) {
      if (shouldSelect) setToast((error as Error).message);
      throw error;
    } finally { setBusyAction(null); }
  }

  function loadDemo() {
    void addDemoProject().catch(() => undefined);
  }

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let cancelled = false;
    async function hydrate() {
      let stored: StoredProjectSource[] = [];
      try {
        const raw = window.localStorage.getItem(STORED_PROJECTS_KEY);
        const parsed = raw ? JSON.parse(raw) as unknown : [];
        if (Array.isArray(parsed)) stored = parsed.filter((item): item is StoredProjectSource => Boolean(item) && typeof item === "object" && typeof (item as StoredProjectSource).kind === "string");
        if (!window.localStorage.getItem("launchcheck:notes-reset-v1")) {
          stored = stored.filter((item) => !(item.kind === "folder" && typeof item.detail === "string" && /\/demo-apps\/notes\/?$/.test(item.detail)));
          window.localStorage.setItem("launchcheck:notes-reset-v1", "1");
          window.localStorage.setItem(STORED_PROJECTS_KEY, JSON.stringify(stored));
        }
      } catch { /* storage is optional */ }
      if (stored.length > 0) {
        for (const source of stored) {
          if (cancelled) return;
          try {
            if (source.kind === "demo") {
              const demo = await api.demo({ runDeploymentPreflight: true, runDocumentationDrift: true });
              addProject(demo, { kind: "demo", label: "Demo project", detail: "Built-in demonstration · connected" }, { demonstrate: true, select: false });
            } else if (source.kind === "folder" && source.detail) {
              const imported = await api.importFolder(source.detail);
              const displayName = source.displayName?.trim() || defaultProjectAlias(imported.name);
              addProject(imported, { kind: "folder", label: "Connected folder", detail: source.detail, ...(displayName ? { displayName } : {}) }, { select: false });
            } else if (source.kind === "github" && source.detail) {
              const imported = await api.importGithub(source.detail);
              if (imported.kind === "project") {
                addProject(imported, { kind: "github", label: "Connected GitHub", detail: source.detail }, { select: false });
              }
            }
          } catch { /* the saved source may no longer be reachable */ }
        }
        if (!cancelled) setHydrated(true);
        return;
      }
      await addDemoProject({ select: false }).catch(() => undefined);
      if (!cancelled) setHydrated(true);
    }
    void hydrate();
    return () => { cancelled = true; };
    // Rehydrate the saved project list once on first load; the demo is the default when nothing is saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const persistable: StoredProjectSource[] = projects
        .filter((project) => project.source.kind !== "upload")
        .map((project) => ({
          kind: project.source.kind,
          detail: project.source.detail,
          ...(project.source.displayName ? { displayName: project.source.displayName } : {}),
        }));
      window.localStorage.setItem(STORED_PROJECTS_KEY, JSON.stringify(persistable));
    } catch { /* storage is optional */ }
  }, [projects, hydrated]);

  async function addFolderProject(path: string) {
    const raw = path.trim();
    const cleaned = raw.replace(/\/+$/, "") || raw;
    const existing = projects.find((project) => project.source.kind === "folder" && project.source.detail === cleaned);
    if (existing) {
      openConnectedProject(existing, `${existing.name} is already connected from that folder — opened the existing project.`);
      return;
    }
    setBusyAction("folder");
    try {
      const imported = await api.importFolder(cleaned, { runDeploymentPreflight: true, runDocumentationDrift: true });
      const displayName = defaultProjectAlias(imported.name);
      addProject(imported, { kind: "folder", label: "Connected folder", detail: cleaned, ...(displayName ? { displayName } : {}) }, { demonstrate: true });
      setToast(`Connected ${displayName ?? imported.name} with preflight, drift, and pending workflow items ready.`);
    } finally { setBusyAction(null); }
  }

  async function addGithubProject(url: string) {
    const key = normalizeGithubProjectKey(url);
    if (key) {
      const existing = projects.find((project) => project.source.kind === "github" && normalizeGithubProjectKey(project.source.detail ?? "") === key);
      if (existing) {
        openConnectedProject(existing, `${existing.name} is already connected from GitHub — opened the existing project.`);
        return;
      }
    }
    setBusyAction("github");
    try {
      const imported = await api.importGithub(url);
      if (imported.kind === "profile") {
        throw Object.assign(new Error(`Choose a repository from ${imported.owner}'s profile.`), { code: "GITHUB_CHOOSE_REPO", repos: imported.repos, owner: imported.owner });
      }
      addProject(imported, { kind: "github", label: "Connected GitHub", detail: url });
      setToast(`Connected ${imported.name} as a new project from GitHub.`);
    } finally { setBusyAction(null); }
  }

  async function handleFileList(list: FileList | File[]) {
    const candidates = Array.from(list);
    if (!candidates.length) return;
    setBusyAction("upload");
    try {
      const usable = candidates.filter((file) => {
        const path = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, "/");
        const base = path.split("/").pop() || "";
        return !SKIP_PATH.test(path) && (TEXT_FILE.test(base) || SPECIAL_FILE.test(base) || ENV_FILE.test(base)) && !LOCK_FILE.test(base) && file.size <= MAX_FILE_BYTES;
      }).slice(0, MAX_FILES);
      if (!usable.length) throw new Error("No supported source or configuration files were found. Choose a project folder with source or configuration files.");
      const rawPaths = usable.map((file) => ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, "/"));
      const firstSegment = rawPaths[0].includes("/") ? rawPaths[0].split("/")[0] + "/" : "";
      const stripRoot = firstSegment && rawPaths.every((item) => item.startsWith(firstSegment));
      const uploaded: Record<string,string> = {};
      for (let index = 0; index < usable.length; index += 1) {
        const path = stripRoot ? rawPaths[index].slice(firstSegment.length) : rawPaths[index];
        uploaded[path] = await usable[index].text();
      }
      const alreadyConnected = projects.find((project) => project.source.kind === "upload" && sameFileMaps(project.originalFiles, uploaded));
      if (alreadyConnected) {
        openConnectedProject(alreadyConnected, `${alreadyConnected.name} is already connected from these files — opened the existing project.`);
        return;
      }
      const result = await api.scan(uploaded);
      let detectedName = stripRoot ? firstSegment.slice(0, -1) : "Uploaded project";
      try { const pkg = JSON.parse(uploaded["package.json"] || "{}"); if (typeof pkg.name === "string" && pkg.name.trim()) detectedName = pkg.name.replace(/^@[^/]+\//, ""); } catch { /* use folder name */ }
      const description = `Uploaded bundle · ${usable.length} source and configuration files scanned in memory.`;
      addProject({ name: detectedName, description, files: uploaded, report: result.report }, {
        kind: "upload", label: stripRoot ? "Connected folder upload" : "Connected file upload", detail: `${usable.length} files`,
      });
      setToast(`Connected ${detectedName} as a new project with ${usable.length} files.`);
    } catch (error) {
      setToast((error as Error).message);
    } finally { setBusyAction(null); }
  }

  async function handleTogglePreflight(enabled: boolean) {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = updateProject(id, (project) => ({ ...project, deploymentPreflightEnabled: enabled }));
    setBusyAction("preflight");
    try {
      const result = await api.scan(selectedProject.files, { runDeploymentPreflight: enabled, runDocumentationDrift: selectedProject.documentationDriftEnabled });
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({ ...project, report: result.report }));
      setToast(enabled
        ? `Deployment preflight ${result.report.deploymentPreflight.status === "passed" ? "passed its static checks." : "found issues in the static bundle."}`
        : "Deployment preflight is now marked not run.");
    } catch (error) {
      if ((revisions.current[id] ?? 0) === revision) {
        updateProject(id, (project) => ({ ...project, deploymentPreflightEnabled: !enabled }));
        setToast((error as Error).message);
      }
    } finally { setBusyAction(null); }
  }

  async function handleToggleDocDrift(enabled: boolean) {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = updateProject(id, (project) => ({ ...project, documentationDriftEnabled: enabled }));
    setBusyAction("drift");
    try {
      const result = await api.scan(selectedProject.files, { runDeploymentPreflight: selectedProject.deploymentPreflightEnabled, runDocumentationDrift: enabled });
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({ ...project, report: result.report }));
      setToast(enabled
        ? `Documentation drift check found ${result.report.documentationDrift.driftCount} item${result.report.documentationDrift.driftCount === 1 ? "" : "s"}.`
        : "Documentation drift is now marked not run.");
    } catch (error) {
      if ((revisions.current[id] ?? 0) === revision) {
        updateProject(id, (project) => ({ ...project, documentationDriftEnabled: !enabled }));
        setToast((error as Error).message);
      }
    } finally { setBusyAction(null); }
  }

  function handleToggleBrainstorm(show: boolean) {
    if (!selectedProject) return;
    updateProject(selectedProject.id, (project) => ({ ...project, showBrainstorm: show }));
  }

  async function handleApplyFixes(scope?: FixSelection) {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = revisions.current[id] ?? 0;
    const flags = flagsFor(selectedProject);
    setBusyAction("fix");
    try {
      const result = await api.fix(selectedProject.files, flags, scope);
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({
        ...project,
        files: result.files,
        report: result.report,
        applied: result.applied,
        verification: result.verification,
        diff: result.diff,
        documentationDriftEnabled: result.report.documentationDrift.status !== "not_run",
      }));
      setToast(result.applied.length
        ? `${result.applied.length} change${result.applied.length === 1 ? "" : "s"} applied. Runtime and browser verification have not run.`
        : "No deterministic fixes were available for the selected items. Review the remaining findings.");
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  async function handleApplyAiFixes(scope?: FixSelection) {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = revisions.current[id] ?? 0;
    const flags = flagsFor(selectedProject);
    setBusyAction("ai-fix");
    try {
      const result = await api.aiFixAll(selectedProject.files, {
        ...flags,
        projectId: selectedProject.id,
        projectName: selectedProject.name,
        ...(scope?.findingIds?.length ? { findingIds: scope.findingIds } : {}),
        ...(scope?.driftIds?.length ? { driftIds: scope.driftIds } : {}),
      });
      if ((revisions.current[id] ?? 0) !== revision) return;
      const applied = result.run.execution?.applied ?? [];
      const verification = result.verification ?? result.run.execution?.verification ?? null;
      const fixedIds = new Set(scope?.findingIds ?? []);
      updateProject(id, (project) => {
        // When fixing one selected bug at a time, preserve remaining unselected AI_SCAN findings.
        const remainingAi = fixedIds.size > 0
          ? project.report.findings.filter((f) => f.ruleId === "AI_SCAN" && !fixedIds.has(f.id))
          : [];
        const existingKeys = new Set(result.report.findings.map((f) => f.id));
        const mergedFindings = [...result.report.findings, ...remainingAi.filter((f) => !existingKeys.has(f.id))];
        const blockers = mergedFindings.filter((f) => f.severity === "blocker").length;
        const warnings = mergedFindings.filter((f) => f.severity === "warning").length;
        const passed = result.report.counts.passed;
        const total = passed + blockers + warnings;
        const score = total === 0 ? 0 : Math.round((100 * (passed + warnings * 0.25)) / Math.max(passed + warnings + blockers * 2, 1));
        const mergedReport: ScanReport = remainingAi.length > 0
          ? {
              ...result.report,
              ready: blockers === 0,
              verdict: blockers > 0 ? "blocked" : warnings > 0 ? "almost" : "ready",
              score,
              counts: { blockers, warnings, passed },
              findings: mergedFindings,
            }
          : result.report;
        return {
          ...project,
          files: result.files,
          report: mergedReport,
          applied,
          verification,
          diff: result.diff,
          workflowRunId: result.run.id,
          documentationDriftEnabled: mergedReport.documentationDrift.status !== "not_run",
        };
      });
      const durationSec = result.run.agent?.durationMs ? `${(result.run.agent.durationMs / 1000).toFixed(1)}s` : "done";
      setToast(applied.length
        ? `OpenCode agent edited ${applied.length} file${applied.length === 1 ? "" : "s"} in ${durationSec}. Review the patch and verification receipt.`
        : result.run.agent?.summary || "OpenCode finished without file edits.");
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  async function handleRunScan(options: { brainstorm?: boolean } = {}) {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = updateProject(id, (project) => ({ ...project }));
    setBusyAction("scan");
    try {
      const flags: ScanFlags = {
        ...flagsFor(selectedProject),
        ...(options.brainstorm ? { runDocumentationDrift: true } : {}),
      };
      const result = await api.scan(selectedProject.files, flags);
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({
        ...project,
        report: result.report,
        ...(options.brainstorm ? { documentationDriftEnabled: true } : {}),
      }));
      const count = result.report.findings.length;
      if (options.brainstorm) {
        const ideas = result.report.brainstormItems.length;
        const drift = result.report.documentationDrift.driftCount;
        setToast(`Scan & brainstorm complete — ${count} bug${count === 1 ? "" : "s"}, ${ideas} brainstorm idea${ideas === 1 ? "" : "s"}, ${drift} drift item${drift === 1 ? "" : "s"}.`);
      } else {
        setToast(`Scan complete — ${count} open finding${count === 1 ? "" : "s"} across ${result.report.files.length} files.`);
      }
    } catch (error) {
      if ((revisions.current[id] ?? 0) === revision) setToast((error as Error).message);
    } finally { setBusyAction(null); }
  }

  function handleResetProject() {
    if (!selectedProject) return;
    const id = selectedProject.id;
    updateProject(id, (project) => ({
      ...project,
      files: project.originalFiles,
      report: project.originalReport,
      applied: [],
      verification: null,
      diff: "",
      deploymentPreflightEnabled: project.originalReport.deploymentPreflight.status !== "not_run",
      documentationDriftEnabled: project.originalReport.documentationDrift.status !== "not_run",
      brief: null,
      briefError: null,
      briefLoading: false,
      workflowRunId: null,
    }));
    setToast("Restored the original bundle and report.");
  }

  async function handleGenerateBrief() {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = updateProject(id, (project) => ({ ...project, briefLoading: true, briefError: null }));
    try {
      const result = await api.advisor(selectedProject.files, advisorModel);
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({ ...project, brief: result.brief, briefLoading: false }));
    } catch (error) {
      if ((revisions.current[id] ?? 0) === revision) {
        updateProject(id, (project) => ({ ...project, briefError: (error as Error).message, briefLoading: false }));
      }
    }
  }

  async function handleDownloadZip() {
    if (!selectedProject) return;
    setBusyAction("zip");
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const folder = zip.folder(slugify(selectedProject.name) + "-patched");
      for (const [name, content] of Object.entries(selectedProject.files)) folder?.file(name, content);
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBlob(blob, slugify(selectedProject.name) + "-patched.zip");
      setToast("Project bundle downloaded. Runtime verification is still required.");
    } catch (error) { setToast((error as Error).message); }
    finally { setBusyAction(null); }
  }

  function handleDownloadPatch() {
    if (!selectedProject?.diff) return;
    downloadBlob(new Blob([selectedProject.diff], { type: "text/x-patch;charset=utf-8" }), slugify(selectedProject.name) + "-launchcheck.patch");
    setToast("Unified patch downloaded.");
  }

  function handleDownloadVerification() {
    if (!selectedProject?.verification) return;
    downloadBlob(new Blob([JSON.stringify(selectedProject.verification, null, 2) + "\n"], { type: "application/json" }), slugify(selectedProject.name) + "-verification.json");
  }

  function handleSelectProject(id: string) {
    lastSelectedId.current = id;
    setSelectedId(id);
    setActiveView("overview");
    setWorkflowFocus(null);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleRenameProject(name: string) {
    if (!selectedProject) return;
    const cleaned = name.trim().slice(0, 80);
    if (!cleaned) return;
    const id = selectedProject.id;
    updateProject(id, (project) => ({ ...project, name: cleaned, source: { ...project.source, displayName: cleaned } }));
    setToast(`Renamed project to ${cleaned}.`);
  }

  function handleWorkflowRunChange(projectId: string, runId: string | null) {
    updateProject(projectId, (project) => ({ ...project, workflowRunId: runId }));
  }

  function openWorkflowStage(stage: WorkflowFocus) {
    setWorkflowFocus(stage);
    setActiveView("workflow");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleWorkflowApplied(projectId: string, result: { files: Record<string, string>; report: ScanReport; applied: AppliedFix[]; diff: string; verification: FixVerification }) {
    updateProject(projectId, (project) => ({
      ...project,
      files: result.files,
      report: result.report,
      applied: result.applied,
      verification: result.verification,
      diff: result.diff,
      documentationDriftEnabled: result.report.documentationDrift.status !== "not_run",
    }));
  }

  function handleWorkflowReportUpdate(projectId: string, report: ScanReport) {
    updateProject(projectId, (project) => ({ ...project, report, documentationDriftEnabled: report.documentationDrift.status !== "not_run" }));
  }

  async function handleRunProjectDrift() {
    if (!selectedProject) return;
    const id = selectedProject.id;
    const revision = updateProject(id, (project) => ({ ...project }));
    setBusyAction("drift");
    try {
      const result = await api.scan(selectedProject.files, { ...flagsFor(selectedProject), runDocumentationDrift: true });
      if ((revisions.current[id] ?? 0) !== revision) return;
      updateProject(id, (project) => ({ ...project, report: result.report, documentationDriftEnabled: true }));
      setToast(result.report.documentationDrift.driftCount > 0 ? `${result.report.documentationDrift.driftCount} drift item${result.report.documentationDrift.driftCount === 1 ? "" : "s"} found.` : "No documentation drift found.");
    } catch (error) {
      if ((revisions.current[id] ?? 0) === revision) setToast((error as Error).message);
    } finally { setBusyAction(null); }
  }

  function handleHome() {
    if (selectedId) lastSelectedId.current = selectedId;
    setSelectedId(null);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleRemoveProject() {
    if (!selectedProject || selectedProject.source.kind === "demo") return;
    const removedName = selectedProject.name;
    const removedId = selectedProject.id;
    const nextProjects = projects.filter((project) => project.id !== removedId);
    setProjects(nextProjects);
    const fallback = nextProjects.find((project) => project.source.kind === "demo") ?? nextProjects[0] ?? null;
    setSelectedId(fallback?.id ?? null);
    lastSelectedId.current = fallback?.id ?? null;
    setActiveView("overview");
    setToast(`Removed ${removedName} from the sidebar.`);
  }

  function handleTryApp() {
    const target = projects.find((project) => project.id === lastSelectedId.current)
      ?? projects.find((project) => project.source.kind === "demo")
      ?? projects[0];
    if (!target) {
      loadDemo();
      return;
    }
    handleSelectProject(target.id);
  }

  function openUploadFolder() {
    setAddOpen(false);
    setSidebarOpen(false);
    folderInput.current?.click();
  }

  function openUploadFiles() {
    setAddOpen(false);
    setSidebarOpen(false);
    fileInput.current?.click();
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (event.dataTransfer.files?.length) void handleFileList(event.dataTransfer.files);
  }

  const archivedByProject: Record<string, number> = {};
  const pendingMergeByProject: Record<string, number> = {};
  for (const project of projects) {
    for (const run of runs) {
      const belongsToProject = run.projectId ? run.projectId === project.id : run.projectName === project.name;
      if (!belongsToProject) continue;
      if (run.archived) archivedByProject[project.id] = (archivedByProject[project.id] ?? 0) + 1;
      else if (run.status === "executed") pendingMergeByProject[project.id] = (pendingMergeByProject[project.id] ?? 0) + 1;
    }
  }
  const liveStatusById: Record<string, LiveStatus> = {};
  for (const project of projects) {
    liveStatusById[project.id] = liveSyncById[project.id]?.status
      ?? (project.source.kind === "folder" || project.source.kind === "github" ? "live" : "static");
  }
  const selectedLiveSync: LiveSyncState | null = selectedProject
    ? liveSyncById[selectedProject.id] ?? {
      status: liveStatusById[selectedProject.id] ?? "static",
      lastCheckedAt: null,
      lastSyncedAt: null,
      error: null,
    }
    : null;
  const selectedLiveStatus: LiveStatus = selectedLiveSync?.status ?? "static";

  return (
    <div className={`app-shell project-app ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`} onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDragActive(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { event.preventDefault(); dragDepth.current -= 1; if (dragDepth.current <= 0) setDragActive(false); }} onDrop={onDrop}>
      <ProjectSidebar
        projects={projects}
        selectedId={selectedId}
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        liveStatusById={liveStatusById}
        onSelect={handleSelectProject}
        onAdd={() => setAddOpen(true)}
        onHome={handleHome}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
        onClose={() => setSidebarOpen(false)}
      />
      {sidebarOpen && <button className="sidebar-scrim" aria-label="Close project sidebar" onClick={() => setSidebarOpen(false)} />}

      <div className="project-shell">
        <header className="project-topbar">
          <button className="mobile-sidebar-button" onClick={() => setSidebarOpen(true)} aria-label="Open project sidebar"><Menu size={19} /></button>
          {selectedProject ? (
            <>
              <div className="topbar-project">
                <span className="topbar-project-avatar">{selectedProject.name.slice(0, 1).toUpperCase()}</span>
                <div><strong>{selectedProject.name}</strong><small title={selectedLiveSync?.error ?? undefined}><span className={`topbar-live-dot is-${selectedLiveStatus}`} />{selectedLiveStatus === "live" ? "Live · watching edits" : selectedLiveStatus === "syncing" ? "Refreshing live scan" : selectedLiveStatus === "offline" ? "Live watch offline" : "Connected"} · {selectedProject.report.stack.frontend} · {selectedProject.report.score}/100</small></div>
              </div>
              <nav className="view-tabs" role="tablist" aria-label="Project views">
                {VIEW_ITEMS.map(({ id, label, icon: Icon }) => (
                  <button key={id} role="tab" aria-selected={activeView === id} className={activeView === id ? "is-active" : ""} onClick={() => { setActiveView(id); if (id === "workflow") setWorkflowFocus(null); }}><Icon size={15} />{label}</button>
                ))}
              </nav>
            </>
          ) : <div className="topbar-project-empty"><span>Spec Screen workspace · choose a project or try the demo</span></div>}
          <div className="topbar-right">
            <span className="model-policy"><ShieldCheck size={15} /><span>Kimi + DeepSeek</span><i />Standard only</span>
            <a className="topbar-link" href="https://github.com/rendotzen/launchcheck" target="_blank" rel="noreferrer"><Code2 size={17} /><span>Source</span></a>
          </div>
        </header>

        <main className="project-main">
          {selectedProject ? (
            <div className="project-views" key={selectedProject.id}>
              <div hidden={activeView !== "overview"}>
                <OverviewView
                  project={selectedProject}
                  busyAction={busyAction}
                  liveStatus={selectedLiveStatus}
                  liveCheckedAt={selectedLiveSync?.lastCheckedAt ?? null}
                  archivedCount={archivedByProject[selectedProject.id] ?? 0}
                  pendingMergeCount={pendingMergeByProject[selectedProject.id] ?? 0}
                  onTogglePreflight={(enabled) => { void handleTogglePreflight(enabled); }}
                  onToggleDocDrift={(enabled) => { void handleToggleDocDrift(enabled); }}
                  onToggleBrainstorm={handleToggleBrainstorm}
                  onRunScan={() => { void handleRunScan(); }}
                  onOpenView={setActiveView}
                  onOpenWorkflowStage={openWorkflowStage}
                />
              </div>
              <div hidden={activeView !== "workflow"}>
                <WorkflowView
                  project={selectedProject}
                  runs={runs}
                  workflowRunId={selectedProject.workflowRunId}
                  focusStage={workflowFocus}
                  onWorkflowRunChange={(runId) => handleWorkflowRunChange(selectedProject.id, runId)}
                  onApplied={(result) => handleWorkflowApplied(selectedProject.id, result)}
                  onReportUpdate={(report) => handleWorkflowReportUpdate(selectedProject.id, report)}
                  onRunProjectDrift={() => { void handleRunProjectDrift(); }}
                  onOpenView={setActiveView}
                  onToast={setToast}
                />
              </div>
              <div hidden={activeView !== "scan"}>
                <FindFixView
                  projectId={selectedProject.id}
                  projectName={selectedProject.name}
                  projectDescription={selectedProject.description}
                  files={selectedProject.files}
                  report={selectedProject.report}
                  runs={runs}
                  applied={selectedProject.applied}
                  verification={selectedProject.verification}
                  diff={selectedProject.diff}
                  busyAction={busyAction}
                  onApplyFixes={(scope) => { void handleApplyFixes(scope); }}
                  onApplyAiFixes={(scope) => { void handleApplyAiFixes(scope); }}
                  onRunScan={() => { void handleRunScan({ brainstorm: true }); }}
                  onOpenWorkflow={(stage) => { if (stage) openWorkflowStage(stage); else { setWorkflowFocus(null); setActiveView("workflow"); } }}
                  onResetProject={handleResetProject}
                  onDownloadZip={() => { void handleDownloadZip(); }}
                  onDownloadPatch={handleDownloadPatch}
                  onDownloadVerification={handleDownloadVerification}
                  onFolder={openUploadFolder}
                  onFiles={openUploadFiles}
                  models={models}
                  selectedModel={advisorModel}
                  onSelectModel={setAdvisorModel}
                  onGenerateBrief={() => { void handleGenerateBrief(); }}
                  briefLoading={selectedProject.briefLoading}
                  brief={selectedProject.brief}
                  briefError={selectedProject.briefError}
                  aiConfigured={aiConfigured}
                />
              </div>
              <div hidden={activeView !== "settings"}>
                <SettingsView
                  project={selectedProject}
                  onFolder={openUploadFolder}
                  onFiles={openUploadFiles}
                  onRenameProject={handleRenameProject}
                  onRemoveProject={selectedProject.source.kind !== "demo" ? handleRemoveProject : undefined}
                  onOpenWorkflow={() => setActiveView("workflow")}
                  onWorkflowStarted={(runId) => { handleWorkflowRunChange(selectedProject.id, runId); setActiveView("workflow"); setToast("Brainstorm run started. Answer the interview questions in the Workflow view."); }}
                />
              </div>
              <div hidden={activeView !== "analytics"}>
                <AnalyticsView
                  projects={projects}
                  initialProjectId={selectedProject.id}
                  archivedByProject={archivedByProject}
                  pendingMergeByProject={pendingMergeByProject}
                  liveStatusById={liveStatusById}
                />
              </div>
            </div>
          ) : (
            <Landing onTryApp={handleTryApp} onConnect={() => setAddOpen(true)} loading={busyAction !== null || !hydrated} />
          )}
        </main>

        <footer className="footer project-footer">
          <div><span className="brand-mark brand-mark-small"><CheckCircle2 size={16} /></span><strong>Spec Screen</strong><span>OpenSpec from idea to archive.</span></div>
          <div className="footer-meta"><span>Deterministic checks</span><i /><span>Grounded AI briefs</span><i /><span>Built with Fireworks Nexus</span></div>
        </footer>
      </div>

      <input ref={folderInput} className="visually-hidden" type="file" multiple {...({ webkitdirectory: "", directory: "" } as Record<string,string>)} onChange={(event) => { if (event.target.files) void handleFileList(event.target.files); event.target.value = ""; }} />
      <input ref={fileInput} className="visually-hidden" type="file" multiple onChange={(event) => { if (event.target.files) void handleFileList(event.target.files); event.target.value = ""; }} />

      <AddProjectModal
        open={addOpen}
        localImportAvailable={localImportAvailable}
        connectedProjects={projects}
        onClose={() => setAddOpen(false)}
        onAddDemo={addDemoProject}
        onAddFolder={addFolderProject}
        onAddGithub={addGithubProject}
        onUploadFolder={openUploadFolder}
        onUploadFiles={openUploadFiles}
      />

      {dragActive && <div className="drop-overlay"><div className="drop-card"><Upload size={30} /><strong>Drop the project bundle to add it.</strong><span>Source and config files only · up to 120 files</span></div></div>}
      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">{toast && <><CheckCircle2 size={17} /><span>{toast}</span><button onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={15} /></button></>}</div>
    </div>
  );
}

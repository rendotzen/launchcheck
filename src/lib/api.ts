import type {
  AdvisorBrief,
  FixResponse,
  FixSelection,
  FixVerification,
  GitHubProfileResponse,
  LocalAgentStatus,
  ModelInfo,
  NexusCapabilities,
  NexusCredentialStatus,
  NexusModelDiscovery,
  OpenSpecIntegrationStatus,
  ProjectBundleResponse,
  RunResponse,
  RunsSnapshot,
  RunSummary,
  RunnerStatus,
  RoutingCatalog,
  RoutingConfig,
  ScanFlags,
  ScanReport,
} from "../types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.") as Error & { code?: string; details?: string[]; routes?: unknown };
    error.code = data.code;
    error.details = data.details;
    error.routes = data.routes;
    throw error;
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const query = (flags: ScanFlags) => {
  const params = new URLSearchParams();
  if (flags.runDeploymentPreflight) params.set("runDeploymentPreflight", "true");
  if (flags.runDocumentationDrift) params.set("runDocumentationDrift", "true");
  const value = params.toString();
  return value ? `?${value}` : "";
};

export const api = {
  health: () => request<{ status: string; aiConfigured: boolean; allowedModels: ModelInfo[]; runnerConnected: boolean; localProjectImport: boolean }>("/api/health"),
  demo: (flags: ScanFlags = {}) => request<ProjectBundleResponse>(`/api/demo${query(flags)}`),
  scan: (files: Record<string,string>, flags: ScanFlags = {}) => request<{ report: ScanReport; files: string[] }>("/api/scan", json({ files, ...flags })),
  aiFixAll: (files: Record<string,string>, options: ScanFlags & { projectId?: string; projectName?: string; model?: string; findingIds?: string[]; driftIds?: string[] } = {}) =>
    request<RunResponse & { files: Record<string, string>; report: ScanReport; diff: string; verification: FixVerification | null }>("/api/fix/ai", json({ files, ...options })),
  fix: (files: Record<string,string>, flags: ScanFlags = {}, scope: FixSelection = {}) => request<FixResponse>("/api/fix", json({ files, ...flags, ...scope })),
  advisor: (files: Record<string,string>, model: string) => request<{ brief: AdvisorBrief }>("/api/advisor", json({ files, model })),
  importFolder: (path: string, flags: ScanFlags = {}) => request<ProjectBundleResponse>("/api/projects/folder", json({ path, ...flags })),
  folderStatus: (path: string) => request<{ fingerprint: string; fileCount: number }>("/api/projects/folder/status", json({ path })),
  importGithub: (url: string, flags: ScanFlags = {}) => request<({ kind: "project" } & ProjectBundleResponse) | GitHubProfileResponse>("/api/projects/github", json({ url, ...flags })),
  githubStatus: (url: string) => request<{ fingerprint: string; branch: string; updatedAt: string | null }>("/api/projects/github/status", json({ url })),
  routing: () => request<RoutingCatalog>("/api/routing"),
  runnerStatus: () => request<RunnerStatus>("/api/runner/status"),
  agentStatus: () => request<LocalAgentStatus>("/api/agent/status"),
  openspecStatus: () => request<OpenSpecIntegrationStatus>("/api/openspec/status"),
  nexusStatus: () => request<{ nexus: NexusCapabilities; credentials: NexusCredentialStatus }>("/api/nexus/status"),
  saveNexusKey: (apiKey: string) => request<NexusModelDiscovery & { credentials: NexusCredentialStatus }>("/api/nexus/key", json({ apiKey })),
  clearNexusKey: () => request<{ credentials: NexusCredentialStatus }>("/api/nexus/key", { method: "DELETE" }),
  discoverNexusModels: () => request<NexusModelDiscovery>("/api/nexus/models", json({})),
  resolveRoute: (config: RoutingConfig, stage: string, decision?: unknown, availableModels?: string[]) => request<{ resolution: unknown }>("/api/routing/resolve", json({ config, stage, decision, availableModels })),
  startWorkflow: (body: {
    projectId?: string;
    projectName: string;
    taskSummary: string;
    findings: Array<{ id?: string; ruleId: string; title: string; severity: "blocker" | "warning"; file: string }>;
    routingConfig: RoutingConfig;
    availableModels?: string[];
    files: Record<string, string>;
    runDocumentationDrift?: boolean;
    runDeploymentPreflight?: boolean;
  }) => request<RunResponse>("/api/runs", json(body)),
  answerBrainstorm: (runId: string, questionId: string, answer: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/brainstorm/answers`, json({ questionId, answer })),
  propose: (runId: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/propose`, json({})),
  decideProposal: (runId: string, approve: boolean, fingerprint: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/proposal/decision`, json({ approve, fingerprint })),
  executeWorkflow: (runId: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/execute`, json({})),
  agentExplore: (runId: string, model?: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/agent/explore`, json(model ? { model } : {})),
  agentExecute: (runId: string, model?: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/agent/execute`, json(model ? { model } : {})),
  runDriftCheck: (runId: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/drift`, json({})),
  archiveWorkflow: (runId: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(runId)}/archive`, json({})),
  runs: () => request<RunsSnapshot>("/api/runs"),
  run: (id: string) => request<RunResponse>(`/api/runs/${encodeURIComponent(id)}`),
};

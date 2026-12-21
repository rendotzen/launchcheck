import type { ArchitectureReport, BrainstormItem, DeploymentPreflightResult, DocumentationDriftReport, FixVerification } from "../server/engine/types";
import type {
  DecisionModelApi,
  RoutingConfig,
  RoutingMode,
  RoutingPresetId,
  RoutingStageId,
  StageDefinition,
} from "../server/routing/policy";
import type { RunnerEvent, RunStatus } from "../server/runner/events";
import type {
  ArchiveRecord,
  BrainstormAnswer,
  BrainstormNotes,
  BrainstormQuestion,
  BrainstormState,
  ExecutionResult,
  Proposal,
  ProposalScope,
  ProposalTask,
  RunFinding,
  RunRecord,
  RunSummary,
} from "../server/runner/types";
import type { NexusAvailableModel, NexusCapabilities, NexusCredentialStatus, NexusModelDiscovery } from "../server/nexus";
import type { OpenSpecIntegrationStatus, OpenSpecRunState } from "../server/openspec/types";

export type { ArchitectureReport, BrainstormItem, DeploymentPreflightResult, DocumentationDriftReport, FixVerification } from "../server/engine/types";
export type { DecisionModelApi, RoutingConfig, RoutingMode, RoutingPresetId, RoutingStageId, StageDefinition };
export type WorkflowFocus = RoutingStageId | "merge" | "verify";
export type { RunnerEvent, RunStatus };
export type { ArchiveRecord, BrainstormAnswer, BrainstormNotes, BrainstormQuestion, BrainstormState, ExecutionResult, Proposal, ProposalScope, ProposalTask, RunFinding, RunRecord, RunSummary };
export type { NexusAvailableModel, NexusCapabilities, NexusCredentialStatus, NexusModelDiscovery };
export type { OpenSpecIntegrationStatus, OpenSpecRunState };

export type Severity = "blocker" | "warning";
export type Category = "build" | "runtime" | "network" | "config" | "security";

export interface Finding {
  id: string;
  ruleId: string;
  title: string;
  severity: Severity;
  category: Category;
  file: string;
  line?: number;
  evidence: string;
  explanation: string;
  impact: string;
  fixSummary: string;
  autofix: boolean;
}

export interface PassedCheck { id: string; title: string; category: Category; file?: string; }

export interface ScanReport {
  ready: boolean;
  verdict: "ready" | "almost" | "blocked";
  score: number;
  counts: { blockers: number; warnings: number; passed: number };
  findings: Finding[];
  passed: PassedCheck[];
  files: string[];
  stack: { frontend: string; backend: string; target: string };
  scannedAt: string;
  deploymentPreflight: DeploymentPreflightResult;
  documentationDrift: DocumentationDriftReport;
  architecture: ArchitectureReport;
  brainstormItems: BrainstormItem[];
}

export interface AppliedFix { findingId: string; ruleId: string; title: string; file: string; summary: string; }

export interface ProjectBundleResponse { name: string; description: string; files: Record<string,string>; report: ScanReport; fingerprint?: string; }
export type DemoResponse = ProjectBundleResponse;

export interface ScanFlags {
  runDeploymentPreflight?: boolean;
  runDocumentationDrift?: boolean;
}
export interface FixSelection { findingIds?: string[]; driftIds?: string[]; }
export interface FixResponse { files: Record<string,string>; report: ScanReport; applied: AppliedFix[]; diff: string; verification: FixVerification; }
export interface ModelInfo { id: string; label: string; vendor: string; note: string; }
export interface AdvisorBrief {
  headline: string;
  summary: string;
  priorities: Array<{ title: string; action: string; why: string }>;
  model: { id: string; label: string; vendor: string };
  grounded: boolean;
}

export interface RoutingPreset {
  id: RoutingPresetId;
  label: string;
  config: RoutingConfig;
}

export interface RoutingCatalog {
  stages: StageDefinition[];
  models: ModelInfo[];
  decisionApis: Array<{ id: DecisionModelApi; label: string; description: string }>;
  presets: RoutingPreset[];
  defaultConfig: RoutingConfig;
}

export interface LocalAgentStatus {
  available: boolean;
  name: string;
  binary: string;
  version: string | null;
  reason: string;
}

export interface RunnerStatus {
  connected: boolean;
  queuedRuns: number;
  activeRuns?: number;
  localAgent?: LocalAgentStatus;
  reason: string;
}

export interface RunResponse {
  run: RunRecord;
  events: RunnerEvent[];
}

export interface RunsSnapshot {
  instanceId: string;
  revision: number;
  runs: RunSummary[];
}

export type ProjectSourceKind = "demo" | "folder" | "github" | "upload";
export type LiveStatus = "live" | "syncing" | "offline" | "static";

export interface LiveSyncState {
  status: LiveStatus;
  /** When the source was last checked for changes. */
  lastCheckedAt: string | null;
  /** When a changed source was last re-imported and re-scanned. */
  lastSyncedAt: string | null;
  error: string | null;
}

export interface ProjectSource {
  kind: ProjectSourceKind;
  label: string;
  detail?: string;
  /** Optional sidebar display name so a project can be aliased without changing its source files. */
  displayName?: string;
}

export interface ProjectState {
  id: string;
  name: string;
  description: string;
  source: ProjectSource;
  sourceFingerprint: string | null;
  files: Record<string, string>;
  originalFiles: Record<string, string>;
  report: ScanReport;
  originalReport: ScanReport;
  applied: AppliedFix[];
  verification: FixVerification | null;
  diff: string;
  deploymentPreflightEnabled: boolean;
  documentationDriftEnabled: boolean;
  showBrainstorm: boolean;
  brief: AdvisorBrief | null;
  briefLoading: boolean;
  briefError: string | null;
  workflowRunId: string | null;
  addedAt: string;
}

export type ProjectView = "overview" | "workflow" | "scan" | "settings" | "analytics";

export interface GitHubRepoSummary {
  fullName: string;
  name: string;
  description: string;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
  fork: boolean;
}

export interface GitHubProfileResponse {
  kind: "profile";
  owner: string;
  repos: GitHubRepoSummary[];
}

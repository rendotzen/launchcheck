import type { AppliedFix, DocumentationDriftReport, FileMap, FixVerification, ScanReport } from "../engine/types.js";
import type { RoutedStage, RoutingConfig } from "../routing/policy.js";
import type { OpenSpecRunState, OpenSpecValidationReport } from "../openspec/types.js";
import type { RunStatus } from "./events.js";

export interface RunFinding {
  id?: string;
  ruleId: string;
  title: string;
  severity: "blocker" | "warning";
  file: string;
}

export interface BrainstormQuestion {
  id: string;
  prompt: string;
  hint?: string;
  kind: "choice" | "text";
  options?: string[];
  required: boolean;
  followUpOf?: string;
}

export interface BrainstormAnswer {
  questionId: string;
  prompt: string;
  answer: string;
  answeredAt: string;
}

export interface BrainstormNotes {
  goal: string;
  scope: string;
  drift: string;
  executeMode: string;
  scopeDetail: string;
  notes: string;
  summary: string;
  assumptions: string[];
  completedAt: string;
}

export interface BrainstormState {
  status: "in_progress" | "completed";
  questions: BrainstormQuestion[];
  answers: BrainstormAnswer[];
  notes: BrainstormNotes | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ProposalTask {
  id: string;
  kind: "fix" | "docs" | "manual" | "verify";
  title: string;
  detail: string;
  file?: string;
  ruleId?: string;
}

export interface ProposalScope {
  findingIds: string[];
  ruleIds: string[];
  includeWarnings: boolean;
  includeDrift: boolean;
  autoApply: boolean;
}

export interface Proposal {
  id: string;
  title: string;
  summary: string;
  goals: string[];
  nonGoals: string[];
  scope: ProposalScope;
  acceptance: string[];
  tasks: ProposalTask[];
  files: string[];
  createdAt: string;
  fingerprint: string;
  approval: { status: "pending" | "approved" | "rejected"; decidedAt: string | null };
}

export interface ExecutionIteration {
  iteration: number;
  startedAt: string;
  completedAt: string;
  status: "passed" | "failed";
  applied: AppliedFix[];
  docChanges: Array<{ file: string; title: string; endpoints: string[] }>;
  remainingFindings: RunFinding[];
  remainingAutofix: number;
  remainingManual: number;
  remainingFixableDrift: number;
  driftCount: number | null;
  openspecValid: boolean;
  applyState: string;
  bundleId: string;
  evidencePath: string;
  message: string;
}

export interface ExecutionResult {
  executedAt: string;
  applied: AppliedFix[];
  docChanges: Array<{ file: string; title: string; endpoints: string[] }>;
  diff: string;
  report: ScanReport;
  files: FileMap;
  verification: FixVerification;
  remainingFindings: RunFinding[];
  drift: DocumentationDriftReport | null;
  openspecValidation: OpenSpecValidationReport | null;
  verificationEvidencePath: string | null;
  iterations: ExecutionIteration[];
  maxIterations: number;
  stopReason: string;
}

export interface ArchiveRecord {
  archivedAt: string;
  summary: string;
  bundleId: string;
  verificationStatus: FixVerification["status"];
  openspecArchivedAs: string | null;
  specsUpdated: boolean;
}

export interface LocalAgentExecutionRecord {
  stage: "explore" | "propose" | "apply";
  agent: string;
  model: string | null;
  status: "running" | "completed" | "failed";
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  summary: string;
  output: string;
}

export interface RunRecord {
  id: string;
  /** Stable browser project identity. Optional for runs created before the field existed. */
  projectId: string | null;
  projectName: string;
  taskSummary: string;
  findings: RunFinding[];
  status: RunStatus;
  routes: RoutedStage[];
  routingConfig: RoutingConfig;
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  files: FileMap | null;
  report: ScanReport | null;
  brainstorm: BrainstormState | null;
  proposal: Proposal | null;
  execution: ExecutionResult | null;
  drift: DocumentationDriftReport | null;
  archive: ArchiveRecord | null;
  openspec: OpenSpecRunState | null;
  agent?: LocalAgentExecutionRecord | null;
}

export interface RunSummary {
  id: string;
  projectId: string | null;
  projectName: string;
  taskSummary: string;
  findings: RunFinding[];
  status: RunStatus;
  routes: RoutedStage[];
  createdAt: string;
  updatedAt: string;
  eventCount: number;
  score: number | null;
  archived: boolean;
  driftCount: number | null;
  proposalTitle: string | null;
  openspecChangeId: string | null;
  openspecValidated: boolean;
  openspecArchivedAs: string | null;
  executionSummary: { verificationStatus: FixVerification["status"]; applied: number; docChanges: number; iterations: number; stopReason: string | null } | null;
}

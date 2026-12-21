export type OpenSpecArtifactId = "proposal" | "specs" | "design" | "tasks";

export interface OpenSpecArtifactStatus {
  id: OpenSpecArtifactId;
  outputPath: string;
  status: "done" | "pending" | "skipped";
}

export interface OpenSpecValidationIssue {
  level: string;
  path: string;
  message: string;
}

export interface OpenSpecValidationReport {
  valid: boolean;
  checkedAt: string;
  command: string;
  issues: OpenSpecValidationIssue[];
  summary: string;
}

export interface OpenSpecLifecycleAction {
  id: string;
  mode: "auto" | "suggest";
  title: string;
  description?: string;
  instructions: string;
}

export interface OpenSpecLifecycleState {
  before: OpenSpecLifecycleAction[];
  completed: OpenSpecLifecycleAction[];
  handling: string;
}

export interface OpenSpecApplyInstructions {
  state: string;
  progress: { total: number; complete: number; remaining: number };
  taskTrackingConfigured: boolean;
  lifecycle: OpenSpecLifecycleState | null;
}

export interface OpenSpecEvidenceCheck {
  id: string;
  status: "passed" | "failed" | "not_run";
  detail: string;
}

export interface OpenSpecIterationEvidence {
  iteration: number;
  status: "passed" | "failed";
  applied: number;
  docChanges: number;
  remainingFindings: number;
  remainingAutofix: number;
  remainingFixableDrift: number;
  driftCount: number | null;
  openspecValid: boolean;
  applyState: string;
  bundleId: string;
  checkedAt: string;
  message: string;
}

export interface OpenSpecVerificationEvidence {
  schemaVersion: 1;
  runner: "spec-screen-openspec-runner";
  framework: "Fission-AI/OpenSpec";
  openspecVersion: string;
  changeId: string;
  status: "passed" | "failed";
  checkedAt: string;
  bundleId: string;
  iteration: number;
  maxIterations: number;
  iterations: OpenSpecIterationEvidence[];
  openspecValid: boolean;
  applyState: string;
  lifecycleHooks: string[];
  checks: OpenSpecEvidenceCheck[];
}

export interface OpenSpecArchiveRecord {
  archivedAs: string;
  relativePath: string;
  specsUpdated: boolean;
  totals?: { added: number; modified: number; removed: number; renamed: number };
  archivedAt: string;
}

export interface OpenSpecRunState {
  framework: "Fission-AI/OpenSpec";
  version: string;
  changeId: string;
  changeRelativePath: string;
  schema: "spec-driven";
  stageAliases: { explore: "Brainstorm"; apply: "Execute" };
  artifacts: OpenSpecArtifactStatus[];
  validation: OpenSpecValidationReport | null;
  lifecycle: OpenSpecLifecycleState | null;
  applyState: string | null;
  evidencePath: string | null;
  evidence: {
    status: "passed" | "failed" | "missing";
    bundleId: string | null;
    checkedAt: string | null;
    iterations?: number;
    stopReason?: string | null;
  } | null;
  archive: OpenSpecArchiveRecord | null;
}

export interface OpenSpecIntegrationStatus {
  framework: "Fission-AI/OpenSpec";
  version: string;
  cliAvailable: boolean;
  projectInitialized: boolean;
  stageAliases: { explore: "Brainstorm"; apply: "Execute" };
  lifecycle: {
    valid: boolean;
    hooks: Array<{ hook: string; actions: Array<{ id: string; mode: string; title: string }> }>;
    error: string | null;
  };
  validation: {
    valid: boolean;
    summary: string;
    checkedAt: string;
  } | null;
}

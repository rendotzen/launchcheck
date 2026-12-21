export type FileMap = Record<string, string>;

export type Severity = "blocker" | "warning";

export type Category = "build" | "runtime" | "network" | "config" | "security";

export interface FixEdit {
  find: string;
  replace: string;
}

export interface AutoFix {
  file: string;
  edits: FixEdit[];
}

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
  /** Kept on the server; stripped from public responses. */
  repair?: AutoFix;
}

export interface PassedCheck {
  id: string;
  title: string;
  category: Category;
  file?: string;
}

export type DeploymentPreflightStatus = "not_run" | "passed" | "failed";

export interface DeploymentPreflightCheck {
  id: string;
  title: string;
  status: DeploymentPreflightStatus;
  detail: string;
}

/** Static deployment-contract evidence only; never remote deployment proof. */
export interface DeploymentPreflightResult {
  scope: "static_bundle";
  status: DeploymentPreflightStatus;
  ranAt: string | null;
  checks: DeploymentPreflightCheck[];
}

export interface ScanOptions {
  /** Deployment preflight is opt-in and reports not_run when omitted. */
  runDeploymentPreflight?: boolean;
  /** Documentation drift analysis is opt-in and reports not_run when omitted. */
  runDocumentationDrift?: boolean;
}

export interface ArchitectureRoute {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL";
  path: string;
  file: string;
}

export interface ArchitectureComponent {
  id: string;
  label: string;
  kind: "client" | "server" | "route" | "delivery" | "asset" | "config";
  detail: string;
}

export interface ArchitectureReport {
  generatedAt: string;
  mermaid: string;
  summary: string;
  components: ArchitectureComponent[];
  routes: ArchitectureRoute[];
  features: string[];
}

export type DocumentationDriftKind =
  | "missing_docs"
  | "missing_file"
  | "missing_script"
  | "missing_endpoint"
  | "undocumented_endpoint";

export interface DocumentationDriftFinding {
  id: string;
  kind: DocumentationDriftKind;
  severity: "warning" | "info";
  title: string;
  detail: string;
  evidence: string;
  docFile?: string;
  targetFile?: string;
}

export interface DocumentationDriftReport {
  status: "not_run" | "checked";
  checkedAt: string | null;
  docsChecked: string[];
  driftCount: number;
  findings: DocumentationDriftFinding[];
  summary: string;
}

export type BrainstormStage = "brainstorm" | "propose";

export interface BrainstormItem {
  id: string;
  stage: BrainstormStage;
  title: string;
  summary: string;
  file?: string;
  sourceFindingId?: string;
  sourceDriftId?: string;
  status: "open";
}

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

export interface AppliedFix {
  findingId: string;
  ruleId: string;
  title: string;
  file: string;
  summary: string;
}

/** Static evidence only. Runtime completion cannot be inferred from this report. */
export interface FixVerification {
  bundleId: string;
  checkedAt: string;
  scope: "static_only";
  status: "blocked" | "awaiting_runtime" | "passed";
  canClaimFixed: boolean;
  canArchive: boolean;
  checks: Array<{
    id: "static" | "openspec" | "drift" | "build" | "tests" | "runtime" | "browser";
    title: string;
    status: "passed" | "failed" | "not_run";
    detail: string;
  }>;
  fixes: Array<{
    findingId: string;
    title: string;
    file: string;
    status: "still_detected" | "awaiting_runtime" | "resolved_static";
  }>;
}

export interface FixResult {
  files: FileMap;
  report: ScanReport;
  applied: AppliedFix[];
  diff: string;
  verification: FixVerification;
}

export interface AdvisorRequest {
  model: string;
  findings: Array<Pick<Finding, "ruleId" | "title" | "severity" | "file" | "evidence" | "explanation" | "impact" | "fixSummary">>;
  stack: ScanReport["stack"];
  score: number;
  ready: boolean;
}

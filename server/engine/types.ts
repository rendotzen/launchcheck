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
}

export interface AppliedFix {
  ruleId: string;
  title: string;
  file: string;
  summary: string;
}

export interface FixResult {
  files: FileMap;
  report: ScanReport;
  applied: AppliedFix[];
  diff: string;
}

export interface AdvisorRequest {
  model: string;
  findings: Array<Pick<Finding, "ruleId" | "title" | "severity" | "file" | "evidence" | "explanation" | "impact" | "fixSummary">>;
  stack: ScanReport["stack"];
  score: number;
  ready: boolean;
}

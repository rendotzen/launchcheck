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
}

export interface AppliedFix { ruleId: string; title: string; file: string; summary: string; }

export interface DemoResponse { name: string; description: string; files: Record<string,string>; report: ScanReport; }
export interface FixResponse { files: Record<string,string>; report: ScanReport; applied: AppliedFix[]; diff: string; }
export interface ModelInfo { id: string; label: string; vendor: string; note: string; }
export interface AdvisorBrief {
  headline: string;
  summary: string;
  priorities: Array<{ title: string; action: string; why: string }>;
  model: { id: string; label: string; vendor: string };
  grounded: boolean;
}

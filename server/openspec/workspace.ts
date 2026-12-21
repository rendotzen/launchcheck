import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  OpenSpecCliError,
  openspecCliAvailable,
  openspecVersion,
  ROOT_DIR,
  runOpenSpecJson,
} from "./client.js";
import type {
  OpenSpecApplyInstructions,
  OpenSpecArchiveRecord,
  OpenSpecArtifactStatus,
  OpenSpecIntegrationStatus,
  OpenSpecLifecycleAction,
  OpenSpecLifecycleState,
  OpenSpecRunState,
  OpenSpecValidationIssue,
  OpenSpecValidationReport,
  OpenSpecVerificationEvidence,
} from "./types.js";
import type { FileMap } from "../engine/types.js";

export const OPENSPEC_STAGE_ALIASES = { explore: "Brainstorm", apply: "Execute" } as const;
export const OPENSPEC_CONFIG_RELATIVE_PATH = "openspec/config.yaml";

const workspaces = new Map<string, string>();
let integrationStatusCache: { at: number; value: OpenSpecIntegrationStatus } | null = null;

function safeWorkspaceFiles(files: FileMap): Array<[string, string]> {
  return Object.entries(files).filter(([file]) => {
    const normalized = file.replace(/\\/g, "/");
    return normalized && !normalized.startsWith("/") && !normalized.split("/").some((part) => part === ".." || part === "") && !normalized.startsWith("openspec/");
  });
}

export function writeBundleFiles(workspace: string, files: FileMap): void {
  for (const [file, content] of safeWorkspaceFiles(files)) {
    const target = path.join(workspace, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }
}

export function changeIdFor(projectName: string, runId: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 48) || "project";
  return `${slug}-${runId.replace(/^run_/, "").slice(0, 8)}`.slice(0, 80);
}

export function projectOpenSpecConfig(projectName: string): string {
  const safeName = projectName.replace(/[\r\n]/g, " ").slice(0, 120) || "Project";
  return `schema: spec-driven

context: |
  Project: ${safeName}
  Spec Screen runs the real Fission-AI OpenSpec CLI for this change.
  UI stage mapping: OpenSpec explore -> Brainstorm; OpenSpec apply -> Execute.
  Verification must be produced by the runner and written as machine-readable evidence.
  Agent claims, task checkboxes, or a clean plan are not verification evidence.

rules:
  proposal:
    - State which verification evidence and documentation drift checks apply.
  tasks:
    - Every tracked task must include its verification method.
  specs:
    - Describe observable behavior and include WHEN/THEN scenarios.

operations:
  apply:
    guidance:
      - Do not mark tracked tasks complete until verification evidence is written and passes.
  archive:
    guidance:
      - Re-check documentation drift and block archive while drift remains.

lifecycle:
  actions:
    verify-evidence:
      title: Enforce verification evidence
      description: Run OpenSpec validation, static checks, and drift checks; write a receipt with a matching bundle id.
      instructions: |
        Run the Spec Screen verification hook and inspect the machine-readable receipt.
        The receipt must have status passed, OpenSpec validation must pass, and the bundle id must match the current source.
        Do not mark tasks complete or claim success unless the receipt passes.
    drift-gate:
      title: Enforce documentation drift gate
      description: Block archive while documentation and implemented routes differ.
      instructions: |
        Run the documentation drift check against the current bundle.
        If drift is reported, update the documentation or implementation and run the check again.
        Do not archive until the drift count is zero.
  triggers:
    - on: change.apply.completed
      action: verify-evidence
      mode: auto
    - on: change.archive.before
      action: drift-gate
      mode: auto
`;
}

export function createOpenSpecRun(runId: string, projectName: string, files: FileMap): OpenSpecRunState {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "spec-screen-openspec-"));
  workspaces.set(runId, workspace);
  writeBundleFiles(workspace, files);
  fs.mkdirSync(path.join(workspace, "openspec", "changes", "archive"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "openspec", "specs"), { recursive: true });
  fs.writeFileSync(path.join(workspace, OPENSPEC_CONFIG_RELATIVE_PATH), projectOpenSpecConfig(projectName), "utf8");

  const changeId = changeIdFor(projectName, runId);
  const created = runOpenSpecJson<{ change: { id: string; path: string; schema: string } }>(workspace, ["new", "change", changeId, "--json"]);
  const relative = path.posix.join("openspec", "changes", created.change.id);
  return {
    framework: "Fission-AI/OpenSpec",
    version: openspecVersion(),
    changeId: created.change.id,
    changeRelativePath: relative,
    schema: "spec-driven",
    stageAliases: OPENSPEC_STAGE_ALIASES,
    artifacts: readArtifactStatus(workspace, created.change.id),
    validation: null,
    lifecycle: null,
    applyState: null,
    evidencePath: null,
    evidence: null,
    archive: null,
  };
}

export function getOpenSpecWorkspace(runId: string): string {
  const workspace = workspaces.get(runId);
  if (!workspace) throw new OpenSpecCliError("This run has no OpenSpec workspace. Start a new run.", { code: "OPENSPEC_WORKSPACE_MISSING" });
  return workspace;
}

export function changeDirectory(workspace: string, changeId: string): string {
  return path.join(workspace, "openspec", "changes", changeId);
}

export function readArtifactStatus(workspace: string, changeId: string): OpenSpecArtifactStatus[] {
  const dir = changeDirectory(workspace, changeId);
  const has = (relative: string) => fs.existsSync(path.join(dir, relative));
  const specFiles = fs.existsSync(path.join(dir, "specs"))
    ? fs.readdirSync(path.join(dir, "specs"), { recursive: true }).some((entry) => String(entry).endsWith(".md"))
    : false;
  return [
    { id: "proposal", outputPath: "proposal.md", status: has("proposal.md") ? "done" : "pending" },
    { id: "specs", outputPath: "specs/**/*.md", status: specFiles ? "done" : "pending" },
    { id: "design", outputPath: "design.md", status: has("design.md") ? "done" : "pending" },
    { id: "tasks", outputPath: "tasks.md", status: has("tasks.md") ? "done" : "pending" },
  ];
}

function normalizeValidation(raw: unknown, command: string): OpenSpecValidationReport {
  const payload = raw as { items?: Array<{ valid?: boolean; issues?: OpenSpecValidationIssue[] }>; summary?: { totals?: { passed?: number; failed?: number } } };
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const issues = items.flatMap((item) => Array.isArray(item.issues) ? item.issues : []);
  const valid = items.length > 0 && items.every((item) => item.valid === true);
  const passed = payload?.summary?.totals?.passed ?? (valid ? items.length : 0);
  const failed = payload?.summary?.totals?.failed ?? (valid ? 0 : items.length);
  return {
    valid,
    checkedAt: new Date().toISOString(),
    command,
    issues,
    summary: valid
      ? `OpenSpec validated ${passed} item${passed === 1 ? "" : "s"} with strict checks.`
      : `OpenSpec validation failed (${failed} failing item${failed === 1 ? "" : "s"}).`,
  };
}

export function validateOpenSpecChange(runId: string, changeId: string): OpenSpecValidationReport {
  const workspace = getOpenSpecWorkspace(runId);
  const args = ["validate", changeId, "--strict", "--json"];
  const raw = runOpenSpecJson<unknown>(workspace, args, { allowNonZeroJson: true });
  return normalizeValidation(raw, `openspec ${args.join(" ")}`);
}

function normalizeLifecycle(raw: unknown): OpenSpecLifecycleState | null {
  const lifecycle = raw as { before?: OpenSpecLifecycleAction[]; completed?: OpenSpecLifecycleAction[]; handling?: string } | undefined;
  if (!lifecycle) return null;
  return {
    before: Array.isArray(lifecycle.before) ? lifecycle.before : [],
    completed: Array.isArray(lifecycle.completed) ? lifecycle.completed : [],
    handling: typeof lifecycle.handling === "string" ? lifecycle.handling : "",
  };
}

export function getOpenSpecApplyInstructions(runId: string, changeId: string): OpenSpecApplyInstructions {
  const workspace = getOpenSpecWorkspace(runId);
  const raw = runOpenSpecJson<{
    state?: string;
    progress?: { total?: number; complete?: number; remaining?: number };
    taskTrackingConfigured?: boolean;
    lifecycle?: unknown;
  }>(workspace, ["instructions", "apply", "--change", changeId, "--json"]);
  return {
    state: raw.state ?? "unknown",
    progress: {
      total: raw.progress?.total ?? 0,
      complete: raw.progress?.complete ?? 0,
      remaining: raw.progress?.remaining ?? 0,
    },
    taskTrackingConfigured: Boolean(raw.taskTrackingConfigured),
    lifecycle: normalizeLifecycle(raw.lifecycle),
  };
}

export function markOpenSpecTasks(workspace: string, changeId: string, complete: boolean): void {
  const tasksPath = path.join(changeDirectory(workspace, changeId), "tasks.md");
  if (!fs.existsSync(tasksPath)) return;
  const content = fs.readFileSync(tasksPath, "utf8");
  const updated = complete
    ? content.replace(/^\s*-\s*\[[^\]]\]/gm, (match) => match.replace(/\[[^\]]\]/, "[x]"))
    : content.replace(/^\s*-\s*\[[xX]\]/gm, (match) => match.replace(/\[[xX]\]/, "[ ]"));
  fs.writeFileSync(tasksPath, updated, "utf8");
}

export function verificationEvidencePath(workspace: string, changeId: string): string {
  return path.join(changeDirectory(workspace, changeId), "verification.json");
}

export function writeVerificationEvidence(workspace: string, changeId: string, evidence: OpenSpecVerificationEvidence): string {
  const target = verificationEvidencePath(workspace, changeId);
  fs.writeFileSync(target, JSON.stringify(evidence, null, 2) + "\n", "utf8");
  return target;
}

export function readVerificationEvidence(workspace: string, changeId: string): OpenSpecVerificationEvidence | null {
  const target = verificationEvidencePath(workspace, changeId);
  if (!fs.existsSync(target)) return null;
  try {
    return JSON.parse(fs.readFileSync(target, "utf8")) as OpenSpecVerificationEvidence;
  } catch {
    return null;
  }
}

export function writeDriftEvidence(workspace: string, changeId: string, drift: unknown): string {
  const target = path.join(changeDirectory(workspace, changeId), "drift.json");
  fs.writeFileSync(target, JSON.stringify(drift, null, 2) + "\n", "utf8");
  return target;
}

export function archiveOpenSpecChange(runId: string, changeId: string): OpenSpecArchiveRecord {
  const workspace = getOpenSpecWorkspace(runId);
  const raw = runOpenSpecJson<{
    archive?: {
      change?: string;
      archivedAs?: string;
      path?: string;
      specsUpdated?: boolean;
      totals?: { added: number; modified: number; removed: number; renamed: number };
    };
  }>(workspace, ["archive", changeId, "--yes", "--json"], { allowNonZeroJson: true });
  const archive = raw.archive;
  if (!archive?.archivedAs || !archive.path) {
    throw new OpenSpecCliError("OpenSpec did not return an archive record.", { code: "OPENSPEC_ARCHIVE_FAILED" });
  }
  const relativePath = path.relative(workspace, archive.path).replace(/\\/g, "/");
  return {
    archivedAs: archive.archivedAs,
    relativePath,
    specsUpdated: Boolean(archive.specsUpdated),
    ...(archive.totals ? { totals: archive.totals } : {}),
    archivedAt: new Date().toISOString(),
  };
}

export function archiveFileExists(workspace: string, relativePath: string): boolean {
  return fs.existsSync(path.join(workspace, relativePath));
}

export function evidenceDigest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

interface LifecycleCliPayload {
  hooks?: Array<{ hook: string; actions: Array<{ id: string; mode: string; title: string }> }>;
  status?: Array<{ message?: string }>;
}

function readLifecycleStatus(rootDir: string): OpenSpecIntegrationStatus["lifecycle"] {
  try {
    const payload = runOpenSpecJson<LifecycleCliPayload>(rootDir, ["lifecycle", "actions", "--json"]);
    return {
      valid: true,
      hooks: (payload.hooks ?? []).map((hook) => ({
        hook: hook.hook,
        actions: hook.actions.map((action) => ({ id: action.id, mode: action.mode, title: action.title })),
      })),
      error: null,
    };
  } catch (error) {
    const cliError = error as OpenSpecCliError;
    const parsed = (() => {
      try { return JSON.parse(cliError.stdout || "{}") as LifecycleCliPayload; } catch { return null; }
    })();
    const message = parsed?.status?.map((item) => item.message).filter(Boolean).join(" ") || cliError.message;
    return { valid: false, hooks: [], error: message };
  }
}

export function getOpenSpecIntegrationStatus(): OpenSpecIntegrationStatus {
  const now = Date.now();
  if (integrationStatusCache && now - integrationStatusCache.at < 10_000) return integrationStatusCache.value;
  const installed = openspecCliAvailable();
  const projectInitialized = fs.existsSync(path.join(ROOT_DIR, OPENSPEC_CONFIG_RELATIVE_PATH));
  let lifecycle: OpenSpecIntegrationStatus["lifecycle"] = { valid: false, hooks: [], error: installed ? null : "OpenSpec CLI is not installed." };
  let validation: OpenSpecIntegrationStatus["validation"] = null;
  if (installed) {
    lifecycle = readLifecycleStatus(ROOT_DIR);
    try {
      const raw = runOpenSpecJson<unknown>(ROOT_DIR, ["validate", "--all", "--json"], { allowNonZeroJson: true });
      const report = normalizeValidation(raw, "openspec validate --all --json");
      validation = { valid: report.valid, summary: report.summary, checkedAt: report.checkedAt };
    } catch (error) {
      validation = { valid: false, summary: (error as Error).message, checkedAt: new Date().toISOString() };
    }
  }
  const value: OpenSpecIntegrationStatus = {
    framework: "Fission-AI/OpenSpec",
    version: openspecVersion(),
    cliAvailable: installed,
    projectInitialized,
    stageAliases: OPENSPEC_STAGE_ALIASES,
    lifecycle,
    validation,
  };
  integrationStatusCache = { at: now, value };
  return value;
}

export function resetOpenSpecIntegrationCache(): void {
  integrationStatusCache = null;
}

export function listWorkspaceEntries(runId: string): string[] {
  const workspace = getOpenSpecWorkspace(runId);
  return fs.readdirSync(workspace, { recursive: true }).map(String).sort();
}

export function makeRunWorkspaceKey(): string {
  return `run_${randomUUID()}`;
}

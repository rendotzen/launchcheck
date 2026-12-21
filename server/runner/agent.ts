import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { FileMap } from "../engine/types.js";
import type { RunFinding } from "./types.js";

export type LocalAgentStage = "explore" | "propose" | "apply";

export interface LocalAgentStatus {
  available: boolean;
  name: string;
  binary: string;
  version: string | null;
  reason: string;
}

export interface LocalAgentStageResult {
  stage: LocalAgentStage;
  agent: string;
  model: string | null;
  exitCode: number | null;
  durationMs: number;
  output: string;
  summary: string;
  ok: boolean;
  files: FileMap;
  error?: string;
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "dist-server", "coverage", ".next", "vendor", "openspec", ".openspec-home"]);
const TEXT_EXT = /\.(json|ya?ml|toml|js|jsx|ts|tsx|mjs|cjs|css|html|md|txt|patch|gitignore)$/i;
const MAX_FILES = 160;
const MAX_FILE_BYTES = 320_000;
const MAX_OUTPUT_CHARS = 24_000;

function resolveBinary(): string {
  const configured = process.env.OPENCODE_BIN?.trim();
  if (configured) return configured;
  const homeBin = process.env.HOME ? path.join(process.env.HOME, ".opencode", "bin", "opencode") : "";
  if (homeBin && fs.existsSync(homeBin)) return homeBin;
  return "opencode";
}

function supportedWorkspaceFile(filePath: string): boolean {
  const base = path.posix.basename(filePath.replace(/\\/g, "/"));
  return TEXT_EXT.test(base) || base === ".env.example" || /^\.env\.production(?:\.local)?$/.test(base);
}

/** Read project files back from an isolated OpenSpec workspace after an agent run. */
export function readWorkspaceBundle(workspace: string): FileMap {
  const files: FileMap = {};
  let count = 0;
  function walk(dir: string, relBase = "") {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (count >= MAX_FILES) return;
      if (entry.isSymbolicLink()) continue;
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, rel);
        continue;
      }
      if (!entry.isFile() || !supportedWorkspaceFile(rel)) continue;
      const stat = fs.statSync(full);
      if (stat.size > MAX_FILE_BYTES) continue;
      const content = fs.readFileSync(full, "utf8");
      if (content.includes("\0")) continue;
      files[rel] = content;
      count += 1;
    }
  }
  walk(workspace);
  return files;
}

/** Probe whether the local OpenCode CLI is available on this machine. */
export function getLocalAgentStatus(): Promise<LocalAgentStatus> {
  const binary = resolveBinary();
  return new Promise((resolve) => {
    execFile(binary, ["--version"], { timeout: 3_000, maxBuffer: 256_000 }, (error, stdout) => {
      if (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
        resolve({
          available: false,
          name: "opencode",
          binary,
          version: null,
          reason: missing
            ? "Local OpenCode CLI was not found on PATH. Set OPENCODE_BIN or install opencode to run coding-agent stages."
            : `Local OpenCode CLI check failed: ${error.message}`,
        });
        return;
      }
      const version = String(stdout ?? "").trim().split(/\r?\n/)[0]?.slice(0, 64) || null;
      resolve({
        available: true,
        name: "opencode",
        binary,
        version,
        reason: `Local OpenCode CLI (${version ?? "installed"}) is ready to execute OpenSpec stages inside isolated workspaces.`,
      });
    });
  });
}

function formatLineForDisplay(rawLine: string): { display: string; error?: string } {
  const line = rawLine.trim();
  if (!line) return { display: "" };
  if (line.startsWith("{") && line.endsWith("}")) {
    try {
      const event = JSON.parse(line) as Record<string, unknown>;
      if (event.type === "error") {
        const errObj = event.error && typeof event.error === "object" ? event.error as Record<string, unknown> : null;
        const message = typeof errObj?.message === "string"
          ? errObj.message
          : typeof event.message === "string" ? event.message : "OpenCode returned an error.";
        return { display: `[error] ${message}`, error: message };
      }
      if (typeof event.text === "string" && event.text.trim()) return { display: event.text.trim() };
      const part = event.part && typeof event.part === "object" ? event.part as Record<string, unknown> : null;
      if (part && typeof part.text === "string" && part.text.trim()) return { display: part.text.trim() };
      if (part && typeof part.type === "string" && part.type === "tool") {
        const tool = typeof part.tool === "string" ? part.tool : "tool";
        return { display: `[tool] ${tool}` };
      }
      if (typeof event.type === "string") return { display: `[${event.type}]` };
    } catch {
      // fall through to raw line
    }
  }
  return { display: line };
}

export function buildExplorePrompt(projectName: string, changeId: string | null, findings: RunFinding[], taskSummary: string): string {
  const findingList = findings.slice(0, 12).map((f) => `- [${f.severity}] ${f.ruleId} in ${f.file}: ${f.title}`).join("\n");
  return [
    `You are executing OpenSpec explore (Brainstorm) for project "${projectName}"${changeId ? ` (change: ${changeId})` : ""}.`,
    `Task summary: ${taskSummary}`,
    findingList ? `Current scan findings:\n${findingList}` : "No scan findings were supplied.",
    "",
    "Inspect the files in this workspace (do NOT modify source files during explore).",
    "Summarize: (1) root causes observed in the code, (2) recommended split into small, safe OpenSpec proposals, and (3) verification steps needed after fixing.",
    "Keep the summary concise and factual.",
  ].join("\n");
}

export const DEFAULT_OPENCODE_MODEL = "opencode/deepseek-v4.1-flash-free";

export function buildApplyPrompt(params: {
  projectName: string;
  changeId: string;
  proposalTitle: string;
  findings: RunFinding[];
  driftItems?: Array<{ kind: string; title: string; detail: string; docFile?: string; targetFile?: string }>;
  applyContext?: string;
}): string {
  const findingList = params.findings.slice(0, 12).map((f) => `- [${f.severity}] ${f.ruleId} in ${f.file}: ${f.title}`).join("\n");
  const driftList = (params.driftItems ?? [])
    .slice(0, 12)
    .map((d) => `- [${d.kind}] ${d.title}${d.docFile ? ` (doc: ${d.docFile})` : ""}${d.targetFile ? ` (source: ${d.targetFile})` : ""}: ${d.detail}`)
    .join("\n");
  return [
    `You are executing OpenSpec apply (Execute) for project "${params.projectName}", change "${params.changeId}".`,
    `Proposal: ${params.proposalTitle}`,
    findingList ? `Target findings in scope:\n${findingList}` : "",
    driftList ? `\nDocumentation drift items in scope (update the README/docs to document these implemented routes/scripts):\n${driftList}` : "",
    params.applyContext ? `\nOpenSpec apply context:\n${params.applyContext.slice(0, 4_000)}` : "",
    "",
    "Apply the minimal, safe code, configuration, and documentation edits directly in this workspace to resolve the in-scope findings and drift.",
    "Do NOT delete unrelated files or modify anything outside this workspace.",
    "Do NOT claim runtime tests passed — only report the exact edits you made.",
  ].filter(Boolean).join("\n");
}

/** Run the local OpenCode CLI inside an isolated OpenSpec workspace and stream its output. */
export async function runLocalAgentStage(params: {
  stage: LocalAgentStage;
  workspace: string;
  prompt: string;
  model?: string | null;
  timeoutMs?: number;
  onLog?: (line: string) => void;
}): Promise<LocalAgentStageResult> {
  const binary = resolveBinary();
  const model = params.model?.trim() || process.env.OPENCODE_MODEL?.trim() || DEFAULT_OPENCODE_MODEL;
  const timeoutMs = params.timeoutMs ?? 120_000;
  const args = ["run", "--format", "json", "--auto", "--archived", "--model", model, params.prompt];

  const startedAt = Date.now();
  let output = "";
  let lineBuffer = "";
  let timedOut = false;
  let lastError: string | undefined;

  const appendText = (chunk: string) => {
    lineBuffer += chunk;
    const lines = lineBuffer.split(/\r?\n/);
    lineBuffer = lines.pop() ?? "";
    for (const raw of lines) {
      const { display, error } = formatLineForDisplay(raw);
      if (error) lastError = error;
      if (!display) continue;
      if (output.length < MAX_OUTPUT_CHARS) {
        output += (output ? "\n" : "") + display.slice(0, 600);
      }
      params.onLog?.(display.slice(0, 400));
    }
  };

  const exitResult = await new Promise<{ exitCode: number | null; error?: string }>((resolve) => {
    let settled = false;
    const finish = (result: { exitCode: number | null; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(binary, args, {
      cwd: params.workspace,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 3_000).unref();
      finish({ exitCode: null, error: `Local agent timed out after ${Math.round(timeoutMs / 1000)}s.` });
    }, timeoutMs);

    child.stdout?.on("data", (buf: Buffer) => appendText(buf.toString("utf8")));
    child.stderr?.on("data", (buf: Buffer) => appendText(buf.toString("utf8")));
    child.on("error", (err) => finish({ exitCode: null, error: err.message }));
    child.on("close", (code) => {
      if (lineBuffer.trim()) appendText("\n");
      finish({ exitCode: code, ...(timedOut ? { error: `Local agent timed out after ${Math.round(timeoutMs / 1000)}s.` } : {}) });
    });
  });

  const durationMs = Date.now() - startedAt;
  const effectiveError = exitResult.error || (exitResult.exitCode !== 0 ? lastError : undefined);
  const ok = !exitResult.error && exitResult.exitCode === 0 && !lastError;
  const summaryLines = output.split("\n").filter(Boolean);
  const summary = ok
    ? (summaryLines.slice(-3).join(" ").slice(0, 400) || `OpenCode ${params.stage} completed in ${(durationMs / 1000).toFixed(1)}s.`)
    : (effectiveError || `OpenCode ${params.stage} exited with code ${exitResult.exitCode ?? "unknown"}.`);

  return {
    stage: params.stage,
    agent: "opencode",
    model,
    exitCode: exitResult.exitCode,
    durationMs,
    output: output.slice(-MAX_OUTPUT_CHARS),
    summary,
    ok,
    files: readWorkspaceBundle(params.workspace),
    ...(effectiveError ? { error: effectiveError } : {}),
  };
}

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGE_DIR = path.join(ROOT_DIR, "node_modules", "@fission-ai", "openspec");
const CLI_PATH = path.join(PACKAGE_DIR, "bin", "openspec.js");

export class OpenSpecCliError extends Error {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly code: string;
  constructor(message: string, details: { status?: number | null; stdout?: string; stderr?: string; code?: string } = {}) {
    super(message);
    this.name = "OpenSpecCliError";
    this.status = details.status ?? null;
    this.stdout = details.stdout ?? "";
    this.stderr = details.stderr ?? "";
    this.code = details.code ?? "OPENSPEC_CLI_ERROR";
  }
}

export function openspecVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function openspecCliAvailable(): boolean {
  return fs.existsSync(CLI_PATH);
}

export function openspecCliPath(): string {
  return CLI_PATH;
}

function cliEnv(cwd: string): NodeJS.ProcessEnv {
  const isolatedHome = path.join(cwd, ".openspec-home");
  return {
    ...process.env,
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    OPENSPEC_TELEMETRY: "0",
    DO_NOT_TRACK: "1",
    XDG_CONFIG_HOME: path.join(isolatedHome, "config"),
    XDG_DATA_HOME: path.join(isolatedHome, "data"),
  };
}

export interface OpenSpecCliResult {
  stdout: string;
  stderr: string;
  status: number;
}

/** Run the real Fission-AI OpenSpec CLI in the requested project directory. */
export function runOpenSpec(cwd: string, args: string[], options: { timeoutMs?: number } = {}): OpenSpecCliResult {
  if (!openspecCliAvailable()) {
    throw new OpenSpecCliError("The Fission-AI OpenSpec CLI is not installed. Run npm install.", { code: "OPENSPEC_NOT_INSTALLED" });
  }
  try {
    const stdout = execFileSync(process.execPath, [CLI_PATH, ...args], {
      cwd,
      env: cliEnv(cwd),
      encoding: "utf8",
      timeout: options.timeoutMs ?? 30_000,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout, stderr: "", status: 0 };
  } catch (error) {
    const failure = error as { status?: number | null; stdout?: string | Buffer; stderr?: string | Buffer; signal?: string; message?: string };
    const stdout = typeof failure.stdout === "string" ? failure.stdout : failure.stdout?.toString("utf8") ?? "";
    const stderr = typeof failure.stderr === "string" ? failure.stderr : failure.stderr?.toString("utf8") ?? "";
    throw new OpenSpecCliError(
      stderr.trim() || stdout.trim() || failure.message || "OpenSpec CLI command failed.",
      { status: failure.status ?? null, stdout, stderr, code: "OPENSPEC_CLI_ERROR" },
    );
  }
}

/** Run a JSON OpenSpec command. Validation and archive failures may still emit valid JSON. */
export function runOpenSpecJson<T>(cwd: string, args: string[], options: { timeoutMs?: number; allowNonZeroJson?: boolean } = {}): T {
  try {
    const result = runOpenSpec(cwd, args, options);
    return parseJson<T>(result.stdout, args);
  } catch (error) {
    if (error instanceof OpenSpecCliError && options.allowNonZeroJson !== false) {
      const parsed = tryParseJson<T>(error.stdout);
      if (parsed !== null) return parsed;
    }
    throw error;
  }
}

function tryParseJson<T>(value: string): T | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

function parseJson<T>(value: string, args: string[]): T {
  const parsed = tryParseJson<T>(value);
  if (parsed === null) {
    throw new OpenSpecCliError(`OpenSpec returned non-JSON output for: openspec ${args.join(" ")}`, {
      stdout: value,
      code: "OPENSPEC_INVALID_JSON",
    });
  }
  return parsed;
}

export { ROOT_DIR };

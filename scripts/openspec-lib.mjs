import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CLI = path.join(ROOT, "node_modules", "@fission-ai", "openspec", "bin", "openspec.js");

export function parseArgs(argv = process.argv.slice(2)) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[index + 1];
      if (next && !next.startsWith("--")) { args[key] = next; index += 1; }
      else args[key] = true;
    } else {
      args._.push(token);
    }
  }
  return args;
}

export function runOpenSpec(args, options = {}) {
  if (!fs.existsSync(CLI)) {
    throw new Error("The @fission-ai/openspec CLI is not installed. Run npm install.");
  }
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: options.cwd ?? ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      NO_COLOR: "1",
      FORCE_COLOR: "0",
      OPENSPEC_TELEMETRY: "0",
      DO_NOT_TRACK: "1",
    },
    timeout: options.timeoutMs ?? 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "", error: result.error ?? null };
}

export function runOpenSpecJson(args, options = {}) {
  const result = runOpenSpec(args, options);
  try {
    return { ...result, json: JSON.parse(result.stdout) };
  } catch {
    return { ...result, json: null };
  }
}

export function requireChangeId(args) {
  const changeId = typeof args.change === "string" ? args.change : args._[0];
  if (!changeId) throw new Error("Pass --change <id> (for example: npm run openspec:verify -- --change add-feature).");
  return changeId;
}

export function changeDirectory(changeId) {
  const active = path.join(ROOT, "openspec", "changes", changeId);
  if (fs.existsSync(active)) return active;
  const archive = path.join(ROOT, "openspec", "changes", "archive");
  if (fs.existsSync(archive)) {
    const match = fs.readdirSync(archive, { withFileTypes: true }).find((entry) => entry.isDirectory() && (entry.name === changeId || entry.name.endsWith(`-${changeId}`)));
    if (match) return path.join(archive, match.name);
  }
  throw new Error(`OpenSpec change '${changeId}' was not found under openspec/changes or openspec/changes/archive.`);
}

const EXCLUDED_DIRS = new Set(["node_modules", "dist", "dist-server", ".git", "openspec", "coverage", ".openspec-home"]);
const TEXT_EXTENSIONS = /\.(?:md|json|ya?ml|ts|tsx|js|mjs|cjs|jsx|css|html|txt)$/i;

export function collectProjectFiles(root = ROOT, limit = 180) {
  const files = {};
  let count = 0;
  function walk(directory) {
    if (count >= limit) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (count >= limit) return;
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        walk(absolute);
      } else if (entry.isFile() && TEXT_EXTENSIONS.test(entry.name) && !/\.log$/i.test(entry.name)) {
        const stat = fs.statSync(absolute);
        if (stat.size > 320_000) continue;
        const content = fs.readFileSync(absolute, "utf8");
        if (content.includes("\0")) continue;
        files[relative] = content;
        count += 1;
      }
    }
  }
  walk(root);
  return files;
}

export function bundleId(files) {
  const entries = Object.keys(files).sort().map((file) => [file, files[file]]);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

export function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function isArchivedChangeDirectory(directory) {
  return directory.split(path.sep).includes("archive");
}

export function validateChangeForScript(changeId, directory) {
  if (!isArchivedChangeDirectory(directory)) {
    const result = runOpenSpecJson(["validate", changeId, "--strict", "--json"]);
    const valid = result.status === 0 && result.json?.summary?.totals?.failed === 0;
    return { valid, status: result.status, stdout: result.stdout, stderr: result.stderr, command: `openspec validate ${changeId} --strict --json` };
  }
  const all = runOpenSpecJson(["validate", "--all", "--json"]);
  const archived = runOpenSpecJson(["validate", "--archived", "--json"]);
  const allValid = all.status === 0 && (all.json?.summary?.totals?.failed ?? 1) === 0;
  const archivedValid = archived.status === 0 && (archived.json?.summary?.totals?.failed ?? 1) === 0;
  return {
    valid: allValid && archivedValid,
    status: allValid && archivedValid ? 0 : 1,
    stdout: `${all.stdout}\n${archived.stdout}`.trim(),
    stderr: `${all.stderr}\n${archived.stderr}`.trim(),
    command: "openspec validate --all --json && openspec validate --archived --json",
  };
}

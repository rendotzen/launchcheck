#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { bundleId, changeDirectory, collectProjectFiles, parseArgs, requireChangeId, ROOT, validateChangeForScript, writeJson } from "./openspec-lib.mjs";
import { spawnSync } from "node:child_process";

const args = parseArgs();
let changeId;
try { changeId = requireChangeId(args); } catch (error) { console.error(error.message); process.exit(2); }

function runCommand(command, commandArgs, timeoutMs = 180_000) {
  const started = Date.now();
  const result = spawnSync(command, commandArgs, { cwd: ROOT, encoding: "utf8", timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
  return {
    command: [command, ...commandArgs].join(" "),
    status: result.status === 0 ? "passed" : "failed",
    exitCode: result.status ?? 1,
    durationMs: Date.now() - started,
    outputTail: `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim().split("\n").slice(-12).join("\n"),
  };
}

const checks = [];
checks.push(runCommand(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "build"]));
checks.push(runCommand(process.platform === "win32" ? "npm.cmd" : "npm", ["test"]));
const directory = changeDirectory(changeId);
const validation = validateChangeForScript(changeId, directory);
const valid = validation.valid;
checks.push({
  command: validation.command,
  status: valid ? "passed" : "failed",
  exitCode: validation.status,
  outputTail: (validation.stderr || validation.stdout).trim().split("\n").slice(-12).join("\n"),
});

const files = collectProjectFiles(ROOT);
const evidence = {
  schemaVersion: 1,
  runner: "spec-screen-openspec-verify",
  framework: "Fission-AI/OpenSpec",
  changeId,
  status: checks.every((check) => check.status === "passed") ? "passed" : "failed",
  checkedAt: new Date().toISOString(),
  bundleId: bundleId(files),
  openspecValid: valid,
  checks,
};
writeJson(path.join(directory, "verification.json"), evidence);
console.log(JSON.stringify({ changeId, evidencePath: path.relative(ROOT, path.join(directory, "verification.json")), status: evidence.status, bundleId: evidence.bundleId, checks: checks.map(({ command, status }) => ({ command, status })) }, null, 2));
process.exit(evidence.status === "passed" ? 0 : 1);

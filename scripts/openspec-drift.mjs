#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { changeDirectory, collectProjectFiles, parseArgs, requireChangeId, ROOT, validateChangeForScript, writeJson } from "./openspec-lib.mjs";

const args = parseArgs();
let changeId;
try { changeId = requireChangeId(args); } catch (error) { console.error(error.message); process.exit(2); }

const engineDir = path.join(ROOT, "dist-server", "engine");
if (!fs.existsSync(path.join(engineDir, "docDrift.js")) || !fs.existsSync(path.join(engineDir, "architecture.js"))) {
  console.error("Compiled server engine is missing. Run `npm run build` before `npm run openspec:drift`.");
  process.exit(2);
}
const { extractServerRoutes } = await import(new URL("../dist-server/engine/architecture.js", import.meta.url));
const { checkDocumentationDrift } = await import(new URL("../dist-server/engine/docDrift.js", import.meta.url));
const files = collectProjectFiles(ROOT);
const routes = extractServerRoutes(files);
const drift = checkDocumentationDrift(files, routes);
const directory = changeDirectory(changeId);
const validation = validateChangeForScript(changeId, directory);
const valid = validation.valid;
const report = {
  schemaVersion: 1,
  runner: "spec-screen-openspec-drift",
  changeId,
  checkedAt: new Date().toISOString(),
  status: drift.driftCount === 0 && valid ? "passed" : "failed",
  driftCount: drift.driftCount,
  findings: drift.findings,
  openspecValid: valid,
  routes: routes.length,
  summary: drift.summary,
};
const evidencePath = path.join(directory, "drift.json");
writeJson(evidencePath, report);
console.log(JSON.stringify({ changeId, evidencePath: path.relative(ROOT, evidencePath), status: report.status, driftCount: report.driftCount, openspecValid: valid, findings: report.findings }, null, 2));
process.exit(report.status === "passed" ? 0 : 1);

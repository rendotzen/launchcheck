import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "node:process";
import { generateBrief, MODEL_LIST } from "./advisor.js";
import {
  clearSessionNexusApiKey,
  discoverNexusModels,
  discoverNexusModelsWithConfiguredKey,
  getNexusCapabilities,
  getNexusCredentialStatus,
  setSessionNexusApiKey,
} from "./nexus.js";
import { fingerprintGitHubProject, fingerprintLocalProject, importGitHubProject, importLocalProject, listGitHubRepositories, parseGitHubInput, ProjectImportError } from "./projectImport.js";
import {
  ROUTING_STAGES,
  DECISION_MODEL_APIS,
  approvedModelInfo,
  createRoutingConfig,
  getRoutingPresets,
  resolveAllStageRoutes,
  resolveStageRoute,
  validateRoutingConfig,
  type RoutingConfig,
  type RoutingStageId,
} from "./routing/policy.js";
import { runStore } from "./runner/store.js";
import { getOpenSpecIntegrationStatus } from "./openspec/index.js";
import type { RunFinding } from "./runner/types.js";
import type { RunnerEvent } from "./runner/events.js";
import { answerBrainstorm, archiveRun, createProposal, decideProposal, executeProposal, runAgentExecute, runAgentExplore, runDriftCheck, startWorkflow } from "./runner/workflow.js";
import { getLocalAgentStatus } from "./runner/agent.js";
import { DEMO_DESCRIPTION, DEMO_FILES, DEMO_NAME } from "./engine/demo.js";
import { enhanceScanWithAi } from "./engine/aiScanner.js";
import { applySafeFixes, applySelectedFixes } from "./engine/fixer.js";
import { publicReport, scanFiles } from "./engine/scanner.js";
import type { FileMap, ScanOptions } from "./engine/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const clientDir = path.join(rootDir, "dist");
try { loadEnvFile(path.join(rootDir, ".env")); } catch { /* no local .env file */ }
const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use("/api", (_req, res, next) => {
  // Every API response is live state. Never let a browser or proxy replay a stale scan, diagram, or status.
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "8mb" }));

class InputError extends Error {
  status = 400;
  code = "INVALID_BUNDLE";
}

function validateFiles(value: unknown): FileMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InputError("Send files as an object mapping paths to text contents.");
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) throw new InputError("The project bundle is empty.");
  if (entries.length > 240) throw new InputError("A bundle can contain at most 240 files.");
  let total = 0;
  const clean: FileMap = {};
  for (const [rawPath, rawContent] of entries) {
    if (typeof rawContent !== "string") throw new InputError("Every file must contain text.");
    const normalized = rawPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
    if (!normalized || normalized.length > 240 || normalized.split("/").some((part) => part === ".." || part === "") || rawPath.startsWith("/") || rawPath.includes("\0")) {
      throw new InputError("One or more file paths are invalid.");
    }
    const bytes = Buffer.byteLength(rawContent, "utf8");
    if (bytes > 512_000) throw new InputError(`${normalized} is larger than 512 KB.`);
    if (rawContent.includes("\0")) throw new InputError(`${normalized} looks like a binary file.`);
    total += bytes;
    if (total > 3_000_000) throw new InputError("The bundle is larger than 3 MB. Include only source and configuration files.");
    clean[normalized] = rawContent;
  }
  return clean;
}

function scanOptions(body: unknown): ScanOptions {
  const value = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  if (value.runDeploymentPreflight !== undefined && typeof value.runDeploymentPreflight !== "boolean") {
    throw new InputError("runDeploymentPreflight must be a boolean.");
  }
  if (value.runDocumentationDrift !== undefined && typeof value.runDocumentationDrift !== "boolean") {
    throw new InputError("runDocumentationDrift must be a boolean.");
  }
  return {
    runDeploymentPreflight: value.runDeploymentPreflight === true,
    runDocumentationDrift: value.runDocumentationDrift === true,
  };
}

function canImportLocal(req: Request): boolean {
  if (process.env.LAUNCHCHECK_ALLOW_LOCAL_IMPORT === "1") return true;
  if (process.env.LAUNCHCHECK_ALLOW_LOCAL_IMPORT === "0" || process.env.RENDER) return false;
  if (req.headers["x-forwarded-for"] || req.headers.forwarded) return false;
  const address = req.socket.remoteAddress ?? "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

async function importedProjectPayload(imported: { name: string; description: string; files: FileMap; fingerprint?: string }, options: ScanOptions, useAi = true) {
  const baseline = publicReport(scanFiles(imported.files, options));
  const report = useAi ? await enhanceScanWithAi(imported.files, baseline, options) : baseline;
  return {
    ...imported,
    report,
  };
}

function cleanText(value: unknown, field: string, maxLength: number, required = true): string {
  if (typeof value !== "string") {
    if (!required && value === undefined) return "";
    throw new InputError(`${field} must be text.`);
  }
  const cleaned = value.trim();
  if (required && !cleaned) throw new InputError(`${field} is required.`);
  if (cleaned.length > maxLength) throw new InputError(`${field} is longer than ${maxLength} characters.`);
  return cleaned;
}

function cleanFindings(value: unknown): RunFinding[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new InputError("findings must be an array.");
  if (value.length > 60) throw new InputError("A run can include at most 60 findings.");
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new InputError(`findings[${index}] must be an object.`);
    const finding = item as Record<string, unknown>;
    const severity = finding.severity === "warning" ? "warning" : finding.severity === "blocker" ? "blocker" : null;
    if (!severity) throw new InputError(`findings[${index}].severity must be blocker or warning.`);
    return {
      ...(typeof finding.id === "string" ? { id: cleanText(finding.id, `findings[${index}].id`, 200) } : {}),
      ruleId: cleanText(finding.ruleId, `findings[${index}].ruleId`, 80),
      title: cleanText(finding.title, `findings[${index}].title`, 240),
      severity,
      file: cleanText(finding.file, `findings[${index}].file`, 240),
    };
  });
}

function cleanAvailableModels(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new InputError("availableModels must be an array of model IDs.");
  return value as string[];
}

function cleanIdList(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new InputError(`${field} must be an array of item IDs.`);
  if (value.length > 200) throw new InputError(`${field} can contain at most 200 items.`);
  const ids = value.map((item, index) => cleanText(item, `${field}[${index}]`, 240));
  return [...new Set(ids)];
}

function cleanNexusApiKey(value: unknown): string {
  if (typeof value !== "string") throw new InputError("Enter a Nexus API key.");
  const key = value.trim();
  if (key.length < 8 || key.length > 512 || /[\r\n\0]/.test(key)) {
    throw new InputError("Enter a valid Nexus API key (8 to 512 characters, without line breaks).");
  }
  return key;
}

function routingConfigOrThrow(value: unknown): RoutingConfig {
  const validation = validateRoutingConfig(value);
  if (!validation.ok) {
    throw Object.assign(new Error(validation.errors.join(" ")), { status: 400, code: "ROUTING_CONFIG_INVALID", details: validation.errors });
  }
  return validation.config;
}

function sseWrite(res: Response, event: RunnerEvent) {
  res.write(`id: ${event.seq}\nevent: runner\ndata: ${JSON.stringify(event)}\n\n`);
}

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "spec-screen",
    aiConfigured: Boolean(process.env.FIREWORKS_API_KEY?.trim()),
    allowedModels: MODEL_LIST,
    runnerConnected: true,
    localProjectImport: canImportLocal(req),
  });
});

app.post("/api/projects/folder", async (req, res, next) => {
  try {
    if (!canImportLocal(req)) {
      throw Object.assign(new Error("Folder-path import is available only when Spec Screen runs on the same machine. Use GitHub import or upload the files on the hosted site."), {
        status: 403, code: "LOCAL_PROJECT_IMPORT_UNAVAILABLE",
      });
    }
    const directory = typeof req.body?.path === "string" ? req.body.path : "";
    const imported = await importLocalProject(directory);
    res.json(await importedProjectPayload(imported, scanOptions(req.body), req.body?.useAi !== false));
  } catch (error) { next(error); }
});

app.post("/api/projects/folder/status", async (req, res, next) => {
  try {
    if (!canImportLocal(req)) {
      throw Object.assign(new Error("Live folder watching is available only when Spec Screen runs on the same machine."), {
        status: 403, code: "LOCAL_PROJECT_IMPORT_UNAVAILABLE",
      });
    }
    const directory = typeof req.body?.path === "string" ? req.body.path : "";
    res.json(await fingerprintLocalProject(directory));
  } catch (error) { next(error); }
});

app.post("/api/projects/github", async (req, res, next) => {
  try {
    const url = typeof req.body?.url === "string" ? req.body.url : "";
    const parsed = parseGitHubInput(url);
    if (!parsed) throw new ProjectImportError("Enter a GitHub repository or profile URL, for example https://github.com/owner/repo.");
    if (parsed.kind === "profile") {
      const profile = await listGitHubRepositories(url);
      res.json({ kind: "profile", ...profile });
      return;
    }
    const imported = await importGitHubProject(url);
    res.json({ kind: "project", ...(await importedProjectPayload(imported, scanOptions(req.body), req.body?.useAi !== false)) });
  } catch (error) { next(error); }
});

app.post("/api/projects/github/status", async (req, res, next) => {
  try {
    const url = typeof req.body?.url === "string" ? req.body.url : "";
    res.json(await fingerprintGitHubProject(url));
  } catch (error) { next(error); }
});

app.get("/api/routing", (_req, res) => {
  res.json({
    stages: ROUTING_STAGES,
    models: approvedModelInfo(),
    decisionApis: DECISION_MODEL_APIS,
    presets: getRoutingPresets(),
    defaultConfig: createRoutingConfig(),
  });
});

app.post("/api/routing/resolve", (req, res, next) => {
  try {
    const config = routingConfigOrThrow(req.body?.config);
    if (typeof req.body?.stage !== "string") throw new InputError("stage is required.");
    const resolution = resolveStageRoute(config, req.body.stage, {
      decision: req.body?.decision,
      availableModels: cleanAvailableModels(req.body?.availableModels),
    });
    res.json({ resolution });
  } catch (error) { next(error); }
});

app.get("/api/openspec/status", (_req, res, next) => {
  try {
    res.json(getOpenSpecIntegrationStatus());
  } catch (error) { next(error); }
});

app.get("/api/runner/status", async (_req, res) => {
  res.json({
    connected: true,
    queuedRuns: runStore.countQueued(),
    activeRuns: runStore.countActive(),
    localAgent: await getLocalAgentStatus(),
    reason: "The in-process Spec Screen runner executes Brainstorm, Propose, Execute, Archive, and Drift. When OpenCode is installed locally, it can also execute OpenSpec explore and apply inside isolated workspaces.",
  });
});

app.get("/api/agent/status", async (_req, res, next) => {
  try {
    res.json(await getLocalAgentStatus());
  } catch (error) { next(error); }
});

app.get("/api/nexus/status", async (_req, res, next) => {
  try {
    res.json({ nexus: await getNexusCapabilities(), credentials: getNexusCredentialStatus() });
  } catch (error) { next(error); }
});

app.post("/api/nexus/key", async (req, res, next) => {
  try {
    const apiKey = cleanNexusApiKey(req.body?.apiKey);
    const discovered = await discoverNexusModels(apiKey);
    setSessionNexusApiKey(apiKey);
    res.json({ ...discovered, credentials: getNexusCredentialStatus() });
  } catch (error) { next(error); }
});

app.delete("/api/nexus/key", (_req, res) => {
  clearSessionNexusApiKey();
  res.json({ credentials: getNexusCredentialStatus() });
});

app.post("/api/nexus/models", async (_req, res, next) => {
  try {
    res.json(await discoverNexusModelsWithConfiguredKey());
  } catch (error) { next(error); }
});

app.post("/api/runs", (req, res, next) => {
  try {
    const config = routingConfigOrThrow(req.body?.routingConfig);
    const availableModels = cleanAvailableModels(req.body?.availableModels);
    const routes = resolveAllStageRoutes(config, { availableModels });
    const unresolved = routes.filter((route) => route.status !== "routed");
    if (unresolved.length) {
      const reason = unresolved.map((route) => `${route.stage}: ${route.reason}`).join(" ");
      res.status(409).json({ error: reason, code: "ROUTING_UNRESOLVED", routes });
      return;
    }
    const files = validateFiles(req.body?.files);
    const projectId = req.body?.projectId === undefined ? null : cleanText(req.body.projectId, "projectId", 240);
    const projectName = cleanText(req.body?.projectName, "projectName", 120);
    const taskSummary = cleanText(req.body?.taskSummary, "taskSummary", 2_000);
    const findings = cleanFindings(req.body?.findings);
    const created = startWorkflow({
      projectId,
      projectName,
      taskSummary,
      findings,
      routes: routes.filter((route) => route.status === "routed"),
      routingConfig: config,
      files,
      scanOptions: scanOptions(req.body),
    });
    res.status(201).json(created);
  } catch (error) { next(error); }
});

app.get("/api/runs", (_req, res) => {
  res.json(runStore.snapshot());
});

app.get("/api/runs/events", (req, res) => {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  res.write("retry: 2000\n\n");
  const writeSnapshot = () => res.write(`event: runs\ndata: ${JSON.stringify(runStore.snapshot())}\n\n`);
  writeSnapshot();
  const unsubscribe = runStore.subscribeRuns(writeSnapshot);
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 20_000);
  req.on("close", () => { clearInterval(keepAlive); unsubscribe(); res.end(); });
});

app.get("/api/runs/:id", (req, res, next) => {
  try {
    const run = runStore.getRun(req.params.id);
    if (!run) throw Object.assign(new Error("Run not found."), { status: 404, code: "RUN_NOT_FOUND" });
    res.json({ run, events: runStore.getEvents(req.params.id) ?? [] });
  } catch (error) { next(error); }
});

function runAction(handler: (id: string, body: Record<string, unknown>) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {};
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      handler(id, body);
      res.json({ run: runStore.getRun(id), events: runStore.getEvents(id) ?? [] });
    } catch (error) { next(error); }
  };
}

app.post("/api/runs/:id/brainstorm/answers", runAction((id, body) => answerBrainstorm(id, body.questionId, body.answer)));
app.post("/api/runs/:id/propose", runAction((id) => createProposal(id)));
app.post("/api/runs/:id/proposal/decision", runAction((id, body) => decideProposal(id, body.approve, body.fingerprint)));
app.post("/api/runs/:id/execute", runAction((id) => executeProposal(id)));
app.post("/api/runs/:id/agent/explore", async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const model = typeof req.body?.model === "string" ? req.body.model : null;
    await runAgentExplore(id, { model });
    res.json({ run: runStore.getRun(id), events: runStore.getEvents(id) ?? [] });
  } catch (error) { next(error); }
});
app.post("/api/runs/:id/agent/execute", async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const model = typeof req.body?.model === "string" ? req.body.model : null;
    await runAgentExecute(id, { model });
    res.json({ run: runStore.getRun(id), events: runStore.getEvents(id) ?? [] });
  } catch (error) { next(error); }
});
app.post("/api/runs/:id/drift", runAction((id) => runDriftCheck(id)));
app.post("/api/runs/:id/archive", runAction((id) => archiveRun(id)));

app.get("/api/runs/:id/events", (req, res, next) => {
  try {
    const run = runStore.getRun(req.params.id);
    if (!run) throw Object.assign(new Error("Run not found."), { status: 404, code: "RUN_NOT_FOUND" });
    const rawLastId = req.headers["last-event-id"];
    const parsedLastId = Number(Array.isArray(rawLastId) ? rawLastId[0] : rawLastId ?? req.query.after ?? 0);
    const afterSeq = Number.isInteger(parsedLastId) && parsedLastId > 0 ? parsedLastId : 0;
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.write("retry: 2000\n\n");
    for (const event of runStore.getEvents(req.params.id, afterSeq) ?? []) sseWrite(res, event);
    const unsubscribe = runStore.subscribe(req.params.id, (event) => sseWrite(res, event));
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 20_000);
    req.on("close", () => { clearInterval(keepAlive); unsubscribe(); res.end(); });
  } catch (error) { next(error); }
});

app.get("/api/demo", (req, res, next) => {
  try {
    const options: ScanOptions = {
      runDeploymentPreflight: req.query.runDeploymentPreflight === "true",
      runDocumentationDrift: req.query.runDocumentationDrift === "true",
    };
    res.json({ name: DEMO_NAME, description: DEMO_DESCRIPTION, files: DEMO_FILES, report: publicReport(scanFiles(DEMO_FILES, options)) });
  } catch (error) { next(error); }
});

app.post("/api/scan", async (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    const options = scanOptions(req.body);
    const baseline = publicReport(scanFiles(files, options));
    const report = req.body?.useAi === false ? baseline : await enhanceScanWithAi(files, baseline, options);
    res.json({ report, files: Object.keys(files).sort() });
  } catch (error) { next(error); }
});

app.post("/api/fix/ai", async (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    const options = scanOptions(req.body);
    const findingIds = Array.isArray(req.body?.findingIds)
      ? req.body.findingIds.filter((item: unknown): item is string => typeof item === "string")
      : [];
    const driftIds = Array.isArray(req.body?.driftIds)
      ? req.body.driftIds.filter((item: unknown): item is string => typeof item === "string")
      : [];
    const includeDrift = driftIds.length > 0 || (findingIds.length === 0 && options.runDocumentationDrift !== false);
    const effectiveOptions: ScanOptions = { ...options, runDocumentationDrift: includeDrift };
    const baseline = publicReport(scanFiles(files, effectiveOptions));
    const model = typeof req.body?.model === "string" ? req.body.model : null;
    const routingConfig = createRoutingConfig();
    const routes = resolveAllStageRoutes(routingConfig).filter((route) => route.status === "routed");
    const selectedSet = new Set(findingIds);
    const scopedFindings = selectedSet.size > 0
      ? baseline.findings.filter((f) => selectedSet.has(f.id))
      : baseline.findings;
    const created = startWorkflow({
      projectId: typeof req.body?.projectId === "string" ? req.body.projectId : null,
      projectName: typeof req.body?.projectName === "string" && req.body.projectName.trim() ? req.body.projectName.trim().slice(0, 120) : "Project",
      taskSummary: selectedSet.size > 0 || driftIds.length > 0
        ? `OpenCode repair for ${scopedFindings.length} selected finding(s) and ${driftIds.length} drift item(s)`
        : "OpenSpec Fix All with local OpenCode agent",
      findings: (scopedFindings.length ? scopedFindings : baseline.findings).map((f) => ({ id: f.id, ruleId: f.ruleId, title: f.title, severity: f.severity, file: f.file })),
      routes,
      routingConfig,
      files,
      scanOptions: effectiveOptions,
    });
    const runId = created.run.id;
    answerBrainstorm(runId, "goal", "Fix blockers and warnings");
    answerBrainstorm(runId, "scope", "All findings");
    answerBrainstorm(runId, "drift", includeDrift ? "Yes - check and fix deterministic drift" : "No - leave documentation untouched");
    answerBrainstorm(runId, "execute", "Apply safe fixes automatically");
    answerBrainstorm(runId, "notes", "Skip");
    const proposed = createProposal(runId);
    decideProposal(runId, true, proposed.proposal!.fingerprint);
    const finished = await runAgentExecute(runId, { model });
    res.json({
      run: finished,
      events: runStore.getEvents(runId) ?? [],
      files: finished.execution?.files ?? files,
      report: finished.execution?.report ?? baseline,
      diff: finished.execution?.diff ?? "",
      verification: finished.execution?.verification ?? null,
    });
  } catch (error) { next(error); }
});

app.post("/api/fix", (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    const options = scanOptions(req.body);
    const findingIds = cleanIdList(req.body?.findingIds, "findingIds");
    const driftIds = cleanIdList(req.body?.driftIds, "driftIds");
    const scoped = findingIds !== undefined || driftIds !== undefined;
    res.json(scoped ? applySelectedFixes(files, options, { findingIds, driftIds }) : applySafeFixes(files, options));
  } catch (error) { next(error); }
});

app.post("/api/advisor", async (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    const report = scanFiles(files);
    const brief = await generateBrief(req.body?.model, report);
    res.json({ brief });
  } catch (error) { next(error); }
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API route not found." });
});

if (fs.existsSync(clientDir)) {
  app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(clientDir, "index.html"));
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const err = error as Error & { status?: number; code?: string };
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: "Request body must be valid JSON.", code: "INVALID_JSON" });
    return;
  }
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  const expectedClientError = err.code === "AI_NOT_CONFIGURED" || Boolean(err.code?.startsWith("MODEL_") || err.code?.startsWith("GITHUB_") || err.code?.startsWith("PROJECT_") || err.code?.startsWith("LOCAL_") || err.code?.startsWith("NEXUS_") || err.code?.startsWith("OPENSPEC_"));
  if (status >= 500 && !expectedClientError) console.error(error);
  res.status(status).json({ error: status >= 500 && !expectedClientError ? "Unexpected server error." : err.message, code: err.code ?? "SERVER_ERROR" });
});

const port = Number(process.env.PORT) || 8787;
const host = "0.0.0.0";
if (process.env.NODE_ENV !== "test") {
  app.listen(port, host, () => {
    console.log(`Spec Screen listening on http://${host}:${port}`);
  });
}

export default app;

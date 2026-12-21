import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DEMO_FILES } from "../server/engine/demo.js";
import { createRoutingConfig } from "../server/routing/policy.js";

let server: Server;
let baseUrl = "";
let localProjectDir = "";

beforeAll(async () => {
  vi.stubEnv("FIREWORKS_API_KEY", "");
  vi.stubEnv("NEXUS_API_KEY", "");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXUS_BIN", "/definitely/not/a/nexus-binary");
  vi.stubEnv("LAUNCHCHECK_ALLOW_LOCAL_IMPORT", "1");
  localProjectDir = await mkdtemp(path.join(tmpdir(), "launchcheck-api-project-"));
  await writeFile(path.join(localProjectDir, "package.json"), JSON.stringify({ name: "folder-fixture", scripts: { build: "vite build", start: "node server/index.js" }, dependencies: { express: "^4.21.2" } }));
  await writeFile(path.join(localProjectDir, "README.md"), "# Folder fixture\n\nRun `npm run deploy`.\n");
  const { default: app } = await import("../server/index.js");
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (localProjectDir) await rm(localProjectDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function post(path: string, body: unknown) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}

describe("LaunchCheck API", () => {
  it("exposes only the two standard approved models", async () => {
    const response = await fetch(baseUrl + "/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.allowedModels.map((m: { id: string }) => m.id)).toEqual(["kimi-latest", "deepseek-v4p1-flash-1214"]);
    expect(JSON.stringify(body)).not.toContain("ultrafast");
    expect(body.runnerConnected).toBe(true);
    expect(body.localProjectImport).toBe(true);
  });

  it("scans and fixes the demo through the API", async () => {
    const scan = await post("/api/scan", { files: DEMO_FILES });
    expect(scan.status).toBe(200);
    expect(scan.body.report.score).toBe(27);
    expect(scan.body.report.counts).toEqual({ blockers: 4, warnings: 1, passed: 3 });
    const fix = await post("/api/fix", { files: DEMO_FILES });
    expect(fix.status).toBe(200);
    expect(fix.body.report.score).toBe(100);
    expect(fix.body.report.counts).toEqual({ blockers: 0, warnings: 0, passed: 8 });
    expect(fix.body.applied).toHaveLength(5);
    expect(fix.body.diff).toContain('+++ b/server/index.js');
    expect(fix.body.verification).toMatchObject({ canClaimFixed: false, canArchive: false, status: "awaiting_runtime" });
  });

  it("applies only the selected finding and drift IDs in one fix command", async () => {
    const findingId = "PKG_START:package.json";
    const driftId = "DOC_DRIFT:undocumented_endpoint:GET:/healthz";
    const result = await post("/api/fix", {
      files: DEMO_FILES,
      runDocumentationDrift: true,
      findingIds: [findingId],
      driftIds: [driftId],
    });
    expect(result.status).toBe(200);
    expect(result.body.applied).toHaveLength(2);
    expect(result.body.applied.some((item: { findingId: string }) => item.findingId === findingId)).toBe(true);
    expect(result.body.applied.some((item: { ruleId: string }) => item.ruleId === "DOC_UPDATE")).toBe(true);
    expect(result.body.report.findings.some((item: { id: string }) => item.id === findingId)).toBe(false);
    expect(result.body.report.findings.some((item: { id: string }) => item.id === "RUNTIME_PORT:server/index.js")).toBe(true);
    expect(result.body.report.documentationDrift.findings.some((item: { id: string }) => item.id === driftId)).toBe(false);
    expect(result.body.report.documentationDrift.findings.some((item: { kind: string }) => item.kind === "undocumented_endpoint")).toBe(true);

    const invalid = await post("/api/fix", { files: DEMO_FILES, findingIds: "not-an-array" });
    expect(invalid.status).toBe(400);
  });

  it("ignores client assertions that verification passed", async () => {
    const result = await post("/api/fix", {
      files: DEMO_FILES,
      verification: { canClaimFixed: true, canArchive: true, status: "verified", checks: [{ id: "browser", status: "passed" }] },
    });
    expect(result.status).toBe(200);
    expect(result.body.verification.canClaimFixed).toBe(false);
    expect(result.body.verification.canArchive).toBe(false);
    expect(result.body.verification.checks.find((check: { id: string }) => check.id === "browser").status).toBe("not_run");
  });

  it("rejects traversal paths, binary content, oversized files, and oversized bundles", async () => {
    const traversal = await post("/api/scan", { files: { "../evil.txt": "x" } });
    expect(traversal.status).toBe(400);
    const binary = await post("/api/scan", { files: { "file.txt": "a\0b" } });
    expect(binary.status).toBe(400);
    const oversizedFile = await post("/api/scan", { files: { "large.js": "x".repeat(512_001) } });
    expect(oversizedFile.status).toBe(400);
    const oversizedBundle = await post("/api/scan", { files: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`f${i}.js`, "x".repeat(500_000)])) });
    expect(oversizedBundle.status).toBe(400);
  });

  it("rejects more than 240 files", async () => {
    const files = Object.fromEntries(Array.from({ length: 241 }, (_, i) => [`file-${i}.js`, "export {};"]));
    const result = await post("/api/scan", { files });
    expect(result.status).toBe(400);
  });

  it("rejects unknown API routes", async () => {
    const response = await fetch(baseUrl + "/api/not-a-route");
    expect(response.status).toBe(404);
  });

  it("rejects closed, other, and Ultra-fast models before inference", async () => {
    for (const model of ["gpt-6-astra", "kimi-k3p1-pro-ultrafast", "deepseek-v4p1-flash-1214-ultrafast", "auto"]) {
      const result = await post("/api/advisor", { files: DEMO_FILES, model });
      expect(result.status).toBe(400);
      expect(result.body.code).toBe("MODEL_NOT_ALLOWED");
    }
  });

  it("keeps deterministic checks available without a Fireworks key", async () => {
    const result = await post("/api/advisor", { files: DEMO_FILES, model: "deepseek-v4p1-flash-1214" });
    expect(result.status).toBe(503);
    expect(result.body.code).toBe("AI_NOT_CONFIGURED");
  });

  it("keeps deployment preflight optional and distinguishes not_run from passed", async () => {
    const skipped = await post("/api/scan", { files: DEMO_FILES });
    expect(skipped.status).toBe(200);
    expect(skipped.body.report.deploymentPreflight).toMatchObject({ status: "not_run", ranAt: null });
    expect(skipped.body.report.deploymentPreflight.checks.every((check: { status: string }) => check.status === "not_run")).toBe(true);

    const selected = await post("/api/scan", { files: DEMO_FILES, runDeploymentPreflight: true });
    expect(selected.status).toBe(200);
    expect(selected.body.report.deploymentPreflight.status).toBe("failed");

    const fixed = await post("/api/fix", { files: DEMO_FILES, runDeploymentPreflight: true });
    expect(fixed.status).toBe(200);
    expect(fixed.body.report.deploymentPreflight.status).toBe("passed");
    expect(fixed.body.verification.canClaimFixed).toBe(false);

    const invalid = await post("/api/scan", { files: DEMO_FILES, runDeploymentPreflight: "yes" });
    expect(invalid.status).toBe(400);
  });

  it("validates stage routing through the API and rejects unapproved or locked overrides", async () => {
    const config = createRoutingConfig();
    const locked = await post("/api/routing/resolve", {
      config, stage: "execute",
      decision: { stage: "execute", model: "kimi-latest", reason: "Try to override.", maxAttempts: 1 },
    });
    expect(locked.status).toBe(200);
    expect(locked.body.resolution).toMatchObject({ status: "routed", source: "manual_lock", requestedModel: "deepseek-v4p1-flash-1214", decisionIgnored: true });

    const invalid = structuredClone(config) as unknown as { stages: { execute: { model: string } } };
    invalid.stages.execute.model = "kimi-k3p1-pro-ultrafast";
    const rejected = await post("/api/routing/resolve", { config: invalid, stage: "execute" });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe("ROUTING_CONFIG_INVALID");
  });

  it("queues real run events and replays the stream after reconnect", async () => {
    const config = createRoutingConfig();
    const created = await post("/api/runs", {
      projectName: "Tasklight",
      taskSummary: "4 blockers, 1 warning; static bundle",
      findings: [{ id: "PKG_START:package.json", ruleId: "PKG_START", title: "Missing start script", severity: "blocker", file: "package.json" }],
      routingConfig: config,
      files: DEMO_FILES,
    });
    expect(created.status).toBe(201);
    expect(created.body.run.status).toBe("brainstorming");
    expect(created.body.events.slice(0, 2).map((event: { type: string }) => event.type)).toEqual(["run.queued", "routing.resolved"]);
    expect(created.body.events.some((event: { type: string }) => event.type === "stage.started")).toBe(true);
    expect(created.body.events.some((event: { type: string }) => event.type === "brainstorm.question")).toBe(true);
    expect(created.body.run.routes.find((route: { stage: string }) => route.stage === "archive")).toMatchObject({ source: "fixed_rule", requestedModel: null });

    const run = await fetch(`${baseUrl}/api/runs/${created.body.run.id}`);
    expect(run.status).toBe(200);
    const detail = await run.json();
    expect(detail.events.length).toBeGreaterThanOrEqual(4);

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/runs/${created.body.run.id}/events`, { headers: { "Last-Event-ID": "1" }, signal: controller.signal });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const reader = stream.body!.getReader();
    const first = await reader.read();
    controller.abort();
    const text = new TextDecoder().decode(first.value);
    expect(text).toContain('"seq":2');
    expect(text).not.toContain('"seq":1,');
    expect(text).toContain("routing.resolved");

    const status = await fetch(`${baseUrl}/api/runner/status`).then((response) => response.json());
    expect(status.connected).toBe(true);
    expect(status.activeRuns).toBeGreaterThanOrEqual(1);
  });

  it("streams fresh run-status snapshots whenever a run changes", async () => {
    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/runs/events`, { signal: controller.signal });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    expect(stream.headers.get("cache-control")).toContain("no-cache");
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const readUntil = async (predicate: (text: string) => boolean, timeoutMs = 5_000) => {
      const deadline = Date.now() + timeoutMs;
      while (!predicate(buffer)) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error("Timed out waiting for a live run-status snapshot.");
        const result = await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Timed out reading the run-status stream.")), remaining);
          reader.read().then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
        });
        if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
      }
      return buffer;
    };
    try {
      const initial = await readUntil((text) => text.includes("event: runs"));
      expect(initial).toContain('"instanceId"');
      expect(initial).toContain('"revision"');
      expect(initial).toContain('"runs"');

      const created = await post("/api/runs", {
        projectId: "project-live-1",
        projectName: "Live status project",
        taskSummary: "Verify status fanout",
        findings: [],
        routingConfig: createRoutingConfig(),
        files: DEMO_FILES,
      });
      expect(created.status).toBe(201);
      const runId = created.body.run.id as string;
      const updated = await readUntil((text) => text.includes(runId));
      expect(updated).toContain(runId);
      expect(updated).toContain('"projectId":"project-live-1"');
      expect(updated).toContain('"projectName":"Live status project"');
    } finally {
      controller.abort();
      await reader.cancel().catch(() => undefined);
    }
  });

  it("pauses a queued run before creation when a locked model is unavailable", async () => {
    const result = await post("/api/runs", {
      projectName: "Tasklight", taskSummary: "Locked model unavailable", findings: [], routingConfig: createRoutingConfig(),
      availableModels: ["kimi-latest"],
    });
    expect(result.status).toBe(409);
    expect(result.body.code).toBe("ROUTING_UNRESOLVED");
    expect(result.body.error).toMatch(/locked model/i);
  });

  it("returns architecture, opt-in documentation drift, and brainstorm items from scans", async () => {
    const skipped = await post("/api/scan", { files: DEMO_FILES });
    expect(skipped.body.report.architecture.mermaid).toContain("flowchart LR");
    expect(skipped.body.report.documentationDrift.status).toBe("not_run");
    expect(skipped.body.report.brainstormItems.length).toBeGreaterThan(0);

    const selected = await post("/api/scan", { files: DEMO_FILES, runDocumentationDrift: true });
    expect(selected.status).toBe(200);
    expect(selected.body.report.documentationDrift.status).toBe("checked");
    expect(selected.body.report.documentationDrift.driftCount).toBeGreaterThan(0);
    expect(selected.body.report.brainstormItems.some((item: { stage: string }) => item.stage === "brainstorm")).toBe(true);

    const invalid = await post("/api/scan", { files: DEMO_FILES, runDocumentationDrift: "yes" });
    expect(invalid.status).toBe(400);
  });

  it("imports a local project by folder path when local import is enabled", async () => {
    const imported = await post("/api/projects/folder", { path: localProjectDir, runDocumentationDrift: true });
    expect(imported.status).toBe(200);
    expect(imported.body.name).toBe("folder-fixture");
    expect(imported.body.report.architecture.mermaid).toContain("flowchart LR");
    expect(imported.body.report.documentationDrift.findings.some((finding: { kind: string }) => finding.kind === "missing_script")).toBe(true);
    expect(imported.body.fingerprint).toMatch(/^[a-f0-9]{64}$/);

    const status = await post("/api/projects/folder/status", { path: localProjectDir });
    expect(status.status).toBe(200);
    expect(status.body.fingerprint).toBe(imported.body.fingerprint);
    expect(status.body.fileCount).toBe(2);

    const missing = await post("/api/projects/folder", { path: path.join(localProjectDir, "not-there") });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("PROJECT_IMPORT_FAILED");

    const invalid = await post("/api/projects/github", { url: "https://evil.example/acme/repo" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("PROJECT_IMPORT_FAILED");

    const invalidStatus = await post("/api/projects/github/status", { url: "https://evil.example/acme/repo" });
    expect(invalidStatus.status).toBe(400);
    expect(invalidStatus.body.code).toBe("PROJECT_IMPORT_FAILED");
  });

  it("lists workflow runs for per-project merge readiness", async () => {
    const response = await fetch(baseUrl + "/api/runs");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.runs)).toBe(true);
    expect(typeof body.revision).toBe("number");
    expect(body.runs.every((run: { status?: unknown }) => typeof run.status === "string")).toBe(true);
  });

  it("runs the full workflow through the API: interview, propose, approve, execute, drift, archive", async () => {
    const config = createRoutingConfig();
    const created = await post("/api/runs", {
      projectName: "Tasklight",
      taskSummary: "API workflow",
      findings: [],
      routingConfig: config,
      files: DEMO_FILES,
      runDocumentationDrift: true,
    });
    expect(created.status).toBe(201);
    const runId = created.body.run.id;
    expect(created.body.run.status).toBe("brainstorming");

    const overrides: Record<string, string> = {
      goal: "Fix blockers and warnings",
      scope: "All findings",
      drift: "Yes - check and fix deterministic drift",
      execute: "Apply safe fixes automatically",
      notes: "",
    };
    for (let guard = 0; guard < 12; guard += 1) {
      const detail = await fetch(`${baseUrl}/api/runs/${runId}`).then((response) => response.json());
      const brainstorm = detail.run.brainstorm;
      if (brainstorm.status === "completed") break;
      const next = brainstorm.questions.find((question: { id: string }) => !brainstorm.answers.some((answer: { questionId: string }) => answer.questionId === question.id));
      expect(next).toBeTruthy();
      const answer = next.kind === "choice" ? (overrides[next.id] ?? next.options[0]) : (overrides[next.id] ?? "");
      const answered = await post(`/api/runs/${runId}/brainstorm/answers`, { questionId: next.id, answer });
      expect(answered.status).toBe(200);
    }
    const brainstormed = await fetch(`${baseUrl}/api/runs/${runId}`).then((response) => response.json());
    expect(brainstormed.run.status).toBe("brainstormed");

    const earlyArchive = await post(`/api/runs/${runId}/archive`, {});
    expect(earlyArchive.status).toBe(409);
    expect(earlyArchive.body.code).toBe("ARCHIVE_BLOCKED");

    const proposed = await post(`/api/runs/${runId}/propose`, {});
    expect(proposed.status).toBe(200);
    const fingerprint = proposed.body.run.proposal.fingerprint;
    expect(proposed.body.run.proposal.tasks.filter((task: { kind: string }) => task.kind === "fix")).toHaveLength(5);

    const badDecision = await post(`/api/runs/${runId}/proposal/decision`, { approve: true, fingerprint: "nope" });
    expect(badDecision.status).toBe(409);
    expect(badDecision.body.code).toBe("PROPOSAL_CHANGED");
    const approved = await post(`/api/runs/${runId}/proposal/decision`, { approve: true, fingerprint });
    expect(approved.status).toBe(200);
    expect(approved.body.run.status).toBe("approved");

    const executed = await post(`/api/runs/${runId}/execute`, {});
    expect(executed.status).toBe(200);
    expect(executed.body.run.execution.verification.status).toBe("passed");
    expect(executed.body.run.execution.report.score).toBe(100);
    expect(executed.body.run.execution.applied).toHaveLength(5);
    expect(executed.body.run.execution.docChanges).toHaveLength(1);

    const drifted = await post(`/api/runs/${runId}/drift`, {});
    expect(drifted.status).toBe(200);
    expect(drifted.body.run.drift.driftCount).toBe(0);

    const archived = await post(`/api/runs/${runId}/archive`, {});
    expect(archived.status).toBe(200);
    expect(archived.body.run.status).toBe("archived");
    const types = archived.body.events.map((event: { type: string }) => event.type);
    expect(types).toEqual(expect.arrayContaining([
      "brainstorm.question", "brainstorm.answered", "brainstorm.completed", "proposal.created",
      "proposal.approved", "verification.passed", "drift.checked", "run.archived", "run.completed",
    ]));

    const missing = await fetch(`${baseUrl}/api/runs/run_missing`).then((response) => response.status);
    expect(missing).toBe(404);
  });

  it("fails Nexus capability checks closed without exposing secrets", async () => {
    const response = await fetch(`${baseUrl}/api/nexus/status`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.nexus).toMatchObject({ cliInstalled: false, explicitModelSelection: "blocked", readyForRouting: false });
    expect(body.credentials).toEqual({ apiKeyConfigured: false, keySource: null, keyHint: null });
  });

  it("stores a session Nexus key server-side and discovers every available model", async () => {
    const secret = "fw-api-test-secret-4321";
    const authorizations: Array<string | undefined> = [];
    const catalogServer = createServer((req, res) => {
      authorizations.push(req.headers.authorization);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: [
        { id: "accounts/fireworks/models/deepseek-v4p1-flash-1214", shortId: "deepseek-v4p1-flash-1214", owned_by: "fireworks" },
        { id: "accounts/fireworks/routers/kimi-latest", shortId: "kimi-latest", owned_by: "fireworks" },
        { id: "accounts/fireworks/models/qwen3-coder", displayName: "Qwen3 Coder", owned_by: "fireworks", contextLength: 262144 },
      ] }));
    });
    await new Promise<void>((resolve) => catalogServer.listen(0, "127.0.0.1", () => resolve()));
    const catalogAddress = catalogServer.address() as AddressInfo;
    vi.stubEnv("FIREWORKS_MODELS_URL", `http://127.0.0.1:${catalogAddress.port}/v1/models`);
    try {
      const saved = await post("/api/nexus/key", { apiKey: secret });
      expect(saved.status).toBe(200);
      expect(authorizations).toEqual([`Bearer ${secret}`]);
      expect(saved.body.models).toHaveLength(3);
      expect(saved.body.models.filter((model: { routable: boolean }) => model.routable)).toHaveLength(2);
      expect(saved.body.credentials).toEqual({ apiKeyConfigured: true, keySource: "settings", keyHint: "••••••••4321" });
      expect(JSON.stringify(saved.body)).not.toContain(secret);

      const status = await fetch(`${baseUrl}/api/nexus/status`).then((response) => response.json());
      expect(status.credentials.apiKeyConfigured).toBe(true);
      expect(JSON.stringify(status)).not.toContain(secret);

      const refreshed = await post("/api/nexus/models", {});
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.models).toHaveLength(3);
      expect(authorizations).toHaveLength(2);

      const cleared = await fetch(`${baseUrl}/api/nexus/key`, { method: "DELETE" });
      expect(cleared.status).toBe(200);
      expect((await cleared.json()).credentials).toEqual({ apiKeyConfigured: false, keySource: null, keyHint: null });

      const missing = await post("/api/nexus/models", {});
      expect(missing.status).toBe(409);
      expect(missing.body.code).toBe("NEXUS_KEY_REQUIRED");

      const invalid = await post("/api/nexus/key", { apiKey: "short" });
      expect(invalid.status).toBe(400);
    } finally {
      vi.stubEnv("FIREWORKS_MODELS_URL", "");
      await new Promise<void>((resolve) => catalogServer.close(() => resolve()));
    }
  });
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { chromium } from "playwright-core";
import path from "node:path";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DEMO_FILES } from "../../dist-server/engine/demo.js";

const ROOT = new URL("../..", import.meta.url).pathname;
const PORT = 47890 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;

async function axeScan(page, label) {
  await page.waitForTimeout(900);
  await page.addScriptTag({ path: path.join(ROOT, "node_modules/axe-core/axe.min.js") });
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map((violation) => ({ id: violation.id, impact: violation.impact, details: violation.nodes.map((node) => ({ target: node.target.join(" "), summary: node.any[0]?.data ?? node.any[0]?.message })) })));
  assert.deepEqual(violations, [], `Accessibility violations on ${label}: ${JSON.stringify(violations)}`);
}

async function waitForHealth(url, timeoutMs = 20_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url + "/api/health");
      if (response.ok) return;
    } catch { /* retry */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The test server did not become healthy.");
}

async function withBrowser(pageTest) {
  const server = spawn(process.execPath, ["dist-server/index.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: "production", FIREWORKS_API_KEY: "", NEXUS_API_KEY: "", LAUNCHCHECK_ALLOW_LOCAL_IMPORT: "1", NEXUS_BIN: "/definitely/not/a/nexus-binary" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLogs = "";
  server.stdout.on("data", (data) => { serverLogs += data; });
  server.stderr.on("data", (data) => { serverLogs += data; });
  let browser;
  try {
    await waitForHealth(BASE);
    browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const consoleErrors = [];
    page.on("pageerror", (error) => consoleErrors.push(String(error)));
    await pageTest(page);
    assert.deepEqual(consoleErrors, []);
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
    if (server.exitCode === null) await new Promise((resolve) => server.once("exit", resolve));
  }
  return serverLogs;
}

async function waitForDemo(page) {
  await page.locator(".architecture-card").waitFor();
  await page.locator(".mermaid-output svg").waitFor({ timeout: 30_000 });
}

async function enterDemo(page) {
  await page.locator(".landing").waitFor();
  await page.getByRole("button", { name: "Try app", exact: true }).click();
  await waitForDemo(page);
}

async function addFolderProject(page, directory) {
  await page.getByRole("button", { name: /Connect new project/i }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByLabel("Local project folder").fill(directory);
  await dialog.getByRole("button", { name: /Scan folder/i }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".architecture-card").waitFor();
  await page.locator(".mermaid-output svg").waitFor({ timeout: 15_000 });
}

async function writeDemoFixture(directory) {
  for (const [file, content] of Object.entries(DEMO_FILES)) {
    const target = path.join(directory, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

test("desktop project overview, Find and Fix, AI fallback, fixes, downloads, and restore", { timeout: 60_000 }, async () => {
  await withBrowser(async (page) => {
    await page.goto(BASE);
    await page.locator(".landing").waitFor();
    assert.match(await page.title(), /Spec Screen/);
    assert.match(await page.locator(".landing").textContent(), /Spec Screen/);
    assert.match(await page.locator(".sidebar-brand").textContent(), /Spec Screen/);
    assert.match(await page.locator(".landing").textContent(), /Try app/);
    await axeScan(page, "Spec Screen landing");
    await page.getByRole("button", { name: "Try app", exact: true }).click();
    await waitForDemo(page);
    assert.match(await page.locator(".project-sidebar").textContent(), /CONNECTED PROJECTS/);
    assert.match(await page.locator(".project-sidebar").textContent(), /Connected/);
    assert.match(await page.locator(".project-sidebar").textContent(), /DEMO/);
    assert.equal(await page.locator(".sidebar-project-delete").count(), 0, "project rows must not expose a delete button");
    assert.equal(await page.locator(".matrix-node").count(), 6, "the overview should open with a circle-surrounded-by-circles matrix");
    const matrixText = await page.locator(".circle-matrix").textContent();
    assert.match(matrixText, /Scan findings/);
    assert.match(matrixText, /Drift/);
    assert.match(matrixText, /Brainstorm/);
    assert.match(matrixText, /Proposals/);
    assert.match(matrixText, /Merge pending/);
    assert.match(matrixText, /Archived/);
    const dashboardText = await page.locator(".overview-dashboard").textContent();
    assert.match(dashboardText, /Tasklight/);
    assert.match(dashboardText, /A small React \+ Express task board/);
    assert.match(dashboardText, /Snapshot/);
    assert.doesNotMatch(dashboardText, /Project tasks|Run scan again|Open settings|Open work|Demonstration project/);
    assert.equal(await page.getByRole("tab", { name: "Find and Fix" }).count(), 1);
    const dashboardBox = await page.locator(".overview-dashboard").boundingBox();
    const architectureBox = await page.locator(".architecture-card").boundingBox();
    assert.ok(dashboardBox && architectureBox && dashboardBox.y < architectureBox.y, "the circle matrix should appear before the architecture diagram");
    assert.ok(dashboardBox.height < 360, `the horizontally stacked overview dashboard should stay compact, received ${dashboardBox.height}px`);

    const rerunResponse = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Scan project again" }).click();
    assert.equal((await rerunResponse).status(), 200);
    await page.locator(".toast", { hasText: /Scan complete/i }).waitFor();

    await page.getByRole("button", { name: "Open pending proposals" }).click();
    assert.equal(await page.getByRole("tab", { name: "Workflow" }).getAttribute("aria-selected"), "true");
    await page.locator(".kanban-column.is-focused", { hasText: "Proposals" }).waitFor();
    await page.getByRole("tab", { name: "Overview" }).click();

    await page.getByRole("button", { name: "Collapse project sidebar" }).click();
    assert.match(await page.locator(".project-app").getAttribute("class"), /is-sidebar-collapsed/);
    await page.getByRole("button", { name: "Expand project sidebar" }).click();
    assert.doesNotMatch(await page.locator(".project-app").getAttribute("class"), /is-sidebar-collapsed/);

    await page.locator(".sidebar-brand").click();
    await assert.doesNotReject(() => page.getByRole("button", { name: "Try app", exact: true }).waitFor());
    await axeScan(page, "landing");
    await page.getByRole("button", { name: "Try app", exact: true }).click();
    await waitForDemo(page);

    assert.equal(await page.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected"), "true");
    const diagram = await page.locator(".mermaid-output svg").textContent();
    assert.match(diagram, /GET \/healthz/);
    assert.match(diagram, /POST \/api\/tasks/);
    assert.match(diagram, /Render web service/);
    assert.match(await page.locator(".overview-dashboard").textContent(), /Tasklight/);
    assert.doesNotMatch(await page.locator(".overview-dashboard").textContent(), /Missing start script|Open work|Project tasks/);
    await axeScan(page, "project overview with Mermaid architecture");

    await page.getByRole("tab", { name: "Find and Fix" }).click();
    await page.locator(".verdict-card").waitFor();
    await axeScan(page, "initial Find and Fix");
    const initial = await page.locator(".verdict-card").textContent();
    assert.match(initial, /27/);
    assert.match(initial, /NOT READY/);
    assert.match(initial, /4 blockers/);

    await page.getByRole("button", { name: /Generate launch brief/i }).click();
    await page.locator(".fallback-notice").waitFor();
    const fallback = await page.locator(".brief-content").textContent();
    assert.match(fallback, /AI key is not configured/i);
    assert.match(fallback, /4 blockers/i);

    await page.getByRole("button", { name: /Apply 5 safe fixes/i }).click();
    await page.locator(".verdict-card", { hasText: /5 changes applied. Runtime verification pending/i }).waitFor();
    const fixed = await page.locator(".verdict-card").textContent();
    assert.match(fixed, /100/);
    assert.match(fixed, /STATIC CHECKS PASSED/);
    assert.match(fixed, /8\s*passed/);
    assert.match(await page.locator(".diff-code").textContent(), /process.env.PORT || 3000/);
    const verification = page.getByRole("region", { name: "Verification incomplete" });
    assert.match(await verification.textContent(), /0 verified fixes/);
    assert.equal(await verification.getByText("Not run", { exact: true }).count(), 4);
    await axeScan(page, "patched Find and Fix with pending verification");

    const [verificationDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Download verification report/i }).click(),
    ]);
    const receipt = JSON.parse(await readFile(await verificationDownload.path(), "utf8"));
    assert.equal(receipt.canClaimFixed, false);
    assert.equal(receipt.canArchive, false);
    assert.match(receipt.bundleId, /^[a-f0-9]{64}$/);

    const [zipDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Download project bundle/i }).click(),
    ]);
    assert.match(zipDownload.suggestedFilename(), /^tasklight-patched.zip$/);

    const [patchDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.locator(".patch-head").getByRole("button", { name: /Download patch/i }).click(),
    ]);
    assert.match(patchDownload.suggestedFilename(), /^tasklight-launchcheck.patch$/);

    await page.getByRole("button", { name: /Restore original/i }).click();
    await page.locator(".verdict-card", { hasText: /4 blockers/i }).waitFor();
    assert.match(await page.locator(".verdict-card").textContent(), /27/);
    assert.equal(await page.locator(".verification-panel").count(), 0);
  });
});

test("overview runs preflight, drift, and brainstorm checks; settings owns routing and queue", { timeout: 60_000 }, async () => {
  await withBrowser(async (page) => {
    await page.goto(BASE);
    await enterDemo(page);

    assert.equal(await page.locator(".routing-table").isVisible(), false, "routing settings must stay out of the overview");
    assert.equal(await page.locator(".verdict-card").isVisible(), false, "Find and Fix must be its own tab");

    const preflightBox = page.getByRole("checkbox", { name: "Run deployment preflight" });
    assert.equal(await preflightBox.isChecked(), true, "the demonstration project starts with preflight enabled");
    await page.locator(".overview-result-block", { hasText: "Deployment preflight result" }).waitFor();
    assert.match(await page.locator(".overview-result-block", { hasText: "Deployment preflight result" }).textContent(), /Issues found|Production network configuration/);
    const offPreflight = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await preflightBox.uncheck();
    assert.equal((await (await offPreflight).json()).report.deploymentPreflight.status, "not_run");
    const preflightResponse = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await preflightBox.check();
    const scanned = await (await preflightResponse).json();
    assert.equal(scanned.report.deploymentPreflight.status, "failed");
    await page.locator(".overview-result-block", { hasText: "Deployment preflight result" }).waitFor();

    const driftBox = page.getByRole("checkbox", { name: "Run documentation drift check" });
    assert.equal(await driftBox.isChecked(), true, "the demonstration project starts with drift enabled");
    await page.locator(".drift-list").waitFor();
    assert.equal(await page.locator(".drift-list li").count(), 3);
    assert.match(await page.locator(".drift-list").textContent(), /Implemented route is undocumented/);
    const offDrift = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await driftBox.uncheck();
    assert.equal((await (await offDrift).json()).report.documentationDrift.status, "not_run");
    const driftResponse = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await driftBox.check();
    const drift = await (await driftResponse).json();
    assert.equal(drift.report.documentationDrift.status, "checked");

    const brainstormBox = page.getByRole("checkbox", { name: "Show brainstormed items" });
    assert.equal(await brainstormBox.isChecked(), true, "the demonstration project starts with brainstorm items visible");
    await brainstormBox.uncheck();
    assert.equal(await page.locator(".brainstorm-block").count(), 0);
    await brainstormBox.check();
    await page.locator(".brainstorm-block").waitFor();
    const brainstormCount = await page.locator(".brainstorm-item").count();
    assert.ok(brainstormCount >= 5, `expected brainstorm items, received ${brainstormCount}`);
    assert.match(await page.locator(".brainstorm-block").textContent(), /Brainstorm/);
    assert.match(await page.locator(".brainstorm-block").textContent(), /Proposals/);
    await axeScan(page, "overview checks and brainstorm");

    await page.getByRole("tab", { name: "Settings" }).click();
    await page.locator(".routing-table").waitFor();
    await page.locator(".openspec-panel-state.is-ok").waitFor();
    const openspecPanel = await page.locator(".openspec-panel").textContent();
    assert.match(openspecPanel, /Fission-AI OpenSpec/);
    assert.match(openspecPanel, /2\.4\.1/);
    assert.match(openspecPanel, /explore → Brainstorm/);
    assert.match(openspecPanel, /apply → Execute/);
    assert.match(openspecPanel, /change\.apply\.completed/);
    assert.match(openspecPanel, /change\.archive\.before/);
    assert.equal(await page.locator(".overview-check-grid").isVisible(), false, "overview checks must stay out of settings");
    await page.getByLabel("Execute mode", { exact: true }).selectOption("smart");
    assert.equal(await page.getByLabel("Execute fallback", { exact: true }).inputValue(), "deepseek-v4p1-flash-1214");
    assert.equal(await page.locator(".routing-table tbody tr").count(), 5);
    const routingText = await page.locator(".routing-table").textContent();
    assert.match(routingText, /Brainstorm/);
    assert.match(routingText, /Propose/);
    assert.match(routingText, /Execute/);
    assert.match(routingText, /Archive/);
    assert.match(routingText, /Drift/);

    const requestPromise = page.waitForRequest((request) => request.url().endsWith("/api/runs") && request.method() === "POST");
    const responsePromise = page.waitForResponse((response) => response.url().endsWith("/api/runs") && response.request().method() === "POST");
    await page.getByRole("button", { name: /Start brainstorm run/i }).click();
    const [request, response] = await Promise.all([requestPromise, responsePromise]);
    assert.equal(response.status(), 201);
    const sent = request.postDataJSON();
    assert.equal("files" in sent, true, "the in-process workflow runner receives the bundle for its Execute stage");
    assert.equal(sent.routingConfig.stages.execute.mode, "smart");
    const created = await response.json();
    assert.deepEqual(created.events.slice(0, 2).map((event) => event.type), ["run.queued", "routing.resolved"]);
    assert.equal(created.run.status, "brainstorming");
    await page.locator(".workflow-view").waitFor();
    await page.locator(".stream-pill.is-live").waitFor();
    assert.equal(await page.locator(".kanban-column").count(), 6);
    await page.locator(".run-timeline", { hasText: "Workflow runner started" }).waitFor();
    await page.locator(".run-timeline", { hasText: "Brainstorm question" }).waitFor();
    await page.locator(".interview-question", { hasText: "What should this run accomplish?" }).waitFor();
    await axeScan(page, "workflow brainstorm interview");

    await page.getByRole("tab", { name: "Analytics" }).click();
    await page.locator(".analytics-view").waitFor();
    assert.equal(await page.locator(".metric-card").count(), 4);
    assert.match(await page.locator(".analytics-view").textContent(), /Documentation drift/);
    assert.match(await page.locator(".analytics-view").textContent(), /Every connected project/);
    assert.match(await page.locator(".analytics-view").textContent(), /All scan findings for/);
    assert.ok(await page.locator(".analytics-project-card").count() >= 1);
    await axeScan(page, "analytics and metrics");
  });
});

test("settings connects a Nexus key, opens all available models on the right, and keeps manual efficient routing", { timeout: 60_000 }, async () => {
  await withBrowser(async (page) => {
    const secret = "fw-e2e-session-secret-7788";
    let connected = false;
    const nexusStatus = () => ({
      nexus: {
        checkedAt: "2026-12-21T00:00:00.000Z", cliInstalled: false, cliVersion: null, signedIn: false,
        modelAccessChecked: false, blockedModels: [], explicitModelSelection: "blocked", readyForRouting: false,
        approvedModels: [
          { id: "kimi-latest", label: "Kimi K3.1 Pro", available: false },
          { id: "deepseek-v4p1-flash-1214", label: "DeepSeek V4.1 Flash", available: false },
        ],
        note: "Nexus CLI was not found on this machine.",
      },
      credentials: connected
        ? { apiKeyConfigured: true, keySource: "settings", keyHint: "••••••••7788" }
        : { apiKeyConfigured: false, keySource: null, keyHint: null },
    });
    await page.route("**/api/nexus/status", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(nexusStatus()) });
    });
    await page.route("**/api/nexus/key", async (route) => {
      const request = route.request();
      if (request.method() === "DELETE") {
        connected = false;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ credentials: nexusStatus().credentials }) });
        return;
      }
      const body = request.postDataJSON();
      assert.equal(body.apiKey, secret);
      connected = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          discoveredAt: "2026-12-21T00:00:00.000Z",
          credentials: { apiKeyConfigured: true, keySource: "settings", keyHint: "••••••••7788" },
          models: [
            { id: "accounts/fireworks/models/deepseek-v4p1-flash-1214", routingId: "deepseek-v4p1-flash-1214", label: "DeepSeek V4.1 Flash", vendor: "DeepSeek", note: "Standard · fast triage", available: true, routable: true, contextLength: 131072 },
            { id: "accounts/fireworks/routers/kimi-latest", routingId: "kimi-latest", label: "Kimi K3.1 Pro", vendor: "Moonshot AI", note: "Standard · balanced depth", available: true, routable: true, contextLength: 262144 },
            { id: "accounts/fireworks/models/qwen3-coder", routingId: null, label: "Qwen3 Coder", vendor: "fireworks", note: "Coding model", available: true, routable: false, contextLength: 262144 },
          ],
        }),
      });
    });

    await page.goto(BASE);
    await enterDemo(page);
    await page.getByRole("tab", { name: "Settings" }).click();
    await page.locator(".nexus-setup-panel").waitFor();
    assert.match(await page.locator(".nexus-setup-panel").textContent(), /Nexus API key/i);
    assert.equal(await page.getByRole("button", { name: /Play · Models: discover/i }).isDisabled(), true);

    await page.getByLabel("Nexus API key", { exact: true }).fill(secret);
    await page.getByRole("button", { name: /Play · Models: discover/i }).click();
    await page.locator(".model-drawer").waitFor();
    await page.locator(".model-card").first().waitFor();
    assert.equal(await page.locator(".model-card").count(), 3);
    assert.match(await page.locator(".model-drawer").textContent(), /Qwen3 Coder/);
    const drawerBox = await page.locator(".model-drawer").boundingBox();
    assert.ok(drawerBox && drawerBox.x > 700, "the available-model drawer opens on the right side");
    assert.equal(await page.evaluate((value) => Object.values(window.localStorage).some((item) => item.includes(value)), secret), false, "the raw Nexus key must not be stored in browser storage");
    assert.match(await page.locator(".nexus-key-status").textContent(), /••••••••7788/);
    assert.doesNotMatch(await page.locator(".nexus-setup-panel").textContent(), /fw-e2e-session-secret-7788/);
    await axeScan(page, "Nexus model drawer");
    await page.locator(".model-drawer-close").click();
    await page.locator(".model-drawer").waitFor({ state: "detached" });

    await page.getByRole("button", { name: "Balanced", exact: true }).click();
    await page.getByRole("button", { name: /Use manual efficient routing/i }).click();
    await page.locator(".manual-active-badge").waitFor();
    await page.getByRole("radio", { name: "Drex decision model API", exact: true }).check();
    assert.equal(await page.getByRole("radio", { name: "Drex decision model API", exact: true }).isChecked(), true);
    assert.match(await page.locator(".decision-api-chip").textContent(), /Drex/);
    await axeScan(page, "Nexus routing settings");
  });
});

test("workspace stays rendered when an older routing catalog omits decision APIs", { timeout: 60_000 }, async () => {
  await withBrowser(async (page) => {
    await page.route("**/api/routing", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      delete body.decisionApis;
      await route.fulfill({ response, json: body });
    });

    await page.goto(BASE);
    await page.locator(".landing").waitFor();
    await page.getByRole("button", { name: "Try app", exact: true }).click();
    await waitForDemo(page);
    await page.getByRole("tab", { name: "Settings" }).click();
    await page.locator(".nexus-setup-panel").waitFor();
    await page.locator(".routing-table").waitFor();
    assert.equal(await page.getByRole("radio", { name: "Jev decision model API", exact: true }).isVisible(), true);
    assert.equal(await page.getByRole("radio", { name: "Drex decision model API", exact: true }).isVisible(), true);
    assert.match(await page.locator(".decision-api-chip").textContent(), /Jev/);
  });
});

test("sidebar adds a folder project and switches between projects", { timeout: 60_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "spec-screen-folder-"));
  await writeDemoFixture(directory);
  try {
    await withBrowser(async (page) => {
      await page.goto(BASE);
      await enterDemo(page);
      assert.equal(await page.locator(".sidebar-project").count(), 1);

      await page.route("**/api/projects/github", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ kind: "profile", owner: "acme", repos: [
            { fullName: "acme/tasklight", name: "tasklight", description: "Task board", defaultBranch: "main", htmlUrl: "https://github.com/acme/tasklight", updatedAt: "2026-12-20T00:00:00Z", fork: false },
          ] }),
        });
      });
      await page.getByRole("button", { name: /Connect new project/i }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await axeScan(page, "add project modal");
      await dialog.getByRole("tab", { name: /GitHub repo/i }).click();
      await dialog.getByLabel("Public GitHub repository or profile").fill("https://github.com/acme");
      await dialog.getByRole("button", { name: /Import or find repos/i }).click();
      await dialog.locator(".profile-repo-list button", { hasText: "acme/tasklight" }).waitFor();
      await dialog.getByRole("tab", { name: /Folder path/i }).click();
      await dialog.getByLabel("Local project folder").fill(directory);
      await dialog.getByRole("button", { name: /Scan folder/i }).click();
      await dialog.waitFor({ state: "hidden" });
      await page.locator(".mermaid-output svg").waitFor({ timeout: 15_000 });

      assert.equal(await page.locator(".sidebar-project").count(), 2);
      await page.locator(".overview-view .overview-snapshot em").waitFor();
      assert.match(await page.locator(".overview-view .overview-snapshot").textContent(), /Live/);
      assert.match(await page.locator(".topbar-project strong").textContent(), /tasklight-demo/);
      await page.getByRole("button", { name: /Connect new project/i }).click();
      const duplicateDialog = page.getByRole("dialog");
      await duplicateDialog.waitFor();
      assert.match(await duplicateDialog.textContent(), /NEW CONNECTION/);
      assert.match(await duplicateDialog.textContent(), /2 already connected/);
      assert.match(await duplicateDialog.textContent(), /Open connected demo/);
      await duplicateDialog.getByLabel("Local project folder").fill(directory);
      await duplicateDialog.getByRole("button", { name: /Scan folder/i }).click();
      await duplicateDialog.waitFor({ state: "hidden" });
      assert.equal(await page.locator(".sidebar-project").count(), 2, "reconnecting the same folder must not duplicate the project");
      assert.match(await page.locator(".toast").textContent(), /already connected/i);
      assert.match(await page.locator(".topbar-project strong").textContent(), /tasklight-demo/);
      assert.match(await page.locator(".overview-view").textContent(), /Local folder/);
      await page.locator(".sidebar-project").filter({ has: page.locator(".demo-chip") }).locator(".sidebar-project-main").click();
      await page.locator(".overview-view", { hasText: "Tasklight" }).waitFor();
      assert.equal(await page.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected"), "true");
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("self-connected spec-screen project gets a distinct alias and supports renaming", { timeout: 60_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "spec-screen-alias-"));
  await writeFile(path.join(directory, "package.json"), JSON.stringify({ name: "spec-screen", scripts: { start: "node server.js" } }));
  await writeFile(path.join(directory, "server.js"), "const express = require('express'); const app = express(); app.listen(process.env.PORT || 3000, '0.0.0.0');\n");
  try {
    await withBrowser(async (page) => {
      await page.addInitScript((detail) => {
        if (!window.localStorage.getItem("launchcheck:projects")) {
          window.localStorage.setItem("launchcheck:projects", JSON.stringify([{ kind: "folder", detail }]));
        }
      }, directory);
      await page.goto(BASE);
      await page.locator(".sidebar-project").first().waitFor({ timeout: 20_000 });
      const sidebarList = page.locator(".sidebar-project-list");
      assert.match(await sidebarList.textContent(), /Pulseboard/);
      assert.doesNotMatch(await sidebarList.textContent(), /spec-screen/i);

      await page.locator(".sidebar-project-main").first().click();
      await page.getByRole("tab", { name: "Settings", exact: true }).click();
      await page.locator("#settings-project-title", { hasText: "Pulseboard" }).waitFor();
      await page.getByRole("button", { name: "Rename Pulseboard", exact: true }).click();
      await page.getByLabel("Project display name", { exact: true }).fill("Nebula Notes");
      await page.getByRole("button", { name: "Save project name", exact: true }).click();
      assert.match(await sidebarList.textContent(), /Nebula Notes/);
      assert.doesNotMatch(await sidebarList.textContent(), /Pulseboard/);
      await page.waitForFunction(() => JSON.parse(window.localStorage.getItem("launchcheck:projects") || "[]").some((item) => item.displayName === "Nebula Notes"));

      await page.reload();
      await page.locator(".sidebar-project").first().waitFor({ timeout: 20_000 });
      assert.match(await page.locator(".sidebar-project-list").textContent(), /Nebula Notes/);
      assert.doesNotMatch(await page.locator(".sidebar-project-list").textContent(), /spec-screen|Pulseboard/i);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a live folder project blinks green and refreshes when edited", { timeout: 75_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "spec-screen-live-folder-"));
  await writeDemoFixture(directory);
  try {
    await withBrowser(async (page) => {
      await page.goto(BASE);
      await enterDemo(page);
      await addFolderProject(page, directory);
      await page.locator(".overview-view .overview-snapshot em").waitFor();
      assert.match(await page.locator(".overview-view .overview-snapshot").textContent(), /Live/);
      await page.locator(".architecture-card.is-live .architecture-source.is-live").waitFor();
      assert.match(await page.locator(".architecture-card.is-live .architecture-source").textContent(), /Live data flow/);
      const flowAnimation = await page.locator(".architecture-card.is-live .mermaid-output svg .edge path:not(.marker)").first().evaluate((element) => getComputedStyle(element).animationName);
      assert.equal(flowAnimation, "dataFlow", "live architecture edges should animate data flow");
      const scanCard = page.locator(".matrix-node", { hasText: "Scan findings" });
      assert.match(await scanCard.textContent(), /5/);
      const initialGeneratedAt = await page.locator(".architecture-card").getAttribute("data-architecture-generated-at");

      const packagePath = path.join(directory, "package.json");
      const pkg = JSON.parse(await readFile(packagePath, "utf8"));
      pkg.scripts.start = "node server/index.js";
      await writeFile(packagePath, JSON.stringify(pkg, null, 2));
      const serverPath = path.join(directory, "server", "index.js");
      const serverSource = await readFile(serverPath, "utf8");
      await writeFile(serverPath, serverSource.replace(
        "app.get('/healthz'",
        "app.get('/api/live-probe', (_req, res) => res.json({ ok: true }));\n\napp.get('/healthz'",
      ));

      await page.locator(".toast", { hasText: /Live edits detected/i }).waitFor({ timeout: 15_000 });
      await scanCard.filter({ hasText: /4/ }).waitFor({ timeout: 10_000 });
      assert.match(await scanCard.textContent(), /4 blockers|4/);
      await page.locator(".mermaid-output svg", { hasText: "GET /api/live-probe" }).waitFor({ timeout: 15_000 });
      const refreshedGeneratedAt = await page.locator(".architecture-card").getAttribute("data-architecture-generated-at");
      assert.ok(refreshedGeneratedAt && refreshedGeneratedAt !== initialGeneratedAt, "the architecture diagram should regenerate after a live source edit");
      assert.match(await page.locator(".architecture-freshness").textContent(), /source checked/);
      assert.match(await page.locator(".overview-view .overview-snapshot").textContent(), /Live/);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a connected GitHub repository refreshes architecture when its revision changes", { timeout: 75_000 }, async () => {
  await withBrowser(async (page) => {
    const demo = await fetch(`${BASE}/api/demo?runDeploymentPreflight=true&runDocumentationDrift=true`).then((response) => response.json());
    let revision = "a".repeat(64);
    let currentFiles = { ...demo.files };
    await page.route("**/api/projects/github**", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith("/status")) {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ fingerprint: revision, branch: "main", updatedAt: "2026-12-21T00:00:00Z" }) });
        return;
      }
      const body = request.postDataJSON();
      if (body.url !== "https://github.com/acme/live-repo") {
        await route.continue();
        return;
      }
      const scan = await fetch(`${BASE}/api/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: currentFiles, runDeploymentPreflight: true, runDocumentationDrift: true }),
      }).then((response) => response.json());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ kind: "project", name: "live-repo", description: "GitHub · acme/live-repo", files: currentFiles, report: scan.report, fingerprint: revision }),
      });
    });

    await page.goto(BASE);
    await enterDemo(page);
    await page.getByRole("button", { name: /Connect new project/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("tab", { name: /GitHub repo/i }).click();
    await dialog.getByLabel("Public GitHub repository or profile").fill("https://github.com/acme/live-repo");
    await dialog.getByRole("button", { name: /Import or find repos/i }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.locator(".architecture-card.is-live .mermaid-output svg").waitFor({ timeout: 15_000 });
    const initialGeneratedAt = await page.locator(".architecture-card").getAttribute("data-architecture-generated-at");
    assert.match(await page.locator(".topbar-project").textContent(), /Live · watching edits/);

    currentFiles = {
      ...demo.files,
      "server/index.js": demo.files["server/index.js"].replace(
        "app.get('/healthz'",
        "app.get('/api/github-live', (_req, res) => res.json({ ok: true }));\n\napp.get('/healthz'",
      ),
    };
    revision = "b".repeat(64);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.locator(".toast", { hasText: /New GitHub revision detected/i }).waitFor({ timeout: 15_000 });
    await page.locator(".mermaid-output svg", { hasText: "GET /api/github-live" }).waitFor({ timeout: 15_000 });
    const refreshedGeneratedAt = await page.locator(".architecture-card").getAttribute("data-architecture-generated-at");
    assert.ok(refreshedGeneratedAt && refreshedGeneratedAt !== initialGeneratedAt, "the architecture diagram should regenerate after a GitHub revision change");
    assert.match(await page.locator(".topbar-project").textContent(), /Live · watching edits/);
  });
});

test("mobile layout, project drawer, and Find and Fix remain usable", { timeout: 45_000 }, async () => {
  await withBrowser(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE);
    await enterDemo(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.getByRole("button", { name: /Open project sidebar/i }).click();
    assert.equal(await page.locator(".project-sidebar.is-open").isVisible(), true);
    await page.locator(".sidebar-close").click();
    await page.getByRole("tab", { name: "Find and Fix" }).click();
    await page.locator(".verdict-card").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.getByRole("button", { name: /Apply 5 safe fixes/i }).click();
    await page.locator(".verdict-card", { hasText: /5 changes applied. Runtime verification pending/i }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  });
});

test("a late repair response updates only its own project", { timeout: 60_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "spec-screen-late-fix-"));
  await writeDemoFixture(directory);
  try {
    await withBrowser(async (page) => {
      await page.goto(BASE);
      await enterDemo(page);
      await addFolderProject(page, directory);
      await page.locator(".sidebar-project").filter({ has: page.locator(".demo-chip") }).locator(".sidebar-project-main").click();
      await page.getByRole("tab", { name: "Find and Fix" }).click();
      await page.locator(".verdict-card").waitFor();

      let releaseResponse;
      let requestStarted;
      const started = new Promise((resolve) => { requestStarted = resolve; });
      const release = new Promise((resolve) => { releaseResponse = resolve; });
      await page.route("**/api/fix", async (route) => {
        const response = await route.fetch();
        requestStarted();
        await release;
        await route.fulfill({ response });
      });
      await page.getByRole("button", { name: /Apply 5 safe fixes/i }).click();
      await started;

      await page.locator(".sidebar-project").filter({ has: page.locator("strong", { hasText: /^tasklight-demo$/ }) }).locator(".sidebar-project-main").click();
      await page.locator(".topbar-project strong", { hasText: "tasklight-demo" }).waitFor();
      const finished = page.waitForResponse("**/api/fix");
      releaseResponse();
      await finished;
      await page.waitForTimeout(180);
      assert.match(await page.locator(".topbar-project strong").textContent(), /tasklight-demo/);
      await page.getByRole("tab", { name: "Find and Fix" }).click();
      await page.locator(".verdict-card", { hasText: /4 blockers/ }).waitFor();

      await page.locator(".sidebar-project").filter({ has: page.locator(".demo-chip") }).locator(".sidebar-project-main").click();
      await page.getByRole("tab", { name: "Find and Fix" }).click();
      await page.locator(".verdict-card", { hasText: /5 changes applied. Runtime verification pending/i }).waitFor();
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Find and Fix lists grouped scan items and fixes a mixed selection in one command", { timeout: 60_000 }, async () => {
  await withBrowser(async (page) => {
    await page.goto(BASE);
    await enterDemo(page);
    await page.getByRole("tab", { name: "Find and Fix" }).click();
    await page.locator(".fix-queue").waitFor();

    for (const heading of ["Scan findings", "Brainstorm", "Proposals", "Drift", "Merge pending", "Archived"]) {
      assert.equal(await page.locator(".fix-group").filter({ hasText: heading }).count(), 1, `expected the ${heading} group`);
    }

    const scanResponse = page.waitForResponse((response) => response.url().endsWith("/api/scan") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Scan and brainstorm all items" }).click();
    assert.equal((await scanResponse).status(), 200);
    await page.locator(".toast", { hasText: /Scan & brainstorm complete/i }).waitFor();
    await page.locator(".fix-group.is-drift .fix-item").first().waitFor();

    await page.locator(".fix-group.is-findings").getByRole("checkbox", { name: "Select Missing start script for the API server" }).check();
    await page.locator(".fix-group.is-drift").getByRole("checkbox", { name: "Select Implemented route is undocumented: GET /healthz" }).check();
    assert.match(await page.locator(".fix-queue-toolbar").textContent(), /2 selected/);

    const fixResponse = page.waitForResponse((response) => response.url().endsWith("/api/fix") && response.request().method() === "POST");
    await page.getByRole("button", { name: /Fix selected \(2\)/ }).click();
    const fixPayload = await (await fixResponse).json();
    assert.equal(fixPayload.applied.length, 2);
    assert.equal(fixPayload.applied.filter((item) => item.ruleId === "DOC_UPDATE").length, 1);
    await page.locator(".fix-results-list li").first().waitFor();
    assert.equal(await page.locator(".fix-results-list li").count(), 2);
    assert.match(await page.locator(".fix-results").textContent(), /Missing start script for the API server/);
    assert.match(await page.locator(".fix-results").textContent(), /Document 1 implemented endpoint/);
    assert.match(await page.locator(".verdict-card").textContent(), /3 blockers/);
    await axeScan(page, "Find and Fix after selected repair");
  });
});

test("workflow runs the brainstorm interview, propose, execute, verify, drift, and archive end to end", { timeout: 90_000 }, async () => {
  await withBrowser(async (page) => {
    await page.goto(BASE);
    await enterDemo(page);
    await page.getByRole("tab", { name: "Workflow" }).click();
    await page.locator(".workflow-view").waitFor();
    assert.deepEqual(
      await page.locator(".kanban-column-heading h2").allTextContents(),
      ["Brainstorm", "Proposals", "Execute", "Verify", "Drift", "Archived"],
      "the board should show the full OpenSpec workflow from Brainstorm to Archived",
    );
    assert.equal(await page.locator(".workflow-view").textContent().then((text) => /explore/i.test(text)), false, "the workflow UI must say Brainstorm, never Explore");
    await page.getByRole("button", { name: /Start brainstorm/i }).click();
    await page.locator(".interview-question").waitFor();
    await page.locator(".kanban-column.is-brainstorm .kanban-card", { hasText: "Brainstorm run" }).waitFor();

    await page.locator(".interview-question").getByRole("button", { name: "Fix blockers and warnings" }).click();
    await page.locator(".interview-question", { hasText: "Which findings should the proposal include?" }).waitFor();
    await page.locator(".interview-question").getByRole("button", { name: "All findings" }).click();
    await page.locator(".interview-question", { hasText: "Should documentation drift be part of this change?" }).waitFor();
    await page.locator(".interview-question").getByRole("button", { name: "Yes - check and fix deterministic drift" }).click();
    await page.locator(".interview-question", { hasText: "When Execute runs" }).waitFor();
    await page.locator(".interview-question").getByRole("button", { name: "Apply safe fixes automatically" }).click();
    await page.locator(".interview-question", { hasText: "Anything the scanner cannot see" }).waitFor();
    await page.locator(".interview-question").getByRole("button", { name: "Skip" }).click();

    await page.locator(".brainstorm-notes").waitFor();
    assert.match(await page.locator(".brainstorm-notes").textContent(), /Fix blockers and warnings/);
    assert.equal(await page.locator(".interview-transcript li").count(), 5);

    await page.getByRole("button", { name: /Create proposal/i }).click();
    await page.locator(".proposal-head").waitFor();
    await page.locator(".kanban-column.is-propose .kanban-card", { hasText: "Fix 5 findings in Tasklight" }).waitFor();
    assert.match(await page.locator(".proposal-head").textContent(), /Fix 5 findings in Tasklight/);
    assert.match(await page.locator(".proposal-task-list").textContent(), /Apply safe fix/);
    const openspecCard = page.locator(".openspec-run-card");
    await openspecCard.waitFor();
    assert.match(await openspecCard.textContent(), /Fission-AI OpenSpec 2\.4\.1/);
    assert.match(await openspecCard.textContent(), /explore → Brainstorm/);
    assert.match(await openspecCard.textContent(), /apply → Execute/);
    assert.match(await openspecCard.textContent(), /proposal: done/);
    assert.match(await openspecCard.textContent(), /OpenSpec validated 1 item/);
    await page.getByRole("button", { name: /Approve proposal/i }).click();
    await page.locator(".proposal-state.is-approved").waitFor();
    await page.locator(".kanban-column.is-execute .kanban-card", { hasText: "Fix 5 findings in Tasklight" }).waitFor();

    await page.getByRole("button", { name: /Execute approved proposal/i }).click();
    await page.locator(".execution-banner.is-passed").waitFor({ timeout: 20_000 });
    await page.locator(".kanban-column.is-verify .kanban-card", { hasText: "Fix 5 findings in Tasklight" }).waitFor();
    const verifySection = page.locator(".workflow-card", { hasText: "Static verification receipt" });
    await verifySection.waitFor();
    assert.match(await verifySection.textContent(), /04 · VERIFY/);
    assert.match(await verifySection.locator(".verification-checks").textContent(), /Supported source and configuration checks/);
    const execution = await page.locator(".execution-banner").textContent();
    assert.match(execution, /5 safe fixes applied/);
    assert.match(execution, /static score 100\/100/);
    assert.match(execution, /0 findings remain/);
    await page.locator(".openspec-run-card", { hasText: "verification.json" }).waitFor();
    assert.match(await page.locator(".openspec-run-card").textContent(), /verify-evidence/);
    assert.match(await page.locator(".openspec-run-card").textContent(), /Apply state/);
    assert.match(await page.locator(".iteration-list").textContent(), /Iteration 1 · Passed/);
    assert.match(await page.locator(".iteration-section").textContent(), /OpenSpec iterations \(1\/2\)/);
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.locator(".matrix-node", { hasText: "Merge pending" }).filter({ hasText: "1" }).waitFor({ timeout: 2_500 });
    await page.getByRole("tab", { name: "Workflow" }).click();
    await page.locator(".execution-banner.is-passed").waitFor();
    await axeScan(page, "workflow executed state");

    await page.getByRole("button", { name: /Run drift check/i }).click();
    await page.locator(".workflow-card", { hasText: "Documentation drift check" }).locator(".drift-clear").waitFor();
    await page.getByRole("button", { name: /Archive change/i }).click();
    await page.locator(".archive-record").waitFor();
    await page.locator(".kanban-column.is-archive .kanban-card", { hasText: "Fix 5 findings in Tasklight" }).waitFor();
    assert.match(await page.locator(".archive-record").textContent(), /Archived/);
    assert.match(await page.locator(".archive-record").textContent(), /Build, runtime, and browser checks were not run/);
    const archivedOpenSpec = await page.locator(".openspec-run-card").textContent();
    assert.match(archivedOpenSpec, /openspec\/changes\/archive\//);
    assert.match(archivedOpenSpec, /specs merged/);

    await page.getByRole("tab", { name: "Find and Fix" }).click();
    await page.locator(".verdict-card", { hasText: /100/ }).waitFor();
    assert.match(await page.locator(".verdict-card").textContent(), /STATIC CHECKS PASSED/);
    assert.match(await page.getByRole("region", { name: /Static verification passed/i }).textContent(), /5 fixes resolved in static rescan/);

    await page.getByRole("tab", { name: "Overview" }).click();
    await page.locator(".matrix-node", { hasText: "Archived" }).filter({ hasText: "1" }).waitFor({ timeout: 10_000 });
  });
});

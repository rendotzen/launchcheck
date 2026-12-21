// Runs ONLY our trusted, checked-in Tasklight fixture, never an uploaded project.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import test from "node:test";
import { chromium } from "playwright-core";
import { DEMO_FILES } from "../../dist-server/engine/demo.js";
import { applySafeFixes } from "../../dist-server/engine/fixer.js";

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], timeout: 90_000 });
    let output = "";
    child.stdout.on("data", (chunk) => { output = (output + chunk).slice(-8000); });
    child.stderr.on("data", (chunk) => { output = (output + chunk).slice(-8000); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(output) : reject(new Error(`${command} ${args.join(" ")} failed (${code}): ${output}`)));
  });
}

async function unusedPort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

test("the generated Tasklight repair builds and supports a real browser task journey", { timeout: 150_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "launchcheck-tasklight-"));
  let server;
  let browser;
  try {
    const result = applySafeFixes(DEMO_FILES);
    for (const [filename, contents] of Object.entries(result.files)) {
      const destination = path.join(directory, filename);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    }
    await run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], directory);
    await run("npm", ["run", "build"], directory);
    const port = await unusedPort();
    const origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["server/index.js"], {
      cwd: directory, env: { ...process.env, PORT: String(port), APP_NAME: "Tasklight verification", NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let logs = "";
    server.stdout.on("data", (data) => { logs = (logs + data).slice(-8000); });
    server.stderr.on("data", (data) => { logs = (logs + data).slice(-8000); });
    const deadline = Date.now() + 15_000;
    let healthy = false;
    while (Date.now() < deadline) {
      assert.equal(server.exitCode, null, `Server exited: ${logs}`);
      try {
        const response = await fetch(origin + "/healthz", { signal: AbortSignal.timeout(1000) });
        if (response.ok) {
          assert.deepEqual(await response.json(), { status: "ok", service: "Tasklight verification" });
          healthy = true;
          break;
        }
      } catch { /* retry startup */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(healthy, true, `Health endpoint did not respond: ${logs}`);
    const invalid = await fetch(origin + "/api/tasks", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: " " }),
    });
    assert.equal(invalid.status, 400);

    browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    const errors = [];
    const failedRequests = [];
    const responseStatuses = new Map();
    const apiOrigins = new Set();
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("response", (response) => responseStatuses.set(response.request(), response.status()));
    page.on("requestfailed", (request) => failedRequests.push({ url: request.url(), method: request.method(), status: responseStatuses.get(request), error: request.failure()?.errorText }));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/tasks") apiOrigins.add(new URL(request.url()).origin);
    });
    await page.goto(origin);
    await page.getByRole("heading", { name: "Small tasks. Clear momentum." }).waitFor();
    await page.getByText("Connect production API URL", { exact: false }).waitFor();
    await page.waitForLoadState("networkidle");
    await page.getByRole("textbox", { name: "Task title" }).fill("Verified through the browser");
    const created = page.waitForResponse((response) => response.url() === origin + "/api/tasks" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Add task" }).click();
    assert.equal((await created).status(), 201);
    await page.getByText("Verified through the browser", { exact: false }).waitFor();
    await page.waitForLoadState("networkidle");
    await page.reload();
    await page.getByText("Verified through the browser", { exact: false }).waitFor();
    await page.waitForLoadState("networkidle");
    await page.goto(origin + "/launch-board");
    await page.getByRole("heading", { name: "Small tasks. Clear momentum." }).waitFor();
    await page.getByText("Verified through the browser", { exact: false }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.deepEqual([...apiOrigins], [origin], "The built browser must call the deployed API, not localhost:3000");
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.deepEqual(errors, []);
    // Tasklight checks POST status but does not read the response body. Chromium
    // can cancel that unused body after the 201 has completed. The task's actual
    // creation and visibility after reload are asserted above; do not confuse
    // this specific cancellation with a failed API call. All other failures fail.
    assert.deepEqual(failedRequests.filter((request) => !(
      request.url === origin + "/api/tasks" && request.method === "POST" &&
      request.status === 201 && request.error === "net::ERR_ABORTED"
    )), []);
    // Developer fixture evidence must never certify another user's upload.
    assert.equal(result.verification.canClaimFixed, false);
  } finally {
    if (browser) await browser.close();
    if (server && server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill("SIGTERM");
      await exited;
    }
    await rm(directory, { recursive: true, force: true });
  }
});

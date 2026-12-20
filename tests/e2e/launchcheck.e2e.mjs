import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { chromium } from "playwright-core";
import path from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const PORT = 47890 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;

async function axeScan(page, label) {
  await page.waitForTimeout(850);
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
  const server = spawn(process.execPath, ["dist-server/index.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), NODE_ENV: "production", FIREWORKS_API_KEY: "" }, stdio: ["ignore", "pipe", "pipe"] });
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

test("desktop scan, AI fallback, safe fixes, downloads, and patch", { timeout: 45_000 }, async () => {
  await withBrowser(async (page) => {
    await page.goto(BASE);
    await assert.doesNotReject(() => page.getByRole("button", { name: /Scan the broken demo/i }).waitFor());
    await axeScan(page, "landing");
    await page.getByRole("button", { name: /Scan the broken demo/i }).click();

    await page.locator(".verdict-card").waitFor();
    await axeScan(page, "initial report");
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
    await page.locator(".verdict-card", { hasText: /All clear. 5 fixes changed the verdict/i }).waitFor();
    const fixed = await page.locator(".verdict-card").textContent();
    assert.match(fixed, /100/);
    assert.match(fixed, /READY FOR PREFLIGHT/);
    assert.match(fixed, /8\s*passed/);
    assert.match(await page.locator(".diff-code").textContent(), /process.env.PORT || 3000/);
    assert.match(await page.locator(".diff-code").textContent(), /0.0.0.0/);

    const [zipDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Download fixed bundle/i }).click(),
    ]);
    assert.match(zipDownload.suggestedFilename(), /^tasklight-fixed.zip$/);

    const [patchDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.locator(".patch-head").getByRole("button", { name: /Download patch/i }).click(),
    ]);
    assert.match(patchDownload.suggestedFilename(), /^tasklight-launchcheck.patch$/);

    await page.getByRole("button", { name: /Restore original/i }).click();
    await page.locator(".verdict-card", { hasText: /4 blockers/i }).waitFor();
    assert.match(await page.locator(".verdict-card").textContent(), /27/);
  });
});

test("mobile layout and workspace remain usable", { timeout: 30_000 }, async () => {
  await withBrowser(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.getByRole("button", { name: /Scan the broken demo/i }).click();
    await page.locator(".verdict-card").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.getByRole("button", { name: /Apply 5 safe fixes/i }).click();
    await page.locator(".verdict-card", { hasText: /All clear. 5 fixes changed the verdict/i }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  });
});

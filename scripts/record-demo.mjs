import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = new URL("..", import.meta.url).pathname;
const OUTPUT = path.resolve(ROOT, "../launchcheck-demo-screen.webm");
const TEMP = path.resolve(ROOT, "../.launchcheck-recording");
// Rehearse against the local production build by default (npm run build && PORT=8791 npm start).
// Set LAUNCHCHECK_URL to record against a deployed instance instead.
const DEMO_URL = process.env.LAUNCHCHECK_URL || "http://127.0.0.1:8791";

async function main() {
  await fs.rm(TEMP, { recursive: true, force: true });
  await fs.mkdir(TEMP, { recursive: true });
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: TEMP, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  const pause = (ms) => page.waitForTimeout(ms);

  // Landing page: the OpenSpec command center pitch.
  await page.goto(DEMO_URL, { waitUntil: "networkidle" });
  await page.locator(".landing").waitFor();
  await pause(2200);

  // Overview: circle matrix, live architecture, and the Brainstorm/Propose rings.
  await page.getByRole("button", { name: "Try app", exact: true }).click();
  await page.locator(".architecture-card").waitFor();
  await page.locator(".mermaid-output svg").waitFor({ timeout: 30_000 });
  await pause(2600);

  // Workflow: the full OpenSpec board — Brainstorm, Propose, Execute, Verify, Drift, Archived.
  await page.getByRole("tab", { name: "Workflow" }).click();
  await page.locator(".workflow-view").waitFor();
  await pause(1800);
  await page.getByRole("button", { name: "Start brainstorm", exact: true }).click();
  await page.locator(".interview-question").waitFor();
  await pause(1600);

  // Brainstorm: answer the adaptive interview.
  for (const option of [
    "Fix blockers and warnings",
    "All findings",
    "Yes - check and fix deterministic drift",
    "Apply safe fixes automatically",
    "Skip",
  ]) {
    await page.locator(".interview-question").getByRole("button", { name: option, exact: true }).click();
    await pause(1100);
  }
  await page.locator(".brainstorm-notes").waitFor();
  await pause(1800);

  // Propose: build and approve the fingerprint-bound proposal.
  await page.getByRole("button", { name: /Create proposal/i }).click();
  await page.locator(".proposal-head").waitFor();
  await pause(2200);
  await page.getByRole("button", { name: /Approve proposal/i }).click();
  await page.locator(".proposal-state.is-approved").waitFor();
  await pause(1400);

  // Execute: apply the approved deterministic changes in memory.
  await page.getByRole("button", { name: /Execute approved proposal/i }).click();
  await page.locator(".execution-banner.is-passed").waitFor({ timeout: 20_000 });
  await pause(2200);
  await page.locator(".workflow-card", { hasText: "Static verification receipt" }).scrollIntoViewIfNeeded();
  await pause(2000);

  // Drift: confirm documentation and implementation agree.
  await page.getByRole("button", { name: /Run drift check/i }).click();
  await page.locator(".workflow-card", { hasText: "Documentation drift check" }).locator(".drift-clear").waitFor();
  await pause(1600);

  // Archive: close the change with its static verification receipt.
  await page.getByRole("button", { name: /Archive change/i }).click();
  await page.locator(".archive-record").waitFor();
  await pause(2200);

  // Back to Overview: Merge pending and Archived rings are live from the run snapshot stream.
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.locator(".matrix-node", { hasText: "Archived" }).filter({ hasText: "1" }).waitFor({ timeout: 10_000 });
  await pause(2200);

  // Find and Fix: the executed change is reflected in the static report.
  await page.getByRole("tab", { name: "Find and Fix" }).click();
  await page.locator(".verdict-card", { hasText: /100/ }).waitFor();
  await pause(2200);

  await context.close();
  await browser.close();
  const recordings = (await fs.readdir(TEMP)).filter((file) => file.endsWith(".webm"));
  if (!recordings.length) throw new Error("No browser recording was produced.");
  await fs.copyFile(path.join(TEMP, recordings[0]), OUTPUT);
  await fs.rm(TEMP, { recursive: true, force: true });
  console.log(OUTPUT);
}

main().catch((error) => { console.error(error); process.exit(1); });

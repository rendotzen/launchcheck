import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = new URL("..", import.meta.url).pathname;
const OUTPUT = path.resolve(ROOT, "../launchcheck-demo-screen.webm");
const TEMP = path.resolve(ROOT, "../.launchcheck-recording");
const LIVE_URL = process.env.LAUNCHCHECK_URL || "https://launchcheck-wqvm.onrender.com";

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

  await page.goto(LIVE_URL, { waitUntil: "networkidle" });
  await pause(2200);

  await page.getByRole("button", { name: /Scan the broken demo/i }).click();
  await page.locator(".verdict-card").waitFor();
  await pause(2200);

  await page.getByRole("button", { name: /Server ignores Render's port and binds to loopback/i }).click();
  await pause(1600);
  await page.getByRole("button", { name: /Production frontend still points at localhost/i }).click();
  await pause(1800);

  await page.getByRole("button", { name: /Generate launch brief/i }).click();
  await page.locator(".brief-content").waitFor({ timeout: 25_000 });
  await pause(3200);

  await page.getByRole("button", { name: /Apply 5 safe fixes/i }).click();
  await page.locator(".verdict-card", { hasText: /All clear. 5 fixes changed the verdict/i }).waitFor();
  await pause(2600);

  await page.getByRole("tab", { name: /Passed/i }).click();
  await pause(1600);
  await page.getByRole("tab", { name: /Patch/i }).click();
  await pause(1800);
  await page.locator(".diff-code").evaluate((element) => { element.scrollTop = 360; });
  await pause(1200);
  await page.locator(".diff-code").evaluate((element) => { element.scrollTop = 0; });
  await pause(1200);

  await page.locator(".patch-head").getByRole("button", { name: /Download patch/i }).click();
  await pause(1800);
  await page.getByRole("button", { name: /Download fixed bundle/i }).click();
  await pause(1800);

  await context.close();
  await browser.close();
  const recordings = (await fs.readdir(TEMP)).filter((file) => file.endsWith(".webm"));
  if (!recordings.length) throw new Error("No browser recording was produced.");
  await fs.copyFile(path.join(TEMP, recordings[0]), OUTPUT);
  await fs.rm(TEMP, { recursive: true, force: true });
  console.log(OUTPUT);
}

main().catch((error) => { console.error(error); process.exit(1); });

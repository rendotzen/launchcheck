import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "node:process";
import { generateBrief, MODEL_LIST } from "./advisor.js";
import { DEMO_DESCRIPTION, DEMO_FILES, DEMO_NAME } from "./engine/demo.js";
import { applySafeFixes } from "./engine/fixer.js";
import { publicReport, scanFiles } from "./engine/scanner.js";
import type { FileMap } from "./engine/types.js";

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
app.use(express.json({ limit: "3mb" }));

class InputError extends Error {
  status = 400;
  code = "INVALID_BUNDLE";
}

function validateFiles(value: unknown): FileMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InputError("Send files as an object mapping paths to text contents.");
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) throw new InputError("The project bundle is empty.");
  if (entries.length > 120) throw new InputError("A bundle can contain at most 120 files.");
  let total = 0;
  const clean: FileMap = {};
  for (const [rawPath, rawContent] of entries) {
    if (typeof rawContent !== "string") throw new InputError("Every file must contain text.");
    const normalized = rawPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
    if (!normalized || normalized.length > 240 || normalized.split("/").some((part) => part === ".." || part === "") || rawPath.startsWith("/") || rawPath.includes("\0")) {
      throw new InputError("One or more file paths are invalid.");
    }
    const bytes = Buffer.byteLength(rawContent, "utf8");
    if (bytes > 320_000) throw new InputError(`${normalized} is larger than 320 KB.`);
    if (rawContent.includes("\0")) throw new InputError(`${normalized} looks like a binary file.`);
    total += bytes;
    if (total > 1_500_000) throw new InputError("The bundle is larger than 1.5 MB. Include only source and configuration files.");
    clean[normalized] = rawContent;
  }
  return clean;
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "launchcheck", aiConfigured: Boolean(process.env.FIREWORKS_API_KEY?.trim()), allowedModels: MODEL_LIST });
});

app.get("/api/demo", (_req, res) => {
  res.json({ name: DEMO_NAME, description: DEMO_DESCRIPTION, files: DEMO_FILES, report: publicReport(scanFiles(DEMO_FILES)) });
});

app.post("/api/scan", (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    res.json({ report: publicReport(scanFiles(files)), files: Object.keys(files).sort() });
  } catch (error) { next(error); }
});

app.post("/api/fix", (req, res, next) => {
  try {
    const files = validateFiles(req.body?.files);
    res.json(applySafeFixes(files));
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
  const expectedClientError = err.code === "AI_NOT_CONFIGURED" || Boolean(err.code?.startsWith("MODEL_"));
  if (status >= 500 && !expectedClientError) console.error(error);
  res.status(status).json({ error: status >= 500 && !expectedClientError ? "Unexpected server error." : err.message, code: err.code ?? "SERVER_ERROR" });
});

const port = Number(process.env.PORT) || 8787;
const host = "0.0.0.0";
if (process.env.NODE_ENV !== "test") {
  app.listen(port, host, () => {
    console.log(`LaunchCheck listening on http://${host}:${port}`);
  });
}

export default app;

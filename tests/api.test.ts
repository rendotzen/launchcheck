import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { DEMO_FILES } from "../server/engine/demo.js";

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  vi.stubEnv("FIREWORKS_API_KEY", "");
  vi.stubEnv("NODE_ENV", "test");
  const { default: app } = await import("../server/index.js");
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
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
    const body = await response.json();
    expect(body.allowedModels.map((m: { id: string }) => m.id)).toEqual(["kimi-latest", "deepseek-v4p1-flash-1214"]);
    expect(JSON.stringify(body)).not.toContain("ultrafast");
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
  });

  it("rejects traversal paths, binary content, oversized files, and oversized bundles", async () => {
    const traversal = await post("/api/scan", { files: { "../evil.txt": "x" } });
    expect(traversal.status).toBe(400);
    const binary = await post("/api/scan", { files: { "file.txt": "a\0b" } });
    expect(binary.status).toBe(400);
    const oversizedFile = await post("/api/scan", { files: { "large.js": "x".repeat(320_001) } });
    expect(oversizedFile.status).toBe(400);
    const oversizedBundle = await post("/api/scan", { files: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`f${i}.js`, "x".repeat(250_000)])) });
    expect(oversizedBundle.status).toBe(400);
  });

  it("rejects more than 120 files", async () => {
    const files = Object.fromEntries(Array.from({ length: 121 }, (_, i) => [`file-${i}.js`, "export {};"]));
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
});

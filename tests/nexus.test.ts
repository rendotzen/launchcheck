import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearSessionNexusApiKey,
  discoverNexusModels,
  getNexusCredentialStatus,
  probeNexusCapabilities,
  setSessionNexusApiKey,
} from "../server/nexus.js";

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

async function fakeNexus(status: unknown, models: unknown): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "launchcheck-nexus-"));
  directories.push(directory);
  const binary = path.join(directory, "nexus");
  const script = `#!/usr/bin/env node
const args = process.argv.slice(2).join(" ");
if (args === "status --json") { process.stdout.write(${JSON.stringify(JSON.stringify(status))}); }
else if (args === "model list --json") { process.stdout.write(${JSON.stringify(JSON.stringify(models))}); }
else { process.exitCode = 2; }
`;
  await writeFile(binary, script);
  await chmod(binary, 0o755);
  return binary;
}

describe("Nexus capability probe", () => {
  it("discards account identity and credential fields from CLI output", async () => {
    const binary = await fakeNexus({
      auth: { signedIn: true, email: "private@example.com", accountId: "secret-account", apiKey: "fw-secret" },
      environment: { cliVersion: "0.12.10", configRef: "{keychain:fireworks-api-key}" },
      perHarness: [{ id: "codex", modelAccess: { checked: true, blocked: [] } }],
    }, {
      models: [
        { id: "accounts/fireworks/routers/kimi-latest", shortId: "kimi-latest" },
        { id: "accounts/fireworks/models/deepseek-v4p1-flash-1214", shortId: "deepseek-v4p1-flash-1214" },
      ],
    });
    const result = await probeNexusCapabilities({ NEXUS_BIN: binary });
    const serialized = JSON.stringify(result);
    expect(result).toMatchObject({ cliInstalled: true, cliVersion: "0.12.10", signedIn: true, modelAccessChecked: true, explicitModelSelection: "unverified", readyForRouting: false });
    expect(result.approvedModels.every((model) => model.available)).toBe(true);
    expect(serialized).not.toContain("private@example.com");
    expect(serialized).not.toContain("secret-account");
    expect(serialized).not.toContain("fw-secret");
    expect(serialized).not.toContain("fireworks-api-key");
  });

  it("blocks routing when an approved model is missing or account access is blocked", async () => {
    const binary = await fakeNexus({
      auth: { signedIn: true },
      environment: { cliVersion: "0.12.10" },
      perHarness: [{ id: "codex", modelAccess: { checked: true, blocked: ["kimi-latest"] } }],
    }, { models: [{ id: "kimi-latest", shortId: "kimi-latest" }] });
    const result = await probeNexusCapabilities({ NEXUS_BIN: binary });
    expect(result.explicitModelSelection).toBe("blocked");
    expect(result.readyForRouting).toBe(false);
    expect(result.approvedModels.find((model) => model.id === "deepseek-v4p1-flash-1214")?.available).toBe(false);
  });

  it("fails closed when the CLI is unavailable", async () => {
    const result = await probeNexusCapabilities({ NEXUS_BIN: "/definitely/not/a/nexus-binary" });
    expect(result).toMatchObject({ cliInstalled: false, signedIn: false, explicitModelSelection: "blocked", readyForRouting: false });
    expect(result.approvedModels.every((model) => !model.available)).toBe(true);
  });
});

async function withCatalogServer(statusCode: number, payload: unknown, run: (url: string, requests: Array<{ authorization?: string }>) => Promise<void>) {
  const requests: Array<{ authorization?: string }> = [];
  const server: Server = createServer((req, res) => {
    requests.push({ authorization: req.headers.authorization });
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(payload));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${address.port}/v1/models`, requests);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Nexus model discovery", () => {
  afterEach(() => clearSessionNexusApiKey());

  it("lists every available model while marking only standard allowlisted models as routable", async () => {
    const secret = "fw-test-secret-123456";
    await withCatalogServer(200, {
      data: [
        { id: "accounts/fireworks/models/deepseek-v4p1-flash-1214", display_name: "DeepSeek V4.1 Flash", owned_by: "fireworks", context_length: 131072 },
        { id: "accounts/fireworks/routers/kimi-latest", shortId: "kimi-latest", owned_by: "fireworks" },
        { id: "accounts/fireworks/models/qwen3-coder", displayName: "Qwen3 Coder", owned_by: "fireworks", contextLength: 262144, description: "Coding model" },
      ],
    }, async (url, requests) => {
      const result = await discoverNexusModels(secret, { FIREWORKS_MODELS_URL: url });
      expect(requests).toEqual([{ authorization: `Bearer ${secret}` }]);
      expect(result.models).toHaveLength(3);
      expect(result.models.filter((model) => model.routable).map((model) => model.routingId).sort()).toEqual(["deepseek-v4p1-flash-1214", "kimi-latest"]);
      expect(result.models.find((model) => model.label === "Qwen3 Coder")).toMatchObject({ routable: false, routingId: null, vendor: "fireworks", contextLength: 262144 });
      expect(result.models.every((model) => model.available)).toBe(true);
      expect(JSON.stringify(result)).not.toContain(secret);
    });
  });

  it("maps the canonical Kimi K3.1 Pro model to the approved routing alias without admitting Ultra-fast", async () => {
    await withCatalogServer(200, {
      data: [
        { id: "accounts/fireworks/models/kimi-k3p1-pro", shortId: "kimi-k3p1-pro", display_name: "Kimi K3.1 Pro", owned_by: "fireworks" },
        { id: "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast", shortId: "kimi-k3p1-pro-ultrafast", display_name: "Kimi K3.1 Pro Ultra-fast", owned_by: "fireworks" },
      ],
    }, async (url) => {
      const result = await discoverNexusModels("fw-test-secret-123456", { FIREWORKS_MODELS_URL: url });
      expect(result.models.find((model) => model.id === "accounts/fireworks/models/kimi-k3p1-pro")).toMatchObject({
        routingId: "kimi-latest", routable: true, label: "Kimi K3.1 Pro",
      });
      expect(result.models.find((model) => model.id === "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast")).toMatchObject({
        routingId: null, routable: false,
      });
    });
  });

  it("rejects an invalid key without exposing it", async () => {
    const secret = "fw-invalid-secret-9999";
    await withCatalogServer(401, { error: "Unauthorized" }, async (url) => {
      await expect(discoverNexusModels(secret, { FIREWORKS_MODELS_URL: url })).rejects.toMatchObject({ status: 401, code: "NEXUS_KEY_REJECTED" });
    });
  });

  it("keeps session keys server-side and returns only a masked hint", () => {
    const secret = "fw-session-secret-9876";
    setSessionNexusApiKey(secret);
    const status = getNexusCredentialStatus({});
    expect(status).toEqual({ apiKeyConfigured: true, keySource: "settings", keyHint: "••••••••9876" });
    expect(JSON.stringify(status)).not.toContain(secret);
    clearSessionNexusApiKey();
    expect(getNexusCredentialStatus({})).toEqual({ apiKeyConfigured: false, keySource: null, keyHint: null });
  });
});

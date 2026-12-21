import { execFile } from "node:child_process";
import { ALLOWED_MODEL_IDS, ALLOWED_MODELS } from "./models.js";

export type ExplicitSelectionCapability = "supported" | "blocked" | "unverified";

export interface NexusCapabilities {
  checkedAt: string;
  cliInstalled: boolean;
  cliVersion: string | null;
  signedIn: boolean;
  modelAccessChecked: boolean;
  blockedModels: string[];
  approvedModels: Array<{ id: string; label: string; available: boolean }>;
  explicitModelSelection: ExplicitSelectionCapability;
  readyForRouting: boolean;
  note: string;
}

export type NexusKeySource = "settings" | "environment";

export interface NexusCredentialStatus {
  apiKeyConfigured: boolean;
  keySource: NexusKeySource | null;
  /** Masked hint only. The raw key is never returned to the browser. */
  keyHint: string | null;
}

export interface NexusAvailableModel {
  id: string;
  /** Canonical routing-policy ID when this model is on the standard allowlist. */
  routingId: string | null;
  label: string;
  vendor: string;
  note: string;
  available: true;
  /** True only for standard models accepted by the stage-routing allowlist. */
  routable: boolean;
  contextLength: number | null;
}

export interface NexusModelDiscovery {
  models: NexusAvailableModel[];
  discoveredAt: string;
  credentials: NexusCredentialStatus;
}

interface CommandResult {
  ok: boolean;
  stdout: string;
  missing: boolean;
}

function runNexus(binary: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(binary, args, {
      timeout: 3_000,
      maxBuffer: 2_000_000,
      env: { ...process.env },
    }, (error, stdout) => {
      if (!error) {
        resolve({ ok: true, stdout: String(stdout), missing: false });
        return;
      }
      const code = (error as NodeJS.ErrnoException).code;
      resolve({ ok: false, stdout: String(stdout ?? ""), missing: code === "ENOENT" });
    });
  });
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Read only the capability fields Spec Screen needs. Account IDs, email
 * addresses, API keys, and credential paths are intentionally discarded.
 */
export async function probeNexusCapabilities(env: NodeJS.ProcessEnv = process.env): Promise<NexusCapabilities> {
  const binary = env.NEXUS_BIN?.trim() || "nexus";
  const checkedAt = new Date().toISOString();
  const [statusResult, modelsResult] = await Promise.all([
    runNexus(binary, ["status", "--json"]),
    runNexus(binary, ["model", "list", "--json"]),
  ]);
  const status = statusResult.ok ? parseJson(statusResult.stdout) : null;
  const modelsPayload = modelsResult.ok ? parseJson(modelsResult.stdout) : null;
  const cliInstalled = statusResult.ok || !statusResult.missing || modelsResult.ok || !modelsResult.missing;

  if (!cliInstalled) {
    return {
      checkedAt,
      cliInstalled: false,
      cliVersion: null,
      signedIn: false,
      modelAccessChecked: false,
      blockedModels: [],
      approvedModels: ALLOWED_MODEL_IDS.map((id) => ({ id, label: ALLOWED_MODELS[id].label, available: false })),
      explicitModelSelection: "blocked",
      readyForRouting: false,
      note: "Nexus CLI was not found on this machine. Connect it in the local runner before custom routing.",
    };
  }

  const auth = status && typeof status.auth === "object" && status.auth !== null ? status.auth as Record<string, unknown> : {};
  const environment = status && typeof status.environment === "object" && status.environment !== null ? status.environment as Record<string, unknown> : {};
  const signedIn = auth.signedIn === true;
  const harnesses = status && Array.isArray(status.perHarness) ? status.perHarness : [];
  const codex = harnesses.find((item) => item && typeof item === "object" && (item as Record<string, unknown>).id === "codex") as Record<string, unknown> | undefined;
  const modelAccess = codex && typeof codex.modelAccess === "object" && codex.modelAccess !== null ? codex.modelAccess as Record<string, unknown> : {};
  const modelAccessChecked = modelAccess.checked === true;
  const blockedModels = stringArray(modelAccess.blocked).slice(0, 20);

  const listedModels = modelsPayload && Array.isArray(modelsPayload.models)
    ? modelsPayload.models.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
  const listedNames = new Set<string>();
  for (const model of listedModels) {
    if (typeof model.id === "string") listedNames.add(model.id);
    if (typeof model.shortId === "string") listedNames.add(model.shortId);
  }
  const approvedModels = ALLOWED_MODEL_IDS.map((id) => ({
    id,
    label: ALLOWED_MODELS[id].label,
    available: listedNames.has(id) || [...listedNames].some((name) => name.endsWith(`/${id}`)),
  }));

  const allApprovedAvailable = approvedModels.every((model) => model.available);
  const approvedBlocked = approvedModels.some((model) => blockedModels.includes(model.id));
  let explicitModelSelection: ExplicitSelectionCapability = "unverified";
  if (!signedIn || approvedBlocked || (modelAccessChecked && !allApprovedAvailable)) explicitModelSelection = "blocked";

  const explicitSupported = (explicitModelSelection as string) === "supported";
  const readyForRouting = signedIn && modelAccessChecked && allApprovedAvailable && !approvedBlocked && explicitSupported;
  const note = !signedIn
    ? "Nexus CLI is installed but not signed in. Custom routing cannot start until account access is confirmed."
    : explicitModelSelection === "blocked"
      ? "The connected Nexus account cannot currently access both approved models. Spec Screen will not fall back to Nexus Auto."
      : !allApprovedAvailable
        ? "The Nexus model catalog did not confirm both approved models. Refresh the catalog in the runner before routing."
        : "Nexus CLI is signed in and both approved models appear available. The runner must still confirm explicit model selection before inference.";

  return {
    checkedAt,
    cliInstalled: true,
    cliVersion: typeof environment.cliVersion === "string" ? environment.cliVersion : null,
    signedIn,
    modelAccessChecked,
    blockedModels,
    approvedModels,
    explicitModelSelection,
    readyForRouting,
    note,
  };
}

let cached: { at: number; value: NexusCapabilities } | null = null;
const CACHE_MS = 30_000;
let sessionApiKey: string | null = null;
const DEFAULT_MODELS_URL = "https://api.fireworks.ai/inference/v1/models";

export async function getNexusCapabilities(): Promise<NexusCapabilities> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value = await probeNexusCapabilities();
  cached = { at: Date.now(), value };
  return value;
}

export function resetNexusCapabilityCache(): void {
  cached = null;
}

function keyHint(apiKey: string): string {
  const cleaned = apiKey.trim();
  return cleaned.length >= 8 ? `••••••••${cleaned.slice(-4)}` : "••••••••";
}

function configuredKey(env: NodeJS.ProcessEnv): { apiKey: string; source: NexusKeySource } | null {
  if (sessionApiKey) return { apiKey: sessionApiKey, source: "settings" };
  const environmentKey = env.NEXUS_API_KEY?.trim() || env.FIREWORKS_API_KEY?.trim();
  if (environmentKey) return { apiKey: environmentKey, source: "environment" };
  return null;
}

export function getConfiguredApiKey(env: NodeJS.ProcessEnv = process.env): { apiKey: string; source: NexusKeySource } | null {
  return configuredKey(env);
}

export function getNexusCredentialStatus(env: NodeJS.ProcessEnv = process.env): NexusCredentialStatus {
  const configured = configuredKey(env);
  if (!configured) return { apiKeyConfigured: false, keySource: null, keyHint: null };
  return { apiKeyConfigured: true, keySource: configured.source, keyHint: keyHint(configured.apiKey) };
}

export function setSessionNexusApiKey(apiKey: string): void {
  sessionApiKey = apiKey.trim();
  cached = null;
}

export function clearSessionNexusApiKey(): void {
  sessionApiKey = null;
  cached = null;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function modelRows(payload: unknown): Record<string, unknown>[] {
  const root = recordValue(payload);
  if (!root) return [];
  const candidates = [root.data, root.models, root.items];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.map(recordValue).filter((item): item is Record<string, unknown> => Boolean(item));
    }
  }
  return [];
}

function modelLabelFromId(id: string): string {
  const short = id.split("/").filter(Boolean).pop() || id;
  return short
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const STANDARD_MODEL_ALIASES: Record<string, (typeof ALLOWED_MODEL_IDS)[number]> = {
  "kimi-k3p1-pro": "kimi-latest",
  "accounts/fireworks/models/kimi-k3p1-pro": "kimi-latest",
  "accounts/fireworks/routers/kimi-k3p1-pro": "kimi-latest",
};

function normalizeModel(row: Record<string, unknown>): NexusAvailableModel | null {
  const rawId = typeof row.id === "string" && row.id.trim()
    ? row.id.trim()
    : typeof row.shortId === "string" && row.shortId.trim()
      ? row.shortId.trim()
      : typeof row.name === "string" && row.name.trim()
        ? row.name.trim()
        : null;
  if (!rawId) return null;
  const shortId = typeof row.shortId === "string" && row.shortId.trim()
    ? row.shortId.trim()
    : rawId.split("/").filter(Boolean).pop() || rawId;
  const approvedId = ALLOWED_MODEL_IDS.find((id) => id === rawId || id === shortId || rawId.endsWith(`/${id}`))
    ?? STANDARD_MODEL_ALIASES[rawId]
    ?? STANDARD_MODEL_ALIASES[shortId];
  const approved = approvedId ? ALLOWED_MODELS[approvedId] : null;
  const displayName = typeof row.displayName === "string" && row.displayName.trim()
    ? row.displayName.trim()
    : typeof row.display_name === "string" && row.display_name.trim()
      ? row.display_name.trim()
      : null;
  const description = typeof row.description === "string" && row.description.trim() ? row.description.trim() : null;
  const rawVendor = typeof row.vendor === "string" && row.vendor.trim()
    ? row.vendor.trim()
    : typeof row.owned_by === "string" && row.owned_by.trim()
      ? row.owned_by.trim()
      : null;
  const rawContext = row.contextLength ?? row.context_length ?? row.context_window ?? row.max_context_length;
  const contextLength = typeof rawContext === "number" && Number.isFinite(rawContext) && rawContext > 0 ? rawContext : null;
  return {
    id: rawId,
    routingId: approvedId ?? null,
    label: approved?.label ?? displayName ?? modelLabelFromId(shortId),
    vendor: approved?.vendor ?? rawVendor ?? "Fireworks",
    note: approved?.note ?? (description ? description.slice(0, 180) : "Available in this Nexus account"),
    available: true,
    routable: Boolean(approved),
    contextLength,
  };
}

/** Normalize the model-list response shape used by Fireworks/Nexus without leaking unknown fields. */
export function normalizeNexusModels(payload: unknown): NexusAvailableModel[] {
  const seen = new Set<string>();
  const models: NexusAvailableModel[] = [];
  for (const row of modelRows(payload)) {
    const model = normalizeModel(row);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  return models.sort((left, right) => Number(right.routable) - Number(left.routable) || left.label.localeCompare(right.label));
}

/**
 * Discover every model the supplied Nexus key can list. The key is sent only
 * to the configured model-list endpoint and is never logged or returned.
 */
export async function discoverNexusModels(apiKey: string, env: NodeJS.ProcessEnv = process.env): Promise<NexusModelDiscovery> {
  const key = apiKey.trim();
  if (!key) throw Object.assign(new Error("Enter a Nexus API key before discovering models."), { status: 400, code: "NEXUS_KEY_REQUIRED" });
  const endpoint = env.FIREWORKS_MODELS_URL?.trim() || DEFAULT_MODELS_URL;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw Object.assign(new Error("Nexus model discovery could not reach the model catalog. Check your connection and try again."), {
      status: 502, code: "NEXUS_MODEL_DISCOVERY_FAILED",
    });
  }
  if (!response.ok) {
    throw Object.assign(new Error(`Nexus rejected model discovery (HTTP ${response.status}). Check the API key and account access.`), {
      status: response.status === 401 || response.status === 403 ? 401 : 502,
      code: response.status === 401 || response.status === 403 ? "NEXUS_KEY_REJECTED" : "NEXUS_MODEL_DISCOVERY_FAILED",
    });
  }
  let payload: unknown;
  try { payload = await response.json(); } catch {
    throw Object.assign(new Error("Nexus returned an unreadable model catalog."), { status: 502, code: "NEXUS_MODEL_DISCOVERY_FAILED" });
  }
  const models = normalizeNexusModels(payload);
  if (models.length === 0) {
    throw Object.assign(new Error("Nexus did not return any available models for this API key."), { status: 502, code: "NEXUS_MODEL_DISCOVERY_EMPTY" });
  }
  return { models, discoveredAt: new Date().toISOString(), credentials: getNexusCredentialStatus(env) };
}

export async function discoverNexusModelsWithConfiguredKey(env: NodeJS.ProcessEnv = process.env): Promise<NexusModelDiscovery> {
  const configured = configuredKey(env);
  if (!configured) {
    throw Object.assign(new Error("Add a Nexus API key in Settings before discovering models."), { status: 409, code: "NEXUS_KEY_REQUIRED" });
  }
  const discovered = await discoverNexusModels(configured.apiKey, env);
  return { ...discovered, credentials: getNexusCredentialStatus(env) };
}

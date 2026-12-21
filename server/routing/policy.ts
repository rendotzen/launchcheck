import {
  ALLOWED_MODEL_IDS,
  ALLOWED_MODELS,
  isAllowedModel,
  type AllowedModelId,
} from "../models.js";

export type ModelStageId = "brainstorm" | "propose" | "execute";
export type ApplicationStageId = "archive" | "drift";
export type RoutingStageId = ModelStageId | ApplicationStageId;
export type RoutingMode = "fixed" | "smart";
export type DecisionModelApi = "jev" | "drex";
export type RouteSource = "manual_lock" | "smart_decision" | "smart_fallback" | "fixed_rule";

export const DECISION_MODEL_APIS: ReadonlyArray<{ id: DecisionModelApi; label: string; description: string }> = [
  { id: "jev", label: "Jev", description: "Use the Jev decision API for Smart Routing stages." },
  { id: "drex", label: "Drex", description: "Use the Drex decision API for Smart Routing stages." },
] as const;

export function isDecisionModelApi(value: unknown): value is DecisionModelApi {
  return value === "jev" || value === "drex";
}

export interface StageDefinition {
  id: RoutingStageId;
  label: string;
  description: string;
  defaultMode: RoutingMode | "application";
  defaultModel: AllowedModelId | null;
  defaultMaxAttempts: number;
}

export const ROUTING_STAGES: readonly StageDefinition[] = [
  {
    id: "brainstorm",
    label: "Brainstorm",
    description: "Interview the user, map the affected code, and capture goals before planning.",
    defaultMode: "fixed",
    defaultModel: "kimi-latest",
    defaultMaxAttempts: 1,
  },
  {
    id: "propose",
    label: "Propose",
    description: "Turn the brainstorm into a concrete change proposal with acceptance criteria and tasks.",
    defaultMode: "fixed",
    defaultModel: "kimi-latest",
    defaultMaxAttempts: 1,
  },
  {
    id: "execute",
    label: "Execute",
    description: "Apply the approved change and record deterministic check evidence.",
    defaultMode: "fixed",
    defaultModel: "deepseek-v4p1-flash-1214",
    defaultMaxAttempts: 2,
  },
  {
    id: "archive",
    label: "Archive",
    description: "Archive the executed change once its check evidence is recorded.",
    defaultMode: "application",
    defaultModel: null,
    defaultMaxAttempts: 0,
  },
  {
    id: "drift",
    label: "Drift",
    description: "Compare documentation with the implementation and report drift.",
    defaultMode: "application",
    defaultModel: null,
    defaultMaxAttempts: 0,
  },
] as const;

export const APPLICATION_STAGE_IDS = ["archive", "drift"] as const;

export const MODEL_STAGES = ROUTING_STAGES.filter(
  (stage): stage is StageDefinition & { id: ModelStageId } => stage.id !== "archive" && stage.id !== "drift",
);

export function isModelStage(stage: unknown): stage is ModelStageId {
  return typeof stage === "string" && MODEL_STAGES.some((item) => item.id === stage);
}

export function isRoutingStage(stage: unknown): stage is RoutingStageId {
  return typeof stage === "string" && ROUTING_STAGES.some((item) => item.id === stage);
}

export interface StageRoutingConfig {
  mode: RoutingMode;
  /** Required for a manual lock. Never populated for Smart Routing. */
  model: AllowedModelId | null;
  /** Used only when a Smart Routing decision is unavailable or invalid. */
  fallback: AllowedModelId | null;
  maxAttempts: number;
}

export interface RoutingLimits {
  maxParallelAgents: number;
  maxAttemptsPerStage: number;
  maxEscalations: number;
  maxTokens: number;
  maxSpendUsd: number;
}

export interface RoutingApprovals {
  proposalsBeforeImplementation: boolean;
  extraSpending: boolean;
  scopeChanges: boolean;
}

export interface ApplicationStageConfig {
  mode: "application";
  model: null;
  fallback: null;
  maxAttempts: 0;
}

export interface RoutingConfig {
  version: 1;
  allowlist: AllowedModelId[];
  /** Fixed model for routing decisions. It is never a Smart Routing target. */
  routerModel: AllowedModelId;
  /** Decision model API selected for stages using Smart Routing. */
  decisionApi: DecisionModelApi;
  stages: Record<ModelStageId, StageRoutingConfig> & Record<ApplicationStageId, ApplicationStageConfig>;
  limits: RoutingLimits;
  approvals: RoutingApprovals;
}

export type RoutingPresetId = "manual" | "balanced" | "thorough";

export const ROUTING_PRESET_LABELS: Record<RoutingPresetId, string> = {
  manual: "Manual efficient",
  balanced: "Balanced",
  thorough: "Thorough",
};

function defaultStages(): RoutingConfig["stages"] {
  const stages = Object.fromEntries(MODEL_STAGES.map((stage) => [
    stage.id,
    {
      mode: "fixed" as const,
      model: stage.defaultModel,
      fallback: null,
      maxAttempts: stage.defaultMaxAttempts,
    },
  ])) as Record<ModelStageId, StageRoutingConfig>;
  return {
    ...stages,
    archive: { mode: "application", model: null, fallback: null, maxAttempts: 0 },
    drift: { mode: "application", model: null, fallback: null, maxAttempts: 0 },
  };
}

export function createRoutingConfig(preset: RoutingPresetId = "manual"): RoutingConfig {
  const base: RoutingConfig = {
    version: 1,
    allowlist: [...ALLOWED_MODEL_IDS],
    routerModel: "deepseek-v4p1-flash-1214",
    decisionApi: "jev",
    stages: defaultStages(),
    limits: {
      maxParallelAgents: 3,
      maxAttemptsPerStage: 2,
      maxEscalations: 1,
      maxTokens: 250_000,
      maxSpendUsd: 10,
    },
    approvals: {
      proposalsBeforeImplementation: true,
      extraSpending: true,
      scopeChanges: true,
    },
  };

  if (preset === "balanced") {
    for (const stage of MODEL_STAGES) {
      base.stages[stage.id] = {
        mode: "smart",
        model: null,
        fallback: stage.defaultModel,
        maxAttempts: stage.defaultMaxAttempts,
      };
    }
  }

  if (preset === "thorough") {
    for (const stage of MODEL_STAGES) {
      base.stages[stage.id] = {
        mode: "fixed",
        model: "kimi-latest",
        fallback: null,
        maxAttempts: Math.max(2, stage.defaultMaxAttempts),
      };
    }
    base.limits = { ...base.limits, maxParallelAgents: 2, maxAttemptsPerStage: 3, maxEscalations: 2, maxTokens: 500_000, maxSpendUsd: 20 };
  }

  return base;
}

export function getRoutingPresets(): Array<{ id: RoutingPresetId; label: string; config: RoutingConfig }> {
  return (["manual", "balanced", "thorough"] as const).map((id) => ({ id, label: ROUTING_PRESET_LABELS[id], config: createRoutingConfig(id) }));
}

export type RoutingValidation =
  | { ok: true; config: RoutingConfig }
  | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** Validate and normalize untrusted configuration before it can influence a route. */
export function validateRoutingConfig(input: unknown): RoutingValidation {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Routing configuration must be an object."] };
  if (input.version !== 1) errors.push("Routing configuration version must be 1.");

  const allowlist: AllowedModelId[] = [];
  if (!Array.isArray(input.allowlist) || input.allowlist.length === 0) {
    errors.push("Allowlist must contain at least one approved model.");
  } else {
    for (const model of input.allowlist) {
      if (!isAllowedModel(model)) errors.push(`Allowlist contains an unapproved model: ${String(model)}.`);
      else if (!allowlist.includes(model)) allowlist.push(model);
    }
  }
  if (allowlist.length === 0 && Array.isArray(input.allowlist) && input.allowlist.length > 0) {
    errors.push("Allowlist must contain at least one approved model.");
  }

  if (!isAllowedModel(input.routerModel) || !allowlist.includes(input.routerModel)) {
    errors.push("Router model must be an approved model included in the allowlist.");
  }

  let decisionApi: DecisionModelApi = "jev";
  if (input.decisionApi !== undefined) {
    if (!isDecisionModelApi(input.decisionApi)) errors.push("Decision model API must be jev or drex.");
    else decisionApi = input.decisionApi;
  }

  const rawLimits = isRecord(input.limits) ? input.limits : {};
  const limits: RoutingLimits = {
    maxParallelAgents: Number(rawLimits.maxParallelAgents),
    maxAttemptsPerStage: Number(rawLimits.maxAttemptsPerStage),
    maxEscalations: Number(rawLimits.maxEscalations),
    maxTokens: Number(rawLimits.maxTokens),
    maxSpendUsd: Number(rawLimits.maxSpendUsd),
  };
  if (!boundedInteger(limits.maxParallelAgents, 1, 5)) errors.push("Maximum parallel agents must be an integer from 1 to 5.");
  if (!boundedInteger(limits.maxAttemptsPerStage, 1, 5)) errors.push("Maximum attempts per stage must be an integer from 1 to 5.");
  if (!boundedInteger(limits.maxEscalations, 0, 3)) errors.push("Maximum escalations must be an integer from 0 to 3.");
  if (!boundedInteger(limits.maxTokens, 1_000, 10_000_000)) errors.push("Token limit must be an integer from 1,000 to 10,000,000.");
  if (typeof limits.maxSpendUsd !== "number" || !Number.isFinite(limits.maxSpendUsd) || limits.maxSpendUsd <= 0 || limits.maxSpendUsd > 10_000) {
    errors.push("Spending limit must be greater than 0 and at most 10,000 USD.");
  }

  const rawApprovals = isRecord(input.approvals) ? input.approvals : {};
  if (typeof rawApprovals.proposalsBeforeImplementation !== "boolean"
    || typeof rawApprovals.extraSpending !== "boolean"
    || typeof rawApprovals.scopeChanges !== "boolean") {
    errors.push("All approval rules must be booleans.");
  }
  const approvals: RoutingApprovals = {
    proposalsBeforeImplementation: rawApprovals.proposalsBeforeImplementation === true,
    extraSpending: rawApprovals.extraSpending === true,
    scopeChanges: rawApprovals.scopeChanges === true,
  };

  const rawStages = isRecord(input.stages) ? input.stages : {};
  const stages = {} as Record<ModelStageId, StageRoutingConfig>;
  for (const definition of MODEL_STAGES) {
    const raw = rawStages[definition.id];
    if (!isRecord(raw)) {
      errors.push(`Missing routing configuration for stage: ${definition.id}.`);
      stages[definition.id] = { mode: "fixed", model: null, fallback: null, maxAttempts: 1 };
      continue;
    }
    const mode = raw.mode;
    if (mode !== "fixed" && mode !== "smart") {
      errors.push(`${definition.id}: mode must be fixed or smart.`);
    }
    let model: AllowedModelId | null = null;
    let fallback: AllowedModelId | null = null;
    if (mode === "fixed") {
      if (!isAllowedModel(raw.model) || !allowlist.includes(raw.model)) {
        errors.push(`${definition.id}: fixed routing requires an approved allowlisted model.`);
      } else {
        model = raw.model;
      }
    } else if (mode === "smart") {
      if (raw.model !== null && raw.model !== undefined) errors.push(`${definition.id}: Smart Routing cannot contain a locked model.`);
      if (raw.fallback !== null && raw.fallback !== undefined) {
        if (!isAllowedModel(raw.fallback) || !allowlist.includes(raw.fallback)) {
          errors.push(`${definition.id}: fallback must be null or an approved allowlisted model.`);
        } else {
          fallback = raw.fallback;
        }
      }
    }
    const maxAttempts = raw.maxAttempts;
    if (!boundedInteger(maxAttempts, 1, 5) || (boundedInteger(limits.maxAttemptsPerStage, 1, 5) && maxAttempts > limits.maxAttemptsPerStage)) {
      errors.push(`${definition.id}: maxAttempts must be between 1 and the configured stage attempt limit.`);
    }
    stages[definition.id] = {
      mode: mode === "smart" ? "smart" : "fixed",
      model,
      fallback,
      maxAttempts: typeof maxAttempts === "number" && Number.isInteger(maxAttempts) ? maxAttempts : 1,
    };
  }

  for (const appStage of APPLICATION_STAGE_IDS) {
    const rawApp = rawStages[appStage];
    if (!isRecord(rawApp) || rawApp.mode !== "application" || rawApp.model !== null || rawApp.maxAttempts !== 0) {
      const label = appStage === "archive" ? "Archive" : "Drift";
      errors.push(`${label} is a fixed application rule with no model call and zero model attempts.`);
    }
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    config: {
      version: 1,
      allowlist,
      routerModel: input.routerModel as AllowedModelId,
      decisionApi,
      stages: {
        ...stages,
        archive: { mode: "application", model: null, fallback: null, maxAttempts: 0 },
        drift: { mode: "application", model: null, fallback: null, maxAttempts: 0 },
      },
      limits,
      approvals,
    },
  };
}

export interface RoutingDecision {
  stage: ModelStageId;
  model: AllowedModelId;
  reason: string;
  maxAttempts: number;
}

export interface ResolveRouteOptions {
  /** Untrusted output from a future decision-model call. */
  decision?: unknown;
  /** Models the connected runner/account can actually select. Defaults to the global policy. */
  availableModels?: readonly string[];
}

export interface RoutedStage {
  status: "routed";
  stage: RoutingStageId;
  source: RouteSource;
  requestedModel: AllowedModelId | null;
  reason: string;
  maxAttempts: number;
  locked: boolean;
  decisionIgnored: boolean;
}

export interface PausedStage {
  status: "paused";
  stage: RoutingStageId;
  code: "ROUTING_CONFIG_INVALID" | "MODEL_UNAVAILABLE" | "NO_USABLE_FALLBACK";
  reason: string;
  requestedModel: null;
  maxAttempts: 0;
  locked: boolean;
}

export type RouteResolution = RoutedStage | PausedStage;

function fallbackRoute(
  config: RoutingConfig,
  stage: ModelStageId,
  fallback: AllowedModelId | null,
  available: readonly string[],
  decisionIgnored: boolean,
  why: string,
): RouteResolution {
  if (!fallback) {
    return {
      status: "paused", stage, code: "NO_USABLE_FALLBACK", requestedModel: null, maxAttempts: 0, locked: false,
      reason: `${why} No fallback is configured for ${stage}; the workflow must pause.`,
    };
  }
  if (!config.allowlist.includes(fallback) || !available.includes(fallback)) {
    return {
      status: "paused", stage, code: "NO_USABLE_FALLBACK", requestedModel: null, maxAttempts: 0, locked: false,
      reason: `${why} The fallback model ${fallback} is unavailable; the workflow must pause.`,
    };
  }
  return {
    status: "routed", stage, source: "smart_fallback", requestedModel: fallback,
    reason: `${why} Using the configured fallback ${fallback}.`,
    maxAttempts: config.stages[stage].maxAttempts, locked: false, decisionIgnored,
  };
}

function parseDecision(value: unknown): { ok: true; decision: RoutingDecision } | { ok: false; reason: string } {
  if (!isRecord(value)) return { ok: false, reason: "The decision model did not return a routing object." };
  if (!isModelStage(value.stage)) return { ok: false, reason: "The decision returned an unknown stage." };
  if (!isAllowedModel(value.model)) return { ok: false, reason: "The decision selected a model outside the approved policy." };
  if (typeof value.reason !== "string" || !value.reason.trim() || value.reason.length > 500) {
    return { ok: false, reason: "The decision did not include a short reason." };
  }
  if (!boundedInteger(value.maxAttempts, 1, 5)) return { ok: false, reason: "The decision returned an invalid attempt count." };
  return {
    ok: true,
    decision: { stage: value.stage, model: value.model, reason: value.reason.trim(), maxAttempts: value.maxAttempts },
  };
}

/**
 * Resolve one stage. A fixed stage is a user lock and ignores any router output.
 * Smart output is untrusted until this deterministic policy accepts every field.
 */
export function resolveStageRoute(
  configInput: unknown,
  stage: unknown,
  options: ResolveRouteOptions = {},
): RouteResolution {
  const validated = validateRoutingConfig(configInput);
  if (!validated.ok) {
    return {
      status: "paused", stage: isRoutingStage(stage) ? stage : "brainstorm", code: "ROUTING_CONFIG_INVALID",
      reason: validated.errors[0] ?? "Routing configuration is invalid.", requestedModel: null, maxAttempts: 0, locked: false,
    };
  }
  const config = validated.config;
  if (!isRoutingStage(stage)) {
    return {
      status: "paused", stage: "brainstorm", code: "ROUTING_CONFIG_INVALID",
      reason: "The requested routing stage is not recognized.", requestedModel: null, maxAttempts: 0, locked: false,
    };
  }

  if (stage === "archive" || stage === "drift") {
    return {
      status: "routed", stage, source: "fixed_rule", requestedModel: null,
      reason: stage === "archive"
        ? "Archive is a fixed Spec Screen action after execution. It makes no model call."
        : "Drift is a deterministic Spec Screen documentation check. It makes no model call.",
      maxAttempts: 0, locked: true, decisionIgnored: options.decision !== undefined,
    };
  }

  const stageConfig = config.stages[stage];
  const available = options.availableModels ?? ALLOWED_MODEL_IDS;
  const decisionSupplied = options.decision !== undefined && options.decision !== null;

  if (stageConfig.mode === "fixed") {
    const model = stageConfig.model;
    if (!model || !config.allowlist.includes(model) || !available.includes(model)) {
      return {
        status: "paused", stage, code: "MODEL_UNAVAILABLE", requestedModel: null, maxAttempts: 0, locked: true,
        reason: `The locked model ${model ?? "for this stage"} is not available. Spec Screen will not override the user's lock.`,
      };
    }
    return {
      status: "routed", stage, source: "manual_lock", requestedModel: model,
      reason: `Manual lock for ${stage}. Router decisions cannot change this stage.`,
      maxAttempts: stageConfig.maxAttempts, locked: true, decisionIgnored: decisionSupplied,
    };
  }

  if (!decisionSupplied) {
    return fallbackRoute(config, stage, stageConfig.fallback, available, false, "No Smart Routing decision is available.");
  }
  const parsed = parseDecision(options.decision);
  if (!parsed.ok) return fallbackRoute(config, stage, stageConfig.fallback, available, true, parsed.reason);
  const decision = parsed.decision;
  if (decision.stage !== stage) return fallbackRoute(config, stage, stageConfig.fallback, available, true, "The decision was for a different stage.");
  if (!config.allowlist.includes(decision.model)) return fallbackRoute(config, stage, stageConfig.fallback, available, true, "The decision selected a model outside the allowlist.");
  if (!available.includes(decision.model)) return fallbackRoute(config, stage, stageConfig.fallback, available, true, "The decision selected an unavailable model.");
  if (decision.maxAttempts > stageConfig.maxAttempts) {
    return fallbackRoute(config, stage, stageConfig.fallback, available, true, "The decision tried to exceed the stage attempt limit.");
  }

  return {
    status: "routed", stage, source: "smart_decision", requestedModel: decision.model,
    reason: decision.reason, maxAttempts: decision.maxAttempts, locked: false, decisionIgnored: false,
  };
}

export function resolveAllStageRoutes(
  configInput: unknown,
  options: Omit<ResolveRouteOptions, "decision"> = {},
): RouteResolution[] {
  return ROUTING_STAGES.map((stage) => resolveStageRoute(configInput, stage.id, options));
}

export function approvedModelInfo() {
  return ALLOWED_MODEL_IDS.map((id) => ALLOWED_MODELS[id]);
}

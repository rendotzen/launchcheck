import { describe, expect, it } from "vitest";
import {
  createRoutingConfig,
  resolveAllStageRoutes,
  resolveStageRoute,
  validateRoutingConfig,
  type RoutingConfig,
} from "../server/routing/policy.js";

function smartConfig(): RoutingConfig {
  return createRoutingConfig("balanced");
}

describe("stage-aware routing policy", () => {
  it("routes the default manual configuration to the approved models", () => {
    const config = createRoutingConfig("manual");
    expect(config.decisionApi).toBe("jev");
    const routes = resolveAllStageRoutes(config);
    expect(routes.every((route) => route.status === "routed")).toBe(true);
    const byStage = Object.fromEntries(routes.map((route) => [route.stage, route]));
    expect(byStage.brainstorm).toMatchObject({ source: "manual_lock", requestedModel: "kimi-latest", locked: true });
    expect(byStage.execute).toMatchObject({ source: "manual_lock", requestedModel: "deepseek-v4p1-flash-1214", locked: true });
    expect(byStage.propose).toMatchObject({ source: "manual_lock", requestedModel: "kimi-latest", locked: true });
    expect(byStage.archive).toMatchObject({ source: "fixed_rule", requestedModel: null, maxAttempts: 0, locked: true });
  });

  it("rejects closed, Ultra-fast, and Nexus Auto models in every configuration path", () => {
    for (const badModel of ["gpt-6-astra", "auto", "kimi-k3p1-pro-ultrafast", "deepseek-v4p1-flash-1214-ultrafast"]) {
      const fixed = structuredClone(createRoutingConfig()) as unknown as { stages: { implementation: { model: string } } };
      fixed.stages.execute.model = badModel;
      expect(validateRoutingConfig(fixed).ok).toBe(false);

      const allowlist = structuredClone(createRoutingConfig()) as unknown as { allowlist: string[] };
      allowlist.allowlist = [badModel];
      expect(validateRoutingConfig(allowlist).ok).toBe(false);

      const router = structuredClone(createRoutingConfig()) as unknown as { routerModel: string };
      router.routerModel = badModel;
      expect(validateRoutingConfig(router).ok).toBe(false);
    }
  });

  it("keeps a fixed stage locked even when a decision model tries to change it", () => {
    const config = createRoutingConfig();
    const result = resolveStageRoute(config, "execute", {
      decision: {
        stage: "execute",
        model: "kimi-latest",
        reason: "Use a stronger model for this change.",
        maxAttempts: 1,
      },
    });
    expect(result).toMatchObject({
      status: "routed",
      source: "manual_lock",
      requestedModel: "deepseek-v4p1-flash-1214",
      locked: true,
      decisionIgnored: true,
      maxAttempts: 2,
    });
  });

  it("accepts a valid Smart Routing decision only when it is allowlisted, available, and within limits", () => {
    const config = smartConfig();
    const valid = resolveStageRoute(config, "execute", {
      decision: {
        stage: "execute",
        model: "kimi-latest",
        reason: "Shared state makes this change riskier than a small isolated edit.",
        maxAttempts: 2,
      },
    });
    expect(valid).toMatchObject({ status: "routed", source: "smart_decision", requestedModel: "kimi-latest", maxAttempts: 2 });

    const overLimit = resolveStageRoute(config, "execute", {
      decision: { stage: "execute", model: "kimi-latest", reason: "Try three times.", maxAttempts: 3 },
    });
    expect(overLimit).toMatchObject({ status: "routed", source: "smart_fallback", requestedModel: "deepseek-v4p1-flash-1214", decisionIgnored: true });

    const wrongStage = resolveStageRoute(config, "execute", {
      decision: { stage: "brainstorm", model: "kimi-latest", reason: "Wrong stage.", maxAttempts: 1 },
    });
    expect(wrongStage).toMatchObject({ status: "routed", source: "smart_fallback", requestedModel: "deepseek-v4p1-flash-1214" });
  });

  it("falls back for invalid router output and pauses when no usable fallback exists", () => {
    const config = smartConfig();
    const invalid = resolveStageRoute(config, "execute", {
      decision: { stage: "execute", model: "auto", reason: "Pick Auto.", maxAttempts: 1 },
    });
    expect(invalid).toMatchObject({ status: "routed", source: "smart_fallback", requestedModel: "deepseek-v4p1-flash-1214" });

    const unavailable = resolveStageRoute(config, "execute", {
      decision: { stage: "execute", model: "kimi-latest", reason: "Use Kimi.", maxAttempts: 1 },
      availableModels: ["deepseek-v4p1-flash-1214"],
    });
    expect(unavailable).toMatchObject({ status: "routed", source: "smart_fallback", requestedModel: "deepseek-v4p1-flash-1214" });

    const noFallback = smartConfig();
    noFallback.stages.execute.fallback = null;
    const paused = resolveStageRoute(noFallback, "execute", {
      decision: { stage: "execute", model: "kimi-latest", reason: "Invalid attempt count.", maxAttempts: 0 },
    });
    expect(paused).toMatchObject({ status: "paused", code: "NO_USABLE_FALLBACK", requestedModel: null, maxAttempts: 0 });
  });

  it("cannot choose a model outside a narrowed allowlist", () => {
    const config = smartConfig();
    config.allowlist = ["kimi-latest"];
    for (const stage of Object.values(config.stages)) {
      if (stage.mode === "fixed") stage.model = "kimi-latest";
      if (stage.mode === "smart") stage.fallback = "kimi-latest";
    }
    config.routerModel = "kimi-latest";
    expect(validateRoutingConfig(config).ok).toBe(true);
    const result = resolveStageRoute(config, "execute", {
      decision: { stage: "execute", model: "deepseek-v4p1-flash-1214", reason: "Try a disallowed model.", maxAttempts: 1 },
    });
    expect(result).toMatchObject({ status: "routed", source: "smart_fallback", requestedModel: "kimi-latest", decisionIgnored: true });
  });

  it("pauses a manual lock when its model is unavailable instead of silently overriding it", () => {
    const config = createRoutingConfig();
    const result = resolveStageRoute(config, "execute", {
      availableModels: ["kimi-latest"],
    });
    expect(result).toMatchObject({ status: "paused", code: "MODEL_UNAVAILABLE", requestedModel: null, locked: true });
  });

  it("never makes archive a model stage, even when a decision is supplied", () => {
    const result = resolveStageRoute(createRoutingConfig(), "archive", {
      decision: { stage: "archive", model: "kimi-latest", reason: "Archive now.", maxAttempts: 1 },
    });
    expect(result).toMatchObject({
      status: "routed", source: "fixed_rule", requestedModel: null, maxAttempts: 0, locked: true, decisionIgnored: true,
    });
  });

  it("bounds all configurable limits and approval booleans", () => {
    const tooManyAgents = structuredClone(createRoutingConfig());
    tooManyAgents.limits.maxParallelAgents = 6;
    expect(validateRoutingConfig(tooManyAgents).ok).toBe(false);

    const negativeEscalations = structuredClone(createRoutingConfig());
    negativeEscalations.limits.maxEscalations = -1;
    expect(validateRoutingConfig(negativeEscalations).ok).toBe(false);

    const badApproval = structuredClone(createRoutingConfig()) as unknown as { approvals: { scopeChanges: string } };
    badApproval.approvals.scopeChanges = "yes";
    expect(validateRoutingConfig(badApproval).ok).toBe(false);

    const archiveOverride = structuredClone(createRoutingConfig()) as unknown as { stages: { archive: { model: string } } };
    archiveOverride.stages.archive.model = "kimi-latest";
    expect(validateRoutingConfig(archiveOverride).ok).toBe(false);
  });

  it("stores either Jev or Drex as the decision model API", () => {
    const jev = createRoutingConfig();
    expect(validateRoutingConfig(jev)).toMatchObject({ ok: true, config: { decisionApi: "jev" } });

    const drex = structuredClone(createRoutingConfig());
    drex.decisionApi = "drex";
    expect(validateRoutingConfig(drex)).toMatchObject({ ok: true, config: { decisionApi: "drex" } });

    const legacy = structuredClone(createRoutingConfig()) as unknown as { decisionApi?: string };
    delete legacy.decisionApi;
    expect(validateRoutingConfig(legacy)).toMatchObject({ ok: true, config: { decisionApi: "jev" } });

    const invalid = structuredClone(createRoutingConfig()) as unknown as { decisionApi: string };
    invalid.decisionApi = "other";
    const validation = validateRoutingConfig(invalid);
    expect(validation.ok).toBe(false);
    if (!validation.ok) expect(validation.errors.join(" ")).toMatch(/jev or drex/i);
  });
});

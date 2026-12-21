import { describe, expect, it } from "vitest";
import { decideNextIteration, type IterationDecisionInput } from "../server/runner/workflow.js";

const base: IterationDecisionInput = {
  iteration: 1,
  maxIterations: 3,
  passed: false,
  autoApply: true,
  remainingAutofix: 2,
  remainingFixableDrift: 0,
  manualRemaining: 0,
  openspecOk: true,
  madeProgress: true,
};

describe("OpenSpec iteration policy", () => {
  it("continues when automatic work remains and the last iteration made progress", () => {
    expect(decideNextIteration(base)).toEqual({ continue: true, stopReason: "retry" });
  });

  it("stops once the configured iteration limit is reached", () => {
    expect(decideNextIteration({ ...base, iteration: 3 })).toEqual({ continue: false, stopReason: "max_iterations" });
  });

  it("stops when an iteration makes no progress", () => {
    expect(decideNextIteration({ ...base, madeProgress: false })).toEqual({ continue: false, stopReason: "no_progress" });
  });

  it("does not pretend manual findings can be auto-repaired", () => {
    expect(decideNextIteration({ ...base, remainingAutofix: 0, manualRemaining: 1 })).toEqual({ continue: false, stopReason: "manual_findings" });
  });

  it("does not loop when OpenSpec validation is blocked", () => {
    expect(decideNextIteration({ ...base, remainingAutofix: 0, openspecOk: false })).toEqual({ continue: false, stopReason: "openspec_blocked" });
  });

  it("stops propose-only runs and passing runs immediately", () => {
    expect(decideNextIteration({ ...base, autoApply: false })).toEqual({ continue: false, stopReason: "propose_only" });
    expect(decideNextIteration({ ...base, passed: true })).toEqual({ continue: false, stopReason: "passed" });
  });
});

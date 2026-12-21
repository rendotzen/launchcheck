import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { createRoutingConfig, resolveAllStageRoutes, type RoutedStage } from "../server/routing/policy.js";
import { runStore } from "../server/runner/store.js";
import {
  answerBrainstorm,
  archiveRun,
  createProposal,
  decideProposal,
  DRIFT_OPTIONS,
  EXECUTE_OPTIONS,
  executeProposal,
  GOAL_OPTIONS,
  SCOPE_OPTIONS,
  startWorkflow,
} from "../server/runner/workflow.js";
import {
  createOpenSpecRun,
  getOpenSpecIntegrationStatus,
  getOpenSpecWorkspace,
  getOpenSpecApplyInstructions,
  readArtifactStatus,
  resetOpenSpecIntegrationCache,
  validateOpenSpecChange,
  verificationEvidencePath,
  writeOpenSpecArtifacts,
} from "../server/openspec/index.js";

function routed(): RoutedStage[] {
  return resolveAllStageRoutes(createRoutingConfig()).filter((route): route is RoutedStage => route.status === "routed");
}

function start(files = DEMO_FILES, scanOptions = { runDocumentationDrift: true }) {
  return startWorkflow({
    projectName: "Tasklight",
    taskSummary: "OpenSpec integration test",
    findings: [],
    routes: routed(),
    routingConfig: createRoutingConfig(),
    files,
    scanOptions,
  });
}

function answerAll(runId: string, overrides: Partial<Record<string, string>> = {}) {
  let run = runStore.getRun(runId)!;
  const choices: Record<string, string> = {
    goal: GOAL_OPTIONS[1],
    scope: SCOPE_OPTIONS[0],
    drift: DRIFT_OPTIONS[0],
    execute: EXECUTE_OPTIONS[0],
    notes: "",
    ...overrides,
  };
  for (const question of [...run.brainstorm!.questions]) {
    run = answerBrainstorm(runId, question.id, choices[question.id] ?? "");
  }
  return run;
}

describe("real Fission-AI OpenSpec integration", () => {
  it("creates a real OpenSpec root, validates generated artifacts strictly, and loads lifecycle hooks", () => {
    const { run } = start();
    expect(run.openspec?.changeId).toBeTruthy();
    expect(run.openspec?.changeRelativePath).toMatch(/^openspec\/changes\//);
    const workspace = getOpenSpecWorkspace(run.id);
    const result = writeOpenSpecArtifacts(run.id, workspace, run.openspec!.changeId, {
      projectName: "Tasklight",
      taskSummary: "OpenSpec integration test",
      notes: {
        goal: GOAL_OPTIONS[1], scope: SCOPE_OPTIONS[0], drift: DRIFT_OPTIONS[0], executeMode: EXECUTE_OPTIONS[0],
        scopeDetail: "", notes: "", summary: "Goal: Fix blockers and warnings. Scope: All findings.", assumptions: [], completedAt: new Date().toISOString(),
      },
      scopedFindings: [],
      drift: null,
      includeDrift: false,
      autoApply: true,
      files: DEMO_FILES,
    });
    expect(result.trackedTasks).toBeGreaterThan(0);
    const validation = validateOpenSpecChange(run.id, run.openspec!.changeId);
    expect(validation.valid).toBe(true);
    expect(validation.command).toContain("openspec validate");
    expect(readArtifactStatus(workspace, run.openspec!.changeId).every((artifact) => artifact.status === "done")).toBe(true);
    const instructions = getOpenSpecApplyInstructions(run.id, run.openspec!.changeId);
    expect(instructions.lifecycle?.completed.map((action) => action.id)).toContain("verify-evidence");
  });

  it("exposes the installed OpenSpec version, stage aliases, and both lifecycle hooks on the repo", () => {
    resetOpenSpecIntegrationCache();
    const status = getOpenSpecIntegrationStatus();
    expect(status.framework).toBe("Fission-AI/OpenSpec");
    expect(status.version).toBe("2.4.1");
    expect(status.cliAvailable).toBe(true);
    expect(status.projectInitialized).toBe(true);
    expect(status.stageAliases).toEqual({ explore: "Brainstorm", apply: "Execute" });
    expect(status.lifecycle.valid).toBe(true);
    const hooks = status.lifecycle.hooks.map((hook) => hook.hook);
    expect(hooks).toContain("change.apply.completed");
    expect(hooks).toContain("change.archive.before");
    expect(status.validation?.valid).toBe(true);
  });

  it("blocks Archive when unfixable documentation drift remains even after static Execute passes", () => {
    const files = {
      ...DEMO_FILES,
      "README.md": `${DEMO_FILES["README.md"]}\n- \`GET /api/ghost\`\n`,
    };
    const { run } = start(files);
    answerAll(run.id);
    let updated = createProposal(run.id);
    updated = decideProposal(run.id, true, updated.proposal!.fingerprint);
    updated = executeProposal(run.id);
    expect(updated.status).toBe("executed");
    expect(updated.execution?.verification.status).toBe("passed");
    expect(updated.drift?.driftCount).toBeGreaterThan(0);
    expect(() => archiveRun(run.id)).toThrow(/Documentation drift remains/i);
  });

  it("blocks Archive when verification evidence is missing or no longer matches", () => {
    const { run } = start();
    answerAll(run.id);
    let updated = createProposal(run.id);
    updated = decideProposal(run.id, true, updated.proposal!.fingerprint);
    updated = executeProposal(run.id);
    expect(updated.execution?.verification.canArchive).toBe(true);
    const workspace = getOpenSpecWorkspace(run.id);
    fs.rmSync(verificationEvidencePath(workspace, updated.openspec!.changeId));
    expect(() => archiveRun(run.id)).toThrow(/Verification evidence is missing/i);
  });

  it("blocks propose-only runs from producing passing evidence or archiving", () => {
    const { run } = start();
    answerAll(run.id, { execute: EXECUTE_OPTIONS[1] });
    let updated = createProposal(run.id);
    updated = decideProposal(run.id, true, updated.proposal!.fingerprint);
    updated = executeProposal(run.id);
    expect(updated.status).toBe("failed");
    expect(updated.openspec?.evidence?.status).toBe("failed");
    expect(updated.openspec?.applyState).not.toBe("all_done");
    expect(() => archiveRun(run.id)).toThrow(/did not pass/i);
  });

  it("creates isolated change ids and supports direct OpenSpec workspace operations", () => {
    const state = createOpenSpecRun("run_direct01", "My Project", DEMO_FILES);
    expect(state.changeId).toMatch(/^my-project-direct01$/);
    expect(state.changeRelativePath).toBe("openspec/changes/my-project-direct01");
  });
});

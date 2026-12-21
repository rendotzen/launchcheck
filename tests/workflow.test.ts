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
  runDriftCheck,
  SCOPE_OPTIONS,
  startWorkflow,
} from "../server/runner/workflow.js";

function routed(): RoutedStage[] {
  return resolveAllStageRoutes(createRoutingConfig()).filter((route): route is RoutedStage => route.status === "routed");
}

function startDemoRun() {
  return startWorkflow({
    projectName: "Tasklight",
    taskSummary: "4 blockers and 1 warning",
    findings: [{ id: "PKG_START:package.json", ruleId: "PKG_START", title: "Missing start script", severity: "blocker", file: "package.json" }],
    routes: routed(),
    routingConfig: createRoutingConfig(),
    files: DEMO_FILES,
    scanOptions: { runDocumentationDrift: true },
  });
}

function answerChoices(runId: string, overrides: Partial<Record<string, string>> = {}) {
  let run = runStore.getRun(runId)!;
  const pending = [...run.brainstorm!.questions];
  for (const question of pending) {
    if (question.kind === "choice") {
      const chosen = overrides[question.id] ?? question.options![0];
      run = answerBrainstorm(runId, question.id, chosen);
    } else {
      run = answerBrainstorm(runId, question.id, overrides[question.id] ?? "");
    }
  }
  return run;
}

describe("end-to-end workflow engine", () => {
  it("interviews the user with adaptive follow-ups before completing Brainstorm", () => {
    const { run, events } = startDemoRun();
    expect(run.status).toBe("brainstorming");
    expect(run.brainstorm?.status).toBe("in_progress");
    expect(run.brainstorm?.questions.map((question) => question.id)).toEqual(["goal", "scope", "drift", "execute", "notes"]);
    expect(events.map((event) => event.type)).toEqual([
      "run.queued", "routing.resolved", "run.started", "openspec.change.created", "stage.started",
      "brainstorm.question", "brainstorm.question", "brainstorm.question", "brainstorm.question", "brainstorm.question",
    ]);
    expect(run.openspec).toMatchObject({ framework: "Fission-AI/OpenSpec", schema: "spec-driven", stageAliases: { explore: "Brainstorm", apply: "Execute" } });

    let updated = answerBrainstorm(run.id, "goal", GOAL_OPTIONS[3]);
    expect(updated.brainstorm?.questions.some((question) => question.id === "goal_detail")).toBe(true);
    expect(updated.brainstorm?.status).toBe("in_progress");

    updated = answerBrainstorm(run.id, "goal", GOAL_OPTIONS[1]);
    expect(updated.brainstorm?.questions.some((question) => question.id === "goal_detail")).toBe(false);

    updated = answerBrainstorm(run.id, "scope", SCOPE_OPTIONS[3]);
    expect(updated.brainstorm?.questions.some((question) => question.id === "scope_detail")).toBe(true);
    updated = answerBrainstorm(run.id, "scope_detail", "PKG_START package.json");
    updated = answerBrainstorm(run.id, "drift", DRIFT_OPTIONS[0]);
    updated = answerBrainstorm(run.id, "execute", EXECUTE_OPTIONS[0]);
    expect(updated.brainstorm?.status).toBe("in_progress");
    updated = answerBrainstorm(run.id, "notes", "Keep the scope tight.");
    expect(updated.brainstorm?.status).toBe("completed");
    expect(updated.status).toBe("brainstormed");
    expect(updated.brainstorm?.notes?.summary).toMatch(/Fix blockers and warnings/);
    expect(updated.brainstorm?.notes?.notes).toBe("Keep the scope tight.");

    expect(() => answerBrainstorm(run.id, "notes", "late")).toThrow(/already complete/i);
    expect(() => answerBrainstorm(run.id, "goal", "not an offered option")).toThrow();
    const types = runStore.getEvents(run.id)!.map((event) => event.type);
    expect(types).toContain("brainstorm.answered");
    expect(types).toContain("brainstorm.completed");
  });

  it("turns the brainstorm into a scoped proposal and binds approval to its fingerprint", () => {
    const { run } = startDemoRun();
    expect(() => createProposal(run.id)).toThrow(/Finish the Brainstorm interview/i);
    answerChoices(run.id, { goal: GOAL_OPTIONS[1], scope: SCOPE_OPTIONS[0], drift: DRIFT_OPTIONS[0], execute: EXECUTE_OPTIONS[0] });
    const proposed = createProposal(run.id);
    expect(proposed.status).toBe("proposed");
    expect(proposed.proposal?.approval.status).toBe("pending");
    expect(proposed.proposal?.scope.findingIds).toHaveLength(5);
    expect(proposed.proposal?.scope.includeDrift).toBe(true);
    expect(proposed.proposal?.scope.autoApply).toBe(true);
    expect(proposed.proposal?.tasks.filter((task) => task.kind === "fix")).toHaveLength(5);
    expect(proposed.proposal?.tasks.some((task) => task.kind === "docs")).toBe(true);
    expect(proposed.proposal?.tasks.some((task) => task.kind === "verify")).toBe(true);
    expect(proposed.proposal?.acceptance.length).toBeGreaterThan(0);

    expect(() => decideProposal(run.id, true, "wrong-fingerprint")).toThrow(/changed after you reviewed/i);
    expect(() => executeProposal(run.id)).toThrow(/Approve the proposal/i);
    const approved = decideProposal(run.id, true, proposed.proposal!.fingerprint);
    expect(approved.status).toBe("approved");
    expect(approved.proposal?.approval.status).toBe("approved");
    expect(() => decideProposal(run.id, false, proposed.proposal!.fingerprint)).toThrow(/already approved/i);
  });

  it("applies scoped safe fixes, updates docs, verifies statically, and unlocks Archive", () => {
    const { run } = startDemoRun();
    answerChoices(run.id, { goal: GOAL_OPTIONS[1], scope: SCOPE_OPTIONS[0], drift: DRIFT_OPTIONS[0], execute: EXECUTE_OPTIONS[0] });
    const proposed = createProposal(run.id);
    decideProposal(run.id, true, proposed.proposal!.fingerprint);
    const executed = executeProposal(run.id);
    expect(executed.status).toBe("executed");
    expect(executed.execution?.applied).toHaveLength(5);
    expect(executed.execution?.docChanges).toHaveLength(1);
    expect(executed.execution?.report.score).toBe(100);
    expect(executed.execution?.report.documentationDrift.driftCount).toBe(0);
    expect(executed.execution?.remainingFindings).toHaveLength(0);
    expect(executed.execution?.verification.status).toBe("passed");
    expect(executed.execution?.verification.canArchive).toBe(true);
    expect(executed.execution?.verification.checks.find((check) => check.id === "build")?.status).toBe("not_run");
    expect(executed.execution?.verification.checks.find((check) => check.id === "openspec")?.status).toBe("passed");
    expect(executed.openspec?.validation?.valid).toBe(true);
    expect(executed.openspec?.applyState).toBe("all_done");
    expect(executed.openspec?.evidence?.status).toBe("passed");
    expect(executed.execution?.maxIterations).toBe(2);
    expect(executed.execution?.iterations).toHaveLength(1);
    expect(executed.execution?.stopReason).toBe("passed");
    expect(executed.execution?.diff).toContain("process.env.PORT || 3000");
    expect(executed.execution?.files["README.md"]).toContain("## API endpoints");

    const archived = archiveRun(run.id);
    expect(archived.status).toBe("archived");
    expect(archived.archive?.verificationStatus).toBe("passed");
    expect(archived.archive?.openspecArchivedAs).toContain("tasklight-");
    expect(archived.archive?.specsUpdated).toBe(true);
    expect(archived.openspec?.archive?.relativePath).toContain("openspec/changes/archive/");
    expect(archiveRun(run.id).archive?.archivedAt).toBe(archived.archive?.archivedAt);
    const events = runStore.getEvents(run.id)!;
    expect(events.map((event) => event.type)).toEqual(expect.arrayContaining([
      "openspec.change.created", "openspec.validated", "brainstorm.completed", "proposal.created", "proposal.approved", "verification.evidence.recorded", "verification.passed", "openspec.archived", "run.archived", "run.completed",
    ]));
    expect(events.filter((event) => event.type === "stage.started").map((event) => event.stage)).toEqual(["brainstorm", "propose", "execute"]);
  });

  it("keeps Archive locked when execution is missing or propose-only", () => {
    const first = startDemoRun();
    expect(() => archiveRun(first.run.id)).toThrow(/Execute the approved proposal/i);

    const { run } = startDemoRun();
    answerChoices(run.id, { goal: GOAL_OPTIONS[1], scope: SCOPE_OPTIONS[0], drift: DRIFT_OPTIONS[2], execute: EXECUTE_OPTIONS[1] });
    const proposed = createProposal(run.id);
    expect(proposed.proposal?.scope.autoApply).toBe(false);
    decideProposal(run.id, true, proposed.proposal!.fingerprint);
    const executed = executeProposal(run.id);
    expect(executed.status).toBe("failed");
    expect(executed.execution?.applied).toHaveLength(0);
    expect(executed.execution?.verification.canArchive).toBe(false);
    expect(executed.execution?.stopReason).toBe("propose_only");
    expect(executed.execution?.iterations).toHaveLength(1);
    expect(() => archiveRun(run.id)).toThrow(/did not pass/i);
  });

  it("runs Drift independently and reports remaining drift items", () => {
    const { run } = startDemoRun();
    const checked = runDriftCheck(run.id);
    expect(checked.drift?.status).toBe("checked");
    expect(checked.drift?.driftCount).toBe(3);
    expect(checked.drift?.findings.every((finding) => finding.kind === "undocumented_endpoint")).toBe(true);
    expect(runStore.getEvents(run.id)!.some((event) => event.type === "drift.checked" && event.stage === "drift")).toBe(true);
  });

  it("honours blockers-only scope and lists remaining manual findings", () => {
    const { run } = startDemoRun();
    answerChoices(run.id, { goal: GOAL_OPTIONS[0], scope: SCOPE_OPTIONS[1], drift: DRIFT_OPTIONS[2], execute: EXECUTE_OPTIONS[0] });
    const proposed = createProposal(run.id);
    expect(proposed.proposal?.scope.findingIds).toHaveLength(4);
    expect(proposed.proposal?.scope.includeDrift).toBe(false);
    decideProposal(run.id, true, proposed.proposal!.fingerprint);
    const executed = executeProposal(run.id);
    expect(executed.status).toBe("executed");
    expect(executed.execution?.applied).toHaveLength(4);
    expect(executed.execution?.remainingFindings.map((finding) => finding.ruleId)).toEqual(["ENV_UNDECLARED"]);
    expect(executed.execution?.verification.status).toBe("passed");
  });
});

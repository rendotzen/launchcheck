import path from "node:path";
import { describe, expect, it } from "vitest";
import { publicReport, scanFiles } from "../server/engine/scanner.js";
import { importLocalProject } from "../server/projectImport.js";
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

const DEMO_APPS = {
  tasklight: { drift: 3, findings: 5, proposals: 5, explore: 3 },
  notes: { drift: 4, findings: 3, proposals: 3, explore: 4 },
} as const;

type DemoAppName = keyof typeof DEMO_APPS;

function routed(): RoutedStage[] {
  return resolveAllStageRoutes(createRoutingConfig()).filter((route): route is RoutedStage => route.status === "routed");
}

async function importDemo(name: DemoAppName) {
  const folder = path.resolve(process.cwd(), "demo-apps", name);
  const imported = await importLocalProject(folder);
  const report = publicReport(scanFiles(imported.files, { runDeploymentPreflight: true, runDocumentationDrift: true }));
  return { imported, report };
}

function completeInterview(runId: string) {
  for (const [questionId, answer] of [
    ["goal", GOAL_OPTIONS[1]],
    ["scope", SCOPE_OPTIONS[0]],
    ["drift", DRIFT_OPTIONS[0]],
    ["execute", EXECUTE_OPTIONS[0]],
    ["notes", ""],
  ] as const) {
    answerBrainstorm(runId, questionId, answer);
  }
}

describe.each(Object.keys(DEMO_APPS) as DemoAppName[])("local demo application %s", (name) => {
  const expected = DEMO_APPS[name];
  it("imports with real blockers, pending proposals, and fixable documentation drift", async () => {
    const { imported, report } = await importDemo(name);
    expect(Object.keys(imported.files).length).toBeGreaterThan(8);
    expect(report.verdict).toBe("blocked");
    expect(report.findings).toHaveLength(expected.findings);
    expect(report.findings.every((finding) => finding.autofix)).toBe(true);
    expect(report.documentationDrift.driftCount).toBe(expected.drift);
    expect(report.documentationDrift.findings.every((finding) => finding.kind === "undocumented_endpoint")).toBe(true);
    expect(report.brainstormItems.filter((item) => item.stage === "propose")).toHaveLength(expected.proposals);
    expect(report.brainstormItems.filter((item) => item.stage === "brainstorm")).toHaveLength(expected.explore);
  });

  it("runs one real OpenSpec proposal from blocked scan to archived, clean static verification", { timeout: 15_000 }, async () => {
    const { imported, report } = await importDemo(name);
    const { run } = startWorkflow({
      projectName: imported.name,
      taskSummary: `${report.counts.blockers} blockers, ${report.counts.warnings} warning, ${report.documentationDrift.driftCount} drift items`,
      findings: report.findings.map((finding) => ({
        ...(finding.id ? { id: finding.id } : {}),
        ruleId: finding.ruleId,
        title: finding.title,
        severity: finding.severity,
        file: finding.file,
      })),
      routes: routed(),
      routingConfig: createRoutingConfig(),
      files: imported.files,
      scanOptions: { runDeploymentPreflight: true, runDocumentationDrift: true },
    });

    completeInterview(run.id);
    const proposed = createProposal(run.id);
    expect(proposed.proposal?.title).toMatch(/Fix \d+ findings/);
    expect(proposed.proposal?.tasks.some((task) => task.kind === "docs")).toBe(true);
    expect(proposed.openspec?.validation?.valid).toBe(true);

    decideProposal(run.id, true, proposed.proposal!.fingerprint);
    const executed = executeProposal(run.id);
    expect(executed.status).toBe("executed");
    expect(executed.report.score).toBe(100);
    expect(executed.report.findings).toHaveLength(0);
    expect(executed.execution?.verification.status).toBe("passed");
    expect(executed.execution?.remainingFindings).toHaveLength(0);
    expect(executed.drift?.driftCount).toBe(0);
    expect(executed.execution?.docChanges.length).toBeGreaterThan(0);
    expect(executed.openspec?.evidence?.status).toBe("passed");

    const driftChecked = runDriftCheck(run.id);
    expect(driftChecked.drift?.driftCount).toBe(0);
    const archived = archiveRun(run.id);
    expect(archived.openspec?.archive?.relativePath).toContain("openspec/changes/archive/");
    expect(runStore.getEvents(run.id)?.some((event) => event.type === "run.archived")).toBe(true);
  });
});

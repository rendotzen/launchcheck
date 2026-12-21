import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "../server/engine/demo.js";
import { scanFiles } from "../server/engine/scanner.js";
import { createRoutingConfig, resolveAllStageRoutes, type RoutedStage } from "../server/routing/policy.js";
import { RunStore } from "../server/runner/store.js";

function routed(): RoutedStage[] {
  return resolveAllStageRoutes(createRoutingConfig()).filter((route): route is RoutedStage => route.status === "routed");
}

function createStoredRun(store: RunStore) {
  const now = new Date().toISOString();
  return store.createRun({
    projectName: "Tasklight",
    taskSummary: "4 blockers and 1 warning",
    findings: [{ ruleId: "PKG_START", title: "Missing start script", severity: "blocker", file: "package.json" }],
    routes: routed(),
    routingConfig: createRoutingConfig(),
    files: DEMO_FILES,
    report: scanFiles(DEMO_FILES),
    brainstorm: { status: "in_progress", questions: [], answers: [], notes: null, startedAt: now, completedAt: null },
  });
}

describe("runner event store", () => {
  it("records real events and replays them by sequence", () => {
    const store = new RunStore();
    const { run } = createStoredRun(store);
    store.appendEvent(run.id, "run.queued", {}, "queued");
    store.appendEvent(run.id, "routing.resolved", { routes: routed() });
    expect(store.getRun(run.id)?.status).toBe("brainstorming");
    expect(store.getEvents(run.id)?.map((event) => event.type)).toEqual(["run.queued", "routing.resolved"]);
    expect(store.getEvents(run.id)?.map((event) => event.seq)).toEqual([1, 2]);
    expect(store.getEvents(run.id, 1)?.map((event) => event.seq)).toEqual([2]);
  });

  it("supports reconnecting subscribers and replaying only later events", () => {
    const store = new RunStore();
    const { run } = createStoredRun(store);
    const received: number[] = [];
    const unsubscribe = store.subscribe(run.id, (event) => received.push(event.seq));
    store.appendEvent(run.id, "stage.started", { message: "Brainstorm started" }, "active", "brainstorm");
    store.appendEvent(run.id, "stage.completed", { message: "Brainstorm complete" }, "completed", "brainstorm");
    unsubscribe();
    store.appendEvent(run.id, "drift.checked", { message: "Drift checked" }, "completed", "drift");
    expect(received).toEqual([1, 2]);
    expect(store.getEvents(run.id, 2)?.map((event) => event.type)).toEqual(["drift.checked"]);
  });

  it("publishes monotonic full-status snapshots whenever runs change", () => {
    const store = new RunStore();
    const snapshots: Array<{ revision: number; runs: Array<{ id: string; status: string; eventCount: number }> }> = [];
    const unsubscribe = store.subscribeRuns((snapshot) => snapshots.push(snapshot));
    const { run } = createStoredRun(store);
    store.updateRun(run.id, (record) => { record.status = "proposed"; });
    store.appendEvent(run.id, "proposal.created", { title: "Proposal" });
    unsubscribe();
    store.appendEvent(run.id, "run.completed", {});

    expect(snapshots.length).toBe(3);
    expect(snapshots.map((snapshot) => snapshot.revision)).toEqual([1, 2, 3]);
    expect(snapshots[0].runs[0]).toMatchObject({ id: run.id, status: "brainstorming", eventCount: 0 });
    expect(snapshots[1].runs[0]).toMatchObject({ id: run.id, status: "proposed", eventCount: 0 });
    expect(snapshots[2].runs[0]).toMatchObject({ id: run.id, status: "proposed", eventCount: 1 });
    expect(store.snapshot()).toMatchObject({ revision: 4 });
    expect(store.snapshot().runs[0].eventCount).toBe(2);
    expect(new RunStore().instanceId).not.toBe(store.instanceId);
  });
});

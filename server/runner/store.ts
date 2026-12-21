import { randomUUID } from "node:crypto";
import type { ScanReport, FileMap } from "../engine/types.js";
import type { RoutedStage, RoutingConfig } from "../routing/policy.js";
import { isRunnerEventType, type RunnerEvent, type RunnerEventType, type WorkflowState } from "./events.js";
import type { BrainstormState, RunFinding, RunRecord, RunSummary } from "./types.js";
import type { OpenSpecRunState } from "../openspec/types.js";

export type { RunFinding, RunRecord, RunSummary } from "./types.js";

export interface RunCreateInput {
  id?: string;
  projectId?: string | null;
  projectName: string;
  taskSummary: string;
  findings: RunFinding[];
  routes: RoutedStage[];
  routingConfig: RoutingConfig;
  files: FileMap;
  report: ScanReport;
  brainstorm: BrainstormState;
  openspec?: OpenSpecRunState | null;
}

type Listener = (event: RunnerEvent) => void;
type SnapshotListener = (snapshot: RunStoreSnapshot) => void;

export interface RunStoreSnapshot {
  /** Identifies one server process so clients can detect a restart and accept revision zero again. */
  instanceId: string;
  revision: number;
  runs: RunSummary[];
}

export class RunStore {
  readonly instanceId = randomUUID();
  private readonly runs = new Map<string, RunRecord>();
  private readonly events = new Map<string, RunnerEvent[]>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly snapshotListeners = new Set<SnapshotListener>();
  private revision = 0;

  createRun(input: RunCreateInput): { run: RunRecord; events: RunnerEvent[] } {
    const now = new Date().toISOString();
    const id = input.id ?? `run_${randomUUID()}`;
    const run: RunRecord = {
      id,
      projectId: input.projectId ?? null,
      projectName: input.projectName,
      taskSummary: input.taskSummary,
      findings: input.findings,
      status: "brainstorming",
      routes: input.routes,
      routingConfig: input.routingConfig,
      createdAt: now,
      updatedAt: now,
      eventCount: 0,
      files: { ...input.files },
      report: input.report,
      brainstorm: input.brainstorm,
      proposal: null,
      execution: null,
      drift: null,
      archive: null,
      openspec: input.openspec ?? null,
    };
    this.runs.set(id, run);
    this.events.set(id, []);
    this.publishSnapshot();
    return { run: structuredClone(run), events: [] };
  }

  getRun(id: string): RunRecord | undefined {
    const run = this.runs.get(id);
    return run ? structuredClone(run) : undefined;
  }

  updateRun(id: string, updater: (run: RunRecord) => void): RunRecord {
    const run = this.runs.get(id);
    if (!run) throw Object.assign(new Error("Run not found."), { status: 404, code: "RUN_NOT_FOUND" });
    updater(run);
    run.updatedAt = new Date().toISOString();
    this.publishSnapshot();
    return structuredClone(run);
  }

  listRuns(): RunSummary[] {
    return this.buildSummaries();
  }

  /** A monotonic full snapshot used by the browser's global run-status stream. */
  snapshot(): RunStoreSnapshot {
    return { instanceId: this.instanceId, revision: this.revision, runs: this.buildSummaries() };
  }

  subscribeRuns(listener: SnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    return () => { this.snapshotListeners.delete(listener); };
  }

  private buildSummaries(): RunSummary[] {
    return [...this.runs.values()]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map((run) => ({
        id: run.id,
        projectId: run.projectId,
        projectName: run.projectName,
        taskSummary: run.taskSummary,
        findings: run.findings,
        status: run.status,
        routes: run.routes,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
        eventCount: run.eventCount,
        score: run.execution?.report.score ?? run.report?.score ?? null,
        archived: Boolean(run.archive),
        driftCount: run.drift?.driftCount ?? run.report?.documentationDrift.driftCount ?? null,
        proposalTitle: run.proposal?.title ?? null,
        openspecChangeId: run.openspec?.changeId ?? null,
        openspecValidated: run.openspec?.validation?.valid === true,
        openspecArchivedAs: run.openspec?.archive?.archivedAs ?? null,
        executionSummary: run.execution
          ? {
            verificationStatus: run.execution.verification.status,
            applied: run.execution.applied.length,
            docChanges: run.execution.docChanges.length,
            iterations: run.execution.iterations.length,
            stopReason: run.execution.stopReason,
          }
          : null,
      }));
  }

  private publishSnapshot(): void {
    this.revision += 1;
    if (this.snapshotListeners.size === 0) return;
    const snapshot = this.snapshot();
    for (const listener of this.snapshotListeners) {
      try { listener(snapshot); } catch { /* A disconnected stream must never break workflow state changes. */ }
    }
  }

  countQueued(): number {
    return [...this.runs.values()].filter((run) => run.status === "queued").length;
  }

  countActive(): number {
    const finished = new Set(["archived", "failed", "stopped", "cancelled"]);
    return [...this.runs.values()].filter((run) => !finished.has(run.status)).length;
  }

  appendEvent(
    runId: string,
    type: RunnerEventType,
    data: Record<string, unknown> = {},
    state?: WorkflowState,
    stage?: RunnerEvent["stage"],
  ): RunnerEvent {
    const run = this.runs.get(runId);
    const events = this.events.get(runId);
    if (!run || !events) throw Object.assign(new Error("Run not found."), { status: 404, code: "RUN_NOT_FOUND" });
    if (!isRunnerEventType(type)) throw Object.assign(new Error("Unknown runner event type."), { status: 400, code: "RUNNER_EVENT_INVALID" });
    const event: RunnerEvent = {
      schemaVersion: 1,
      id: `evt_${randomUUID()}`,
      runId,
      seq: events.length + 1,
      type,
      at: new Date().toISOString(),
      ...(stage ? { stage } : {}),
      ...(state ? { state } : {}),
      data,
    };
    events.push(event);
    run.updatedAt = event.at;
    run.eventCount = events.length;
    for (const listener of this.listeners.get(runId) ?? []) listener(structuredClone(event));
    this.publishSnapshot();
    return structuredClone(event);
  }

  getEvents(id: string, afterSeq = 0): RunnerEvent[] | undefined {
    const events = this.events.get(id);
    if (!events) return undefined;
    return events.filter((event) => event.seq > afterSeq).map((event) => structuredClone(event));
  }

  subscribe(runId: string, listener: Listener): () => void {
    const listeners = this.listeners.get(runId) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(runId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(runId);
    };
  }
}

export const runStore = new RunStore();

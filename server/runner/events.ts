import type { RoutedStage, RoutingStageId } from "../routing/policy.js";

export const RUNNER_EVENT_TYPES = [
  "run.queued",
  "routing.resolved",
  "run.started",
  "openspec.change.created",
  "openspec.validated",
  "openspec.archived",
  "verification.evidence.recorded",
  "brainstorm.question",
  "brainstorm.answered",
  "brainstorm.completed",
  "proposal.created",
  "proposal.approved",
  "proposal.rejected",
  "stage.started",
  "agent.output",
  "agent.status",
  "iteration.started",
  "iteration.completed",
  "stage.completed",
  "stage.failed",
  "stage.retried",
  "drift.checked",
  "verification.passed",
  "verification.failed",
  "run.archived",
  "run.completed",
  "run.stopped",
  "run.cancelled",
] as const;

export type RunnerEventType = (typeof RUNNER_EVENT_TYPES)[number];

export type WorkflowState =
  | "pending"
  | "queued"
  | "routed"
  | "active"
  | "awaiting_user"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "skipped"
  | "archived"
  | "stopped";

export type RunStatus =
  | "queued"
  | "brainstorming"
  | "brainstormed"
  | "proposed"
  | "approved"
  | "executing"
  | "executed"
  | "archived"
  | "needs_attention"
  | "failed"
  | "stopped"
  | "cancelled";

/** Events are emitted by trusted server/runner code, never by the browser. */
export interface RunnerEvent<T extends Record<string, unknown> = Record<string, unknown>> {
  schemaVersion: 1;
  id: string;
  runId: string;
  seq: number;
  type: RunnerEventType;
  at: string;
  stage?: RoutingStageId;
  state?: WorkflowState;
  data: T;
}

export interface RoutingResolvedData {
  routes: RoutedStage[];
}

export function isRunnerEventType(value: unknown): value is RunnerEventType {
  return typeof value === "string" && (RUNNER_EVENT_TYPES as readonly string[]).includes(value);
}

/** Browser-side reconstruction uses the same mapping as the server. */
export function stageStateFromEvent(event: { type: RunnerEvent["type"]; state?: WorkflowState; stage?: RoutingStageId; data: Record<string, unknown> }): Partial<Record<RoutingStageId, WorkflowState>> {
  if (event.type === "routing.resolved") {
    const routes = (event.data as Partial<RoutingResolvedData>).routes;
    if (!Array.isArray(routes)) return {};
    return Object.fromEntries(routes.filter((route) => route.status === "routed").map((route) => [route.stage, "routed" as const]));
  }
  if (!event.stage || !event.state) return {};
  return { [event.stage]: event.state };
}

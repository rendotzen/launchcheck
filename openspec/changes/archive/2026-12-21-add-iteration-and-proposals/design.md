# Design

## Context

See proposal.md — Why. Execute currently performs one deterministic repair pass and stops. The routing configuration already has an Execute `maxAttempts` value (default 2, validated from 1 to 5), so the workflow can reuse that as the bounded iteration limit without adding a second setting.

## Goals / Non-Goals

**Goals:**
- Re-run OpenSpec verification while automatic repairs or fixable drift remain.
- Keep each iteration evidence-backed and visible to the user.
- Never loop indefinitely or claim manual findings are automatically fixed.

**Non-Goals:**
- Automatically resolve manual findings that have no deterministic repair.
- Run arbitrary uploaded-project build or runtime checks.

## Decisions

- Extract `decideNextIteration` as a pure policy function for deterministic tests.
- Preserve cumulative `applied` and `docChanges` in the final execution while storing per-iteration records separately.
- Emit `iteration.started` and `iteration.completed` events and update run state after each pass so SSE clients see progress.
- Keep the routing stage named **Propose**; only dynamic proposal surfaces switch to **Proposals** when pending items exist.

## Risks / Trade-offs

- Deterministic repairs often finish in one pass; the loop is most useful when later passes reveal additional fixable work or when a prior pass is blocked. Iteration history remains explicit so judges can see the actual number of attempts.

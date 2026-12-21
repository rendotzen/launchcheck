# Proposal

## Why

The workflow currently executes once and stops after a failed verification, even when another safe OpenSpec repair pass could fix the issue. Users also see the verb **Propose** in places where pending proposal objects should be labelled **Proposals**.

## What Changes

- Run Execute as a bounded OpenSpec iteration loop using the configured Execute attempt limit.
- Apply remaining in-scope safe fixes and documentation repairs on each iteration, then re-scan, update OpenSpec tasks, and rewrite `verification.json`.
- Stop on pass, no progress, manual-only findings, OpenSpec block, or the configured limit.
- Record every iteration in the run, event stream, evidence file, and Workflow drawer.
- Show **Proposals** instead of **Propose** when proposals are pending on the Workflow board, Overview circle, Find and Fix group, and Analytics queue.

## Capabilities

### New Capabilities

- `workflow-iteration`: Defines bounded OpenSpec Execute iterations, iteration evidence, and pending-proposal UI labels.

### Modified Capabilities

## Impact

- Updates `server/runner/workflow.ts`, runner types/events/store, and `server/openspec/types.ts`.
- Updates `WorkflowView`, `OverviewView`, `FindFixView`, `AnalyticsView`, and `Landing`.
- Adds iteration policy tests and updates browser assertions.

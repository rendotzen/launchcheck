# workflow-iteration Specification

## Purpose

Defines bounded iterative execution for OpenSpec workflow runs and the user-facing Proposals label when proposal work is pending.

## Requirements

### Requirement: Bounded Execute iteration loop
Execute SHALL iterate the OpenSpec repair workflow up to the configured Execute attempt limit and SHALL stop when verification passes or further iteration cannot help.

#### Scenario: Retry after progress with automatic work remaining
- **WHEN** an Execute iteration makes progress but in-scope automatic findings or fixable drift remain
- **THEN** Execute starts another iteration until the configured limit is reached

#### Scenario: Stop without an infinite loop
- **WHEN** an iteration makes no progress, only manual findings remain, OpenSpec validation is blocked, or the iteration limit is reached
- **THEN** Execute stops and records the corresponding stop reason

#### Scenario: Passing iteration
- **WHEN** an iteration passes static and OpenSpec verification with complete tasks
- **THEN** Execute stops immediately with status passed

### Requirement: Iteration evidence and history
The runner SHALL record every Execute iteration in `verification.json`, server events, and the Workflow run drawer.

#### Scenario: Evidence contains iteration history
- **WHEN** Execute runs one or more iterations
- **THEN** `verification.json` contains the current iteration, maximum iterations, and per-iteration applied, remaining, drift, OpenSpec, and bundle results

#### Scenario: UI shows iteration progress
- **WHEN** a user opens an executed or failed run drawer
- **THEN** the UI lists each iteration and its pass or needs-attention result

### Requirement: Pending proposals label
The UI SHALL display **Proposals** instead of **Propose** wherever pending proposal items are shown, while the routing stage remains **Propose**.

#### Scenario: Pending proposals exist
- **WHEN** the Workflow board, Overview circle, Find and Fix group, or Analytics queue has pending proposal items
- **THEN** its label reads **Proposals**

#### Scenario: No pending proposals exist
- **WHEN** a dynamic proposal surface has no pending proposal items
- **THEN** it falls back to the stage name **Propose**

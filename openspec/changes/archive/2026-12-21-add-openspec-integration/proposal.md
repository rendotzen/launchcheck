# Proposal

## Why

The submission states that Spec Screen is built on Fission-AI OpenSpec, renames explore to Brainstorm and apply to Execute, enforces verification through hooks, and adds documentation drift protection. That statement must be backed by the real OpenSpec CLI and by enforced evidence rather than UI labels or agent claims.

## What Changes

- Add `@fission-ai/openspec` 2.4.1 as a runtime dependency and execute its real CLI for change creation, strict validation, apply instructions, and archive.
- Map OpenSpec `explore` to **Brainstorm** and `apply` to **Execute** in the workflow engine, UI, and command wrappers.
- Configure lifecycle hooks for `change.apply.completed` and `change.archive.before`.
- Require a runner-generated `verification.json` with a matching bundle id before Archive.
- Enforce documentation drift as an Archive gate and keep the project README endpoint list aligned with the Express routes.

## Capabilities

### New Capabilities

- `openspec-integration`: Defines real OpenSpec CLI execution, stage aliases, lifecycle hook enforcement, verification evidence, and documentation drift gating.

### Modified Capabilities

## Impact

- Adds the OpenSpec dependency, `openspec/config.yaml`, real spec artifacts, and CLI wrapper/verification scripts.
- Changes workflow runs to create and archive real OpenSpec changes in an isolated workspace.
- Strengthens Archive so it requires passing verification evidence, complete OpenSpec tasks, valid OpenSpec artifacts, and zero documentation drift.
- Updates Workflow and Settings views to show the OpenSpec version, change id, artifacts, hooks, evidence, and archive record.

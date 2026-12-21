# Design

## Context

See proposal.md — Why. Spec Screen already had deterministic scan, fix, and drift logic, but its workflow did not invoke the real OpenSpec framework. The integration adds a thin adapter around `@fission-ai/openspec` rather than reimplementing OpenSpec artifacts.

## Goals / Non-Goals

**Goals:**
- Execute the installed OpenSpec CLI in a real project root.
- Produce valid `proposal.md`, delta specs, `design.md`, and `tasks.md`.
- Load lifecycle actions from OpenSpec apply instructions and enforce them in the runner.
- Keep uploaded user files untouched by using an isolated temporary workspace.

**Non-Goals:**
- Run arbitrary uploaded dependency installs or applications during workflow verification.
- Replace OpenSpec's own archive validation with a custom parser.

## Decisions

- Spawn the installed CLI with an isolated XDG config/data directory so runs do not mutate the user's global OpenSpec state.
- Use a deterministic `spec-driven` change id derived from the project name and run id.
- Write `verification.json` and `drift.json` into the change directory so judges can inspect the exact evidence.
- Make Archive require passing evidence, `all_done` OpenSpec apply state, and zero documentation drift.

## Risks / Trade-offs

- CLI startup adds latency to workflow actions; the trade-off is authentic OpenSpec validation and archive behavior.
- Uploaded projects receive static and OpenSpec verification, not arbitrary runtime execution; build, tests, runtime, and browser checks remain explicitly `not_run`.

# Tasks

## 1. Iteration engine

- [x] 1.1 Implement `decideNextIteration` and the bounded Execute loop using `routingConfig.stages.execute.maxAttempts`; verify with `tests/iteration.test.ts`.
- [x] 1.2 Record iteration history in `verification.json`, run summaries, events, and the Workflow run drawer; verify with unit and browser tests.

## 2. Proposals wording

- [x] 2.1 Show **Proposals** when pending proposal items exist in Workflow, Overview, Find and Fix, and Analytics, while keeping **Propose** in routing settings.
- [x] 2.2 Update browser assertions for the dynamic label and verify `npm run test:e2e`.

## 3. Verification and archive

- [x] 3.1 Run `npm run openspec:verify -- --change add-iteration-and-proposals` and verify build, tests, and strict OpenSpec validation pass.
- [x] 3.2 Run `npm run openspec:drift -- --change add-iteration-and-proposals` and archive through the real OpenSpec CLI.

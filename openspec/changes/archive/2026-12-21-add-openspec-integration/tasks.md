# Tasks

## 1. OpenSpec integration

- [x] 1.1 Add `@fission-ai/openspec` 2.4.1 and verify `openspec lifecycle actions --json` resolves the project hooks.
- [x] 1.2 Implement real change creation, strict validation, apply instructions, and archive in the workflow runner and verify with `npm test`.
- [x] 1.3 Add Brainstorm and Execute stage aliases to the workflow API/UI and verify the mapping appears in the OpenSpec panel and run drawer.

## 2. Verification and drift gates

- [x] 2.1 Write and verify runner-generated `verification.json` evidence with a matching bundle id.
- [x] 2.2 Block Archive when evidence is missing, failed, tasks are incomplete, or documentation drift remains; verify with unit tests.
- [x] 2.3 Document all implemented Express routes and verify `npm run openspec:drift -- --change add-openspec-integration` exits 0.

## 3. End-to-end validation

- [x] 3.1 Run `npm run openspec:verify -- --change add-openspec-integration` and verify build, tests, and strict OpenSpec validation pass.
- [x] 3.2 Archive this change through the real OpenSpec CLI and verify the main spec is created.

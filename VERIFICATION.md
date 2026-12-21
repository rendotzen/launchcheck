# Verification policy

## Current implementation

### Standalone fix API (`POST /api/fix`)

`POST /api/fix` applies deterministic edits, rescans the resulting files, and
returns `verification` for that exact bundle. Its fingerprint includes every
supplied path and text content. The fingerprint is an identity check, not a
signature or proof that code ran.

- Remaining static findings produce `blocked`, including warnings.
- Otherwise the result is `awaiting_runtime`, never `verified`.
- Build, acceptance/regression tests, startup/health, and browser checks are
  explicitly `not_run`.
- `canClaimFixed` and `canArchive` are always false in this static-only flow.
- Per-change results retain the original finding ID and show whether that
  finding is still detected. A partially applied edit is not a resolved issue.
- Client-supplied verification claims are ignored. The AI advisor cannot set
  these fields.
- The UI displays applied changes separately from verification, exports the
  verification JSON, clears it on restore/new scan, and ignores late responses
  from a superseded project request.

### Workflow execution (`POST /api/runs/:id/execute`)

The in-process workflow runner executes an approved proposal, invokes the real
Fission-AI OpenSpec 2.4.1 CLI, and returns a static-only verification receipt
for the exact resulting bundle:

- Propose writes `proposal.md`, a delta spec, `design.md`, and `tasks.md` in the
  run's isolated OpenSpec workspace and requires `openspec validate <change> --strict --json`
  to pass before approval is possible.
- Execute loads `openspec instructions apply --change <change> --json`, including
  the configured `verify-evidence` lifecycle action from `change.apply.completed`.
- Only in-scope safe fixes are applied; manual findings stay listed.
- If the brainstorm included drift, deterministic documentation repairs run
  (undocumented endpoints appended to the README; a missing README is created)
  and drift is re-checked.
- The bundle is re-scanned. A receipt is `passed` when no in-scope automatic fix
  remains and, when included and applied, no deterministic drift item remains.
- Checks for `static`, `openspec`, and (when included) `drift` are recorded as
  `passed` or `failed`; `build`, `tests`, `runtime`, and `browser` are always
  `not_run` for uploaded bundles.
- Execute marks OpenSpec tasks complete only after the static, OpenSpec, and
  included-drift checks pass, then writes `openspec/changes/<change>/verification.json`
  with the exact bundle id, OpenSpec validity, apply state, lifecycle hook ids,
  and check results.
- `canClaimFixed` and `canArchive` are true only for a passing receipt with
  matching evidence. They certify the static and OpenSpec checks, not runtime behavior.
- A propose-only run (the brainstorm chose not to apply changes) records no
  edits and fails verification, so Archive stays locked.
- `POST /api/runs/:id/archive` is rejected with `ARCHIVE_BLOCKED` unless the
  run has passing verification evidence for the current bundle, OpenSpec apply
  state is `all_done`, and a final documentation drift check reports zero items.
- Archive then runs the real `openspec archive <change> --yes --json` command,
  merges delta specs into the main specs, and records the archived path and
  spec-merge totals. Archived runs retain a summary noting build, runtime, and
  browser checks were not run.
- For the Spec Screen repository itself, `npm run openspec:verify -- --change <id>`
  actually runs `npm run build`, `npm test`, and `openspec validate <id> --strict --json`
  before writing evidence; `npm run openspec:drift -- --change <id>` compares
  project docs with implemented routes and validates the change.

The trusted Tasklight regression test installs, builds and runs that fixture,
then exercises it in Chrome. That developer test does not certify any uploaded
bundle and does not change its verification state.

## Honest boundary

There is **no uploaded-project build, runtime, or browser execution runner**.
The workflow runner edits and re-scans source in an isolated temporary workspace
and invokes real OpenSpec validation; it does not install dependencies, start
the uploaded application, or exercise a browser. Deployment preflight is a
separate opt-in static check and reports `not_run` when skipped. Neither a
passed preflight nor a passing workflow receipt can claim runtime verification,
and uploaded code is never executed. OpenSpec lifecycle actions upstream are
instructions, not policy gates; Spec Screen's server-side evidence, task, and
drift checks enforce the archive boundary.

## Required workflow when a runtime execution runner is connected

1. Before apply, record the issue, approved acceptance scenarios, relevant
   regression checks, and the exact code revision. Reproduce the original
   failure where possible. A missing baseline must be reported explicitly.
2. After apply, build a fresh artifact from the changed revision. Run the
   required tests and start the application in the local isolated runner.
3. A reviewer with fresh context receives the accepted scenarios, current code,
   and runnable app. It must inspect actual behavior rather than accept the
   implementer's completion message.
4. For UI-affecting fixes, use a browser to perform the real user journey and
   assert visible results plus relevant network responses. Test negative paths
   and reload/persistence when the requirement calls for them. HTTP 200, a
   screenshot, or absence of console errors alone is insufficient.
5. Store runner-generated evidence: scenario ID, revision/artifact identity,
   environment, commands/actions, exit status or assertions, timestamps, and
   redacted logs/screenshots. Agent prose and task checkmarks are not evidence.
6. Compute completion on the server using trusted runner events. Every required
   check must pass for the current revision, with no unresolved findings in the
   change's scope. Missing, skipped, failed, stale or unavailable checks block
   completion. Code changes invalidate prior evidence. The agent must not be
   able to edit the gate or silently weaken acceptance criteria.
7. Only then may the archive action present the change as verified against
   those scenarios.
8. On failure, keep the change open with the observed failure. Allow bounded
   repair attempts under the user's budget, then stop with `needs_attention`.

Separate implementation, verified behavior, deployment and live health states.
Even successful checks establish only the tested scope and environment; they
are not a guarantee that no bugs remain.

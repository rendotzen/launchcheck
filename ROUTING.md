# Stage routing and the in-process workflow runner

Spec Screen runs the full OpenSpec workflow for each connected project:
**Brainstorm → Propose → Execute → Verify → Archive**, with **Drift**
available as an option before, during, or after a run. Every stage is executed
by the in-process Spec Screen server runner and records real server events.
The runner invokes the installed **Fission-AI OpenSpec 2.4.1 CLI** for real
change creation, strict artifact validation, apply instructions, and archive.
Spec Screen maps OpenSpec `explore` to **Brainstorm** and `apply` to
**Execute** in its UI, API, and wrapper scripts.
The Workflow board shows the same lifecycle as **Brainstorm**, **Propose**,
**Execute**, **Verify**, **Drift**, and **Archived** columns; a run moves to
**Verify** once Execute records a passing static verification receipt, and
Archive unlocks from there.

## Implemented now

- **Real OpenSpec CLI execution:** each run gets an isolated temporary workspace with a real `openspec/` root and a change created by `openspec new change`. Propose writes `proposal.md`, a delta spec, `design.md`, and `tasks.md`, then runs `openspec validate <change> --strict --json`. Execute loads `openspec instructions apply --change <change> --json`. Archive runs `openspec archive <change> --yes --json` and records the archived path and spec merge totals.
- **Brainstorm / Execute stage aliases:** OpenSpec `explore` is presented as Brainstorm and OpenSpec `apply` as Execute. `npm run openspec:brainstorm` and `npm run openspec:execute` expose the same aliases at the command line.
- **Lifecycle hooks:** `openspec/config.yaml` defines `verify-evidence` on `change.apply.completed` and `drift-gate` on `change.archive.before`. Spec Screen loads these actions from OpenSpec and enforces their results in the runner. Upstream OpenSpec lifecycle actions are instructions, not policy gates, so Spec Screen's Archive gate is what actually blocks incomplete or unverified work.
- **Verification evidence:** Execute writes `openspec/changes/<change>/verification.json` with the exact bundle id, OpenSpec validity, apply state, lifecycle hooks, and check results. Archive rejects missing, failed, or bundle-mismatched evidence.
- **Documentation drift gate:** Archive always runs a final documentation drift check and rejects the archive when drift remains, even if static repairs passed.
- **Five fixed stage names:** Brainstorm, Propose, Execute, Archive, and Drift.
- **Manual stage locks by default:** Brainstorm and Propose use Kimi K3.1 Pro;
  Execute uses DeepSeek V4.1 Flash; Archive and Drift are fixed application
  actions with no model call.
- **Nexus connection in Settings:** paste a Nexus API key and press
  **Play · Models** to fetch every model available to that account into a
  right-side model drawer. The key stays in server memory for the current
  session, is never written to browser storage, and is returned only as a
  masked hint. `NEXUS_API_KEY` or `FIREWORKS_API_KEY` can be configured on the
  server instead.
- **Decision model API selection:** choose **Jev** or **Drex** for Smart
  Routing. The choice is validated and stored with the routing configuration.
- **Manual efficient routing:** the most customizable preset keeps each model
  stage on an explicit manual lock with per-stage model and attempt controls.
- **Smart Routing policy validation:** the schema supports Smart Routing with a
  decision-model response, a selected Jev/Drex decision API, and a per-stage
  fallback. No Jev or Drex decision call is made yet, so Smart stages currently
  use the configured fallback.
- **Exact model policy:** only `kimi-latest` and `deepseek-v4p1-flash-1214` are
  accepted. Nexus Auto, Ultra-fast variants, and every other model are rejected
  before routing.
- **Server-side invariants:** fixed stages ignore router output; decisions
  cannot escape the allowlist, use an unavailable model, change stage, or exceed
  configured attempts; an unavailable fixed model pauses instead of being
  silently replaced.
- **OpenSpec project artifacts:** the repository contains `openspec/config.yaml`, the merged `openspec/specs/openspec-integration/spec.md`, and the archived change `openspec/changes/archive/2026-12-21-add-openspec-integration/` with its verification and drift evidence. `npm run openspec:verify` builds, tests, validates, and writes evidence; `npm run openspec:drift` checks docs against implemented routes and validates the change.
- **Brainstorm interviews the user:** `POST /api/runs` scans the supplied bundle
  and starts a questionnaire (goal, finding scope, drift inclusion, execution
  mode, optional free-form notes). Answers are submitted one question at a time
  to `POST /api/runs/:id/brainstorm/answers`; choosing “Something else” or “Let
  me choose” adds a follow-up text question. The interview completes only after
  every question is answered or explicitly skipped, and its notes are the only
  input Propose uses.
- **Approval-bound proposals:** `POST /api/runs/:id/propose` turns the
  brainstorm notes and scan report into a scoped proposal with acceptance
  criteria, tasks, files, and a SHA-256 fingerprint.
  `POST /api/runs/:id/proposal/decision` approves or rejects it only when the
  supplied fingerprint matches the current proposal.
- **Deterministic execution with bounded iteration:** `POST /api/runs/:id/execute` requires an approved proposal and runs the OpenSpec repair loop up to `routingConfig.stages.execute.maxAttempts` iterations (default 2, maximum 5). Each iteration applies only the remaining in-scope safe fixes, optionally updates README drift, re-scans, marks OpenSpec tasks only after checks pass, and rewrites `verification.json`. The loop stops on pass, no progress, manual-only findings, OpenSpec block, or the limit. Execute never modifies the original project files on disk; it writes only the run's isolated temporary workspace.
- **Pending proposal wording:** the Workflow column, Overview circle, Find and Fix group, and Analytics queue show **Proposals** when proposals are pending, and fall back to **Propose** when none are pending. The routing stage remains **Propose**.
- **Archive gate:** `POST /api/runs/:id/archive` succeeds only after Execute has
  produced passing verification evidence for the current bundle, OpenSpec tasks
  are complete, and the final documentation drift check is zero. It then calls
  `openspec archive` to merge delta specs and move the change into the OpenSpec
  archive. Propose-only, failed, stale-evidence, or drifting runs keep Archive locked.
- **Drift as an option:** `POST /api/runs/:id/drift` runs the deterministic
  documentation drift check on the run's current bundle at any time. Drift is
  also run during Propose/Execute when the brainstorm includes it.
- **Optional deployment preflight:** scanning defaults to
  `deploymentPreflight.status: "not_run"`. Selecting **Run deployment preflight**
  in the project Overview runs static Render-contract checks and reports
  `passed` or `failed`. It never contacts Render and does not change the runtime
  verification boundary.
- **Separate project views:** Overview owns the task breakdown, live-folder
  refresh, preflight, drift, and brainstorm prompts; Workflow owns the
  end-to-end run; Find and Fix owns grouped scan items, selection, and repairs; Settings owns stage routing
  and starting a run; Analytics compares every connected project and drills
  into detailed per-project metrics.
- **Sanitized Nexus detection:** the server reads only CLI version, sign-in
  state, model access, and approved-model availability. Email, account ID, API
  keys, and credential references are discarded. Explicit model selection
  remains `unverified` until a runner can probe it, so the UI does not enable
  inference.

## API surface

| Route | Purpose |
| --- | --- |
| `GET /api/routing` | Stage definitions, approved models, presets, and default configuration. |
| `POST /api/routing/resolve` | Validate a configuration and resolve one stage, optionally with untrusted decision output. |
| `GET /api/openspec/status` | Report the installed Fission-AI OpenSpec version, stage aliases, lifecycle hooks, and repo validation. |
| `GET /api/runner/status` | Report that the in-process runner is ready and how many runs are active. |
| `GET /api/nexus/status` | Return sanitized Nexus CLI/account capability fields plus masked API-key connection status. |
| `POST /api/nexus/key` | Verify and store a Nexus API key in server memory for this session, then return every available model. |
| `DELETE /api/nexus/key` | Remove the session Nexus API key. |
| `POST /api/nexus/models` | Refresh the available-model catalog using the configured server or session key. |
| `POST /api/runs` | Validate routes and the bundle, create a real OpenSpec change in an isolated workspace, then start Brainstorm. |
| `GET /api/runs` | Return the run-status snapshot (`instanceId`, monotonic `revision`, and run summaries with status, score, archived flag, drift count). |
| `GET /api/runs/events` | Server-sent snapshot stream (`event: runs`) pushed whenever any run changes, so Overview, Find and Fix, and Analytics counts stay fresh without polling. |
| `GET /api/runs/:id` | Return the run (including brainstorm, proposal, execution, drift, archive) and its events. |
| `GET /api/runs/:id/events` | Server-sent event stream with sequence replay and `Last-Event-ID` support. |
| `POST /api/runs/:id/brainstorm/answers` | Record one interview answer; may add or remove a follow-up question. |
| `POST /api/runs/:id/propose` | Write OpenSpec artifacts, run strict OpenSpec validation, and build the approval-bound proposal. |
| `POST /api/runs/:id/proposal/decision` | Approve or reject a proposal; requires the matching fingerprint. |
| `POST /api/runs/:id/execute` | Load OpenSpec apply instructions and hooks, apply approved deterministic changes, re-scan, write `verification.json`, and record verification. |
| `POST /api/runs/:id/drift` | Run the documentation drift check on the run's current bundle. |
| `POST /api/runs/:id/archive` | Require matching passing evidence, complete OpenSpec tasks, and zero drift, then run `openspec archive` and record the archive. |

`POST /api/scan` and `POST /api/fix` accept optional booleans
`runDeploymentPreflight` and `runDocumentationDrift`. When omitted or `false`,
the corresponding result is explicitly `not_run`. `POST /api/fix` also accepts
optional `findingIds` and `driftIds` arrays so the Find and Fix view can apply
only the selected deterministic code and documentation repairs in one command.

## Policy examples

A manual stage lock always wins:

```json
{
  "stage": "execute",
  "source": "manual_lock",
  "requestedModel": "deepseek-v4p1-flash-1214",
  "locked": true,
  "decisionIgnored": true,
  "maxAttempts": 2
}
```

Smart output is untrusted. A valid allowlisted decision can route a Smart stage;
an invalid, unavailable, or over-limit decision uses the configured fallback.
If the fallback is absent or unavailable, resolution returns
`status: "paused"` and `POST /api/runs` returns HTTP 409 with
`ROUTING_UNRESOLVED`.

Archive and Drift resolve as `source: "fixed_rule"` with no model call and zero
attempts, even when a decision is supplied.

## Event contract

Events are server-generated and include `schemaVersion`, `id`, `runId`, `seq`,
`type`, `at`, optional `stage` and `state`, and `data`. The server emits:

- `run.queued`, `routing.resolved`, `run.started`
- `openspec.change.created`, `openspec.validated`
- `iteration.started`, `iteration.completed`
- `brainstorm.question`, `brainstorm.answered`, `brainstorm.completed`
- `proposal.created`, `proposal.approved`, `proposal.rejected`
- `stage.started`, `stage.completed`, `stage.failed`, `stage.retried`
- `verification.evidence.recorded`, `verification.passed`, `verification.failed`
- `drift.checked`
- `openspec.archived`
- `run.archived`, `run.completed`, `run.stopped`, `run.cancelled`

The browser reconstructs stage state only from these events; it never creates
progress on a timer.

## Not implemented in this slice

- OpenSpec lifecycle actions are not upstream-enforced gates; Spec Screen enforces the two configured gates in its own runner and documents that boundary.
- Model inference for stage work. Stage routing is validated and recorded, but
  Brainstorm, Propose, Execute, and Drift are deterministic server logic; Smart
  Routing still resolves to its configured fallback.
- Jev and Drex decision API calls. The selected decision API is stored with the
  routing policy, but no decision request is sent yet.
- Pinned Nexus/agent sessions and session-record proof of the reported model.
- Build, acceptance tests, startup/health probes, and browser walkthroughs
  during Execute. Those checks remain explicitly `not_run`.
- Branching, merging, pull requests, retries, and cancellation controls.
- Durable persistence or crash recovery. Runs and events live in server memory
  and disappear on restart.
- Explicit-selection permission probing through a connected runner.

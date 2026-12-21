# Spec Screen testing guide

## Automated verification

Run the complete suite from the repository root:

```bash
npm run test:full
```

This command builds the frontend and server, runs 90 unit/API tests, and then runs twelve Spec Screen Chrome browser tests and one real repaired-Tasklight browser test.

```bash
npm test          # 90 scanner, architecture, doc-drift, routing, preflight, import, workflow, runner, Nexus, OpenSpec, and API tests
npm run test:e2e  # project sidebar, tabs, Mermaid, checks, routing, workflow interview-to-archive, mobile, stale-response, and axe scans
npm run test:repaired # trusted Tasklight: install, build, startup, API, and browser journey
npm run build     # TypeScript, Vite, and server compilation
```

The repaired-project test installs dependencies from the npm registry into a temporary directory. It executes only our checked-in fixture, never user uploads.

Coverage currently includes:

- Tasklight starts at 27/100 with four blockers and one warning.
- Five deterministic fixes change the report to 100/100 with eight passing checks.
- The original uploaded bundle is never mutated.
- Unified diffs are emitted and the ZIP/patch downloads work.
- Secret-like `VITE_*` variables are flagged and never auto-fixed.
- Only `kimi-latest` and `deepseek-v4p1-flash-1214` are accepted.
- Ultra-fast variants, Nexus Auto, and closed host models are rejected before inference.
- Missing Fireworks configuration falls back to the local rules brief.
- Manual stage locks use only Kimi K3.1 Pro or DeepSeek V4.1 Flash; fixed stages ignore router output.
- Smart decisions cannot leave the allowlist, exceed attempts, use an unavailable model, or bypass a fallback pause.
- Archive and Drift are always fixed application actions with no model call.
- Brainstorm interviews the user, adds adaptive follow-ups for custom goal or scope, and completes only after every question is answered or skipped.
- Each workflow run creates a real Fission-AI OpenSpec change in an isolated workspace; Propose writes `proposal.md`, a delta spec, `design.md`, and `tasks.md`, and strict OpenSpec validation must pass before approval.
- Propose builds scoped acceptance criteria and tasks from the brainstorm notes; approval is bound to the proposal fingerprint and OpenSpec change id.
- Execute loads `openspec instructions apply`, runs a bounded OpenSpec iteration loop (default 2, maximum 5 attempts), applies remaining in-scope safe fixes, updates undocumented README endpoints, marks OpenSpec tasks complete only after checks pass, writes `verification.json` with the exact bundle id and iteration history, and records a static-only verification receipt.
- Iteration policy stops on a pass, no progress, manual-only findings, OpenSpec block, or the configured limit; every iteration emits `iteration.started` and `iteration.completed` and appears in the run drawer.
- Pending proposals are labelled **Proposals** on the Workflow board, Overview circle, Find and Fix group, and Analytics queue; **Propose** remains the routing stage name.
- Archive stays locked until Execute passes static/OpenSpec verification, verification evidence matches the current bundle, OpenSpec apply state is `all_done`, and final documentation drift is zero; propose-only runs cannot archive.
- Archive calls the real `openspec archive` command and records the archived path and spec-merge totals.
- Drift can run independently at any time, validates the OpenSpec change, and reports undocumented endpoints; Archive blocks on any remaining drift.
- `npm run openspec:verify` runs build, tests, and strict OpenSpec validation; `npm run openspec:drift` checks docs against implemented routes.
- `openspec/config.yaml` lifecycle hooks resolve through `openspec lifecycle actions --json`: `verify-evidence` on `change.apply.completed` and `drift-gate` on `change.archive.before`.
- Demo, folder, and GitHub connections persist in browser storage and rehydrate on reload.
- Live folder and GitHub revisions re-import automatically, regenerate the Mermaid architecture, and publish workflow status snapshots over `/api/runs/events`; content hashing catches same-size edits with preserved mtimes.
- Optional deployment preflight reports `not_run` when skipped and distinct `failed` / `passed` results when selected.
- Overview renders a Mermaid architecture graph from detected routes and stack evidence, plus a project task list.
- Documentation drift checks local links, documented npm scripts, missing endpoints, and undocumented implemented routes.
- Brainstorm/Propose items are derived from open findings and drift items with summaries.
- The Tasklight demo is pre-connected on first load, labelled as a demonstration project, and ready to exercise all major views.
- The sidebar separates **Connected projects** from **Connect new project**; duplicate folder, GitHub repo, demo, or upload connections open the existing project instead of adding another entry.
- Projects can be added from local folder paths, GitHub repos/profiles, uploaded files, or the demo, and switched from the sidebar.
- Folder import is limited to local loopback requests; real `.env` files are skipped and secret-like values are redacted.
- GitHub intake accepts only GitHub URLs and lists public profile repositories for selection.
- Workflow runs emit real events (`run.queued`, `routing.resolved`, `openspec.change.created`, `openspec.validated`, `iteration.started`, `iteration.completed`, `brainstorm.question`, `brainstorm.answered`, `brainstorm.completed`, `proposal.created`, `proposal.approved`, `verification.evidence.recorded`, `verification.passed`, `drift.checked`, `openspec.archived`, `run.archived`, `run.completed`); SSE reconnect replays later sequence numbers.
- Sanitized Nexus capability output never includes email, account IDs, API keys, or credential references.
- Traversal paths, null bytes, binary content, oversized files, oversized bundles, and more than 120 files are rejected.
- Unknown API routes return 404.
- Desktop scan → brief → fix → patch → downloads → restore works end to end.
- Find and Fix populates grouped items from the overview circles; selecting a bug and a drift item and clicking **Fix selected** repairs both in one command and lists the resulting fixes.
- Mobile layout has no horizontal overflow.
- axe scans the landing page, initial report, patched report, workflow interview, executed workflow state, and routing panel.
- A clean static scan cannot claim runtime verification, including when the server contains a runtime crash.
- Partial repairs, remaining warnings, and client-supplied success claims cannot enable completion.
- Verification records identify exact bundle contents; late responses cannot overwrite a new scan.
- The workflow e2e flow checks the board shows the full OpenSpec lifecycle (Brainstorm, Propose, Execute, Verify, Drift, Archived), answers the Brainstorm interview, creates and approves a proposal, executes it, confirms the Verify receipt, runs drift, archives it, and reflects the 100/100 static result and archived count in the other views. It also verifies the OpenSpec engine card and real archive record in the run drawer.
- The generated Tasklight app builds, starts on an assigned port, rejects an empty task, and adds a task through Chrome. Reload and deep-link loading retain the task in the running server. Browser API requests use the deployed origin, with no page errors or failed requests.

## Manual production smoke test

These steps describe the current source. Until this revision is deployed, run it locally; the live site may show the previous interface.

1. Open the running build (local URL or the hosted URL after deployment).
2. Confirm **Kimi + DeepSeek · Standard only** appears and the project sidebar is visible.
3. Confirm the sidebar heading says **Connected projects** and the Tasklight **DEMO** project is already present. Expect the **Overview** tab to open first with the demonstration banner, project task rings/list, Mermaid architecture graph, and checks already populated for demonstration.
4. Click **Connect new project**. Confirm the modal says **New connection**, shows the already-connected count, and offers **Folder path**, **GitHub repo**, and **Upload files**. The demo section should say it is already connected and offer **Open connected demo**.
5. In **Project checks**, toggle **Run deployment preflight**, **Check documentation drift**, and **Brainstormed items**. Confirm they can be turned off and on, that drift lists the undocumented Tasklight routes, and that Brainstorm/Propose cards with summaries appear.
6. Open **Find and Fix**. Expect **27/100 · NOT READY**, 4 blockers, 1 warning, and 3 passed. Generate the **DeepSeek V4.1 Flash** launch brief and confirm the local fallback appears when no AI key is configured.
7. Click **Apply 5 safe fixes**. Expect **100/100 · STATIC CHECKS PASSED**, 8 passed, and **Verification incomplete · 0 verified fixes** with four **Not run** checks. Download the verification report, patched ZIP, and unified patch.
8. Open **Settings**. Confirm preflight controls are not duplicated here. Confirm the routing table lists Brainstorm, Propose, Execute, Archive, and Drift. Change **Execute mode** to **Smart + fallback** and click **Start brainstorm run**. Expect the Workflow view to open with the live event stream, five stage nodes, and the first interview question.
9. In the Workflow view, confirm the board columns read **Brainstorm, Propose, Execute, Verify, Drift, Archived**. Answer the Brainstorm interview (for example: Fix blockers and warnings, All findings, include and fix drift, apply safe fixes automatically, skip notes), click **Create proposal**, review the acceptance criteria and tasks, click **Approve proposal**, then **Execute approved proposal**. Expect the run card to move to **Verify** with a static verification receipt: 5 safe fixes applied, 1 documentation update, static score 100/100, 0 findings remaining, OpenSpec validation passed, and verification checks passed. Confirm the OpenSpec engine card shows the real change id, `explore → Brainstorm`, `apply → Execute`, `verify-evidence`, and `verification.json`. Run **Drift check** to confirm no drift, then click **Archive change** and expect the archive record with a real `openspec/changes/archive/...` path and merged specs. Open **Find and Fix** to confirm 100/100 with static verification passed, and **Overview** to see the Archived ring at 1.
10. Open **Analytics**. Confirm readiness, static pass rate, category bars, project-check status, architecture coverage, and the archived run count are shown.
11. Connect another project from a local folder path (when running locally) or upload a folder. Confirm it is added as a separate project. Reconnect the same source and confirm Spec Screen opens the existing project and reports that it is already connected.
12. Switch between both projects from the sidebar and confirm the Overview opens for each selection. Reload the page and confirm demo/folder/GitHub projects are re-imported from browser storage. Return to Tasklight, open **Find and Fix**, and click **Restore original** to return to the blocked report.

## Repaired Tasklight smoke test

```bash
unzip tasklight-patched.zip -d tasklight-test
cd tasklight-test/tasklight-patched
npm install
npm run build
PORT=43210 APP_NAME=Tasklight npm start
```

Expected results:

```bash
curl http://127.0.0.1:43210/healthz
curl http://127.0.0.1:43210/api/tasks
```

Both return HTTP 200. The root page returns the built React app and can add a task.

## Deployment API checks

```bash
curl https://launchcheck-wqvm.onrender.com/api/health
curl https://launchcheck-wqvm.onrender.com/api/demo
```

Expected health fields:

- `status: "ok"`
- `aiConfigured: true`
- allowed models: `kimi-latest` and `deepseek-v4p1-flash-1214` only

## Known limits to demonstrate honestly

- Static checks cover a supported React + Vite + Express → Render path.
- Uploaded code is read, not executed.
- A green verdict means supported rules passed; it is not a guarantee or security audit.
- Kimi and DeepSeek only explain findings. Deterministic rules decide the verdict.
- AI runtime calls go to Fireworks directly; Nexus proof comes from the Nexus-connected coding-agent workflow.
- The workflow runner is in-process and deterministic: runs and events stay in server memory and reset when the server restarts, Smart Routing resolves to its configured fallback until the decision-model call is implemented, and stage work makes no model inference.
- Execute applies deterministic fixes and documentation updates to the in-memory bundle only; it never writes to files on disk. Build, runtime, and browser checks remain not run.
- Demo, folder, and GitHub connections and routing settings are saved in browser storage; uploaded source bundles are not persisted.
- Folder-path import works only when the server is on the same machine. Hosted deployments should use uploads or public GitHub repositories.
- Documentation drift and brainstorm prompts are deterministic heuristics derived from the bundle; they are not an external specification history.

# Spec Screen

**Every change. One clear screen.**

Spec Screen is an OpenSpec command center for real codebases. It maps the architecture, separates scan findings, drift, brainstorm runs, proposals, verification, merge readiness, and archived changes, then carries approved work through deterministic execution and evidence-backed verification.

Built for the [Fireworks Ultra-fast Buildathon](https://ultra-fast-buildathon.fireworks.ai/) Indie track with **Fireworks Nexus**, with an application advisor restricted to standard **Kimi K3.1 Pro** and **DeepSeek V4.1 Flash** models. This runtime allowlist is not a claim about every model used during development. The workflow engine embeds **Fission-AI OpenSpec 2.4.1** and invokes its real CLI.

## What it does

- **Opens on the Spec Screen landing page, then enters a multi-project workspace.** The landing page introduces the full OpenSpec workflow and its **Try app** button opens the main workspace with the built-in Tasklight demo ready to use. The sidebar also keeps demo, folder, and GitHub connections available, including an older local app connected as a project for testing and demonstration. Use **Connect new project** to add a local folder path, a public GitHub repository or profile, or uploaded files; already-connected sources open the existing project instead of duplicating it. Import works for **any app**, not just the bundled demos: all common source and configuration types are accepted (JavaScript/TypeScript, Python, Go, Rust, Java, Ruby, PHP, C/C++, and more), including extensionless files such as `Dockerfile`, `Makefile`, `LICENSE`, and `README`, plus `.env.example`/`.env.sample`/`.env.template`/`.env.production` (plain `.env` is never imported). Dependency and build-output directories, lockfiles, and oversized (over 512 KB) or binary files are skipped rather than failing the import, within a 240-file / 3 MB bundle budget. Each project gets five focused views: **Overview**, **Workflow**, **Find and Fix**, **Settings**, and **Analytics**. The left sidebar folds to an icon rail, and project rows do not expose a delete action.
- **Opens with a circle-matrix dashboard, not a wall of errors.** The Overview shows only the project name, description, snapshot date/time, a central readiness hub with a **Scan** button, and six surrounding status circles: scan findings, documentation drift, Brainstorm, Propose, merge-pending changes, and archived changes. Each circle has a **Play** button that opens the relevant section directly; errors are not listed on the landing view. The architecture diagram comes next, and live-folder projects animate their nodes and data-flow edges while blinking green as edits refresh automatically.
- **Keeps architecture and statuses live.** Local folders are content-checked every 2.5 seconds (including same-size edits with preserved mtimes); GitHub repositories are checked for a new default-branch push every minute (set optional `GITHUB_TOKEN` in `.env` for higher GitHub API limits). A changed source is re-imported, re-scanned, and the Mermaid diagram regenerates immediately. Focus, visibility, page-show, and reconnect events trigger an immediate catch-up check, while a server-sent `/api/runs/events` snapshot stream updates Merge pending and Archived counts as soon as any workflow run changes. API responses are `no-store`, and stale responses are rejected by revision guards.
- **Runs the real Fission-AI OpenSpec engine.** Each workflow run gets an isolated temporary workspace and a real OpenSpec change. Propose writes `proposal.md`, a delta spec, `design.md`, and `tasks.md`, then runs strict OpenSpec validation. Execute loads `openspec instructions apply`, including the configured verification lifecycle hook, and writes `verification.json` with the current bundle id. Archive runs `openspec archive`, merges delta specs into the main specs, and records the archived path. OpenSpec `explore` is presented as **Brainstorm** and `apply` as **Execute** in the UI and wrapper scripts. See [ROUTING.md](ROUTING.md) and `openspec/config.yaml`.
- **Iterates until the issue is fixed, within a bounded limit.** Execute repeats the OpenSpec repair loop up to the configured Execute attempt limit (default 2, configurable 1–5 in Settings). Each iteration applies remaining in-scope safe repairs, re-checks documentation drift, re-scans, updates OpenSpec tasks, and rewrites `verification.json`. The loop stops on a pass, no progress, manual-only findings, an OpenSpec block, or the iteration limit. Every iteration is shown in the run drawer and emitted as server events.
- **Runs the full OpenSpec workflow end to end on a Kanban board.** The **Workflow** view is a horizontal board with **Brainstorm**, **Propose**, **Execute**, **Verify**, **Drift**, and **Archived** columns — the complete OpenSpec lifecycle, Brainstorm → Propose → Execute → Verify → Archive, with Drift as an optional check alongside it. Every brainstorm run, proposal, drift item, verified merge-ready change, and archived run appears as its own card; clicking a card opens the actions and full evidence in a focused drawer. **Brainstorm** interviews you with a short adaptive questionnaire (goal, scope, drift, execution mode, free-form notes). **Proposals** appears as the column label whenever proposals are pending; **Propose** remains the stage name in routing settings. **Propose** turns those answers and the current scan into an approval-bound proposal with scope, acceptance criteria, tasks, and a fingerprint. **Execute** loads OpenSpec apply instructions and lifecycle hooks, applies the approved deterministic safe fixes to the run's isolated workspace copy, optionally appends undocumented endpoints to the README, marks OpenSpec tasks only after checks pass, and writes `verification.json` with the exact bundle id. **Verify** records the static and OpenSpec verification receipt; the run waits there until Archive. **Archive** requires matching passing evidence, complete OpenSpec tasks, and zero documentation drift, then calls `openspec archive` and merges delta specs. **Drift** compares README/docs links, npm scripts, and endpoints with the implementation. Every step is a real server call and a real server-sent event; the browser never simulates progress.
- **Scans a real bundle and fixes a selection.** Source and configuration files are scanned in memory and never stored. The **Find and Fix** tab mirrors the overview circles as grouped, selectable items — **Scan findings**, **Brainstorm**, **Propose**, **Drift**, **Merge pending**, and **Archived**. Click **Scan** to populate every group, select any mix of bugs and drift items (or select all auto-fixable items), and click one **Fix selected** command. The right side lists each repair against the selected item, with patches, verification evidence, and grounded AI briefs.
- **Finds concrete launch blockers.** The demo begins at **27/100 — NOT READY** with four blockers and one warning. Each finding includes its file and line, exact evidence, why it breaks deployment, and the proposed fix.
- **Repairs supported rules.** **Apply 5 safe fixes** updates `package.json`, `server/index.js`, `.env.production`, and `.env.example`. The rerun returns **100/100 — STATIC CHECKS PASSED**, with 8 checks passing and no unresolved findings.
- **Leaves with artifacts.** Download the patched project as a ZIP or download the unified diff as a `.patch` file. The original bundle can be restored with one click.
- **Adds a grounded AI launch brief.** Choose DeepSeek V4.1 Flash or Kimi K3.1 Pro. The model explains the deterministic findings in priority order; it never decides the verdict.
- **Connects Nexus and keeps stage routing in Settings.** Add a Nexus API key for the current server session, press **Play · Models** to fetch every model available to that account into a right-side model drawer, choose **Jev** or **Drex** as the decision model API, and keep **Manual efficient routing** as the most customizable option. Lock **Brainstorm**, **Propose**, and **Execute** to an approved standard model, or switch a stage to Smart Routing with a validated fallback. **Archive** and **Drift** are fixed application actions with no model call. Start a Brainstorm run from Settings or from the Workflow view. See [ROUTING.md](ROUTING.md).
- **Shows detailed analytics per project.** Analytics compares every connected project in a portfolio strip, then drills into the selected project with category and coverage charts, preflight/drift evidence, the Brainstorm and Propose queues, applied edits, verification state, pending merges, archived runs, and a full finding table.

## OpenSpec integration

Spec Screen depends on `@fission-ai/openspec` **2.4.1** and runs the installed CLI rather than simulating its artifacts. `server/openspec/` owns workspace creation, change creation, strict validation, apply-instruction loading, verification evidence, and archive. Runs never modify the original project files; they use a temporary workspace containing a real `openspec/` root.

The repository itself is initialized as an OpenSpec project:

- `openspec/config.yaml` defines project context, rules, operation guidance, and two lifecycle hooks: `verify-evidence` on `change.apply.completed` and `drift-gate` on `change.archive.before`.
- `openspec/specs/openspec-integration/spec.md` is the merged capability spec.
- `openspec/changes/archive/2026-12-21-add-openspec-integration/` contains the real proposal, delta spec, design, tasks, `verification.json`, and `drift.json`.
- `npm run openspec:brainstorm` aliases OpenSpec create/explore instructions as Brainstorm; `npm run openspec:execute -- --change <id>` aliases apply instructions as Execute.
- `npm run openspec:verify -- --change <id>` runs `npm run build`, `npm test`, and strict OpenSpec validation, then writes a bundle-bound `verification.json`.
- `npm run openspec:drift -- --change <id>` compares project docs with implemented Express routes, validates the change, and writes `drift.json`.

OpenSpec lifecycle actions upstream are instructions, not enforced policy gates. Spec Screen loads them from OpenSpec and enforces the archive boundary in the server runner: Archive is rejected when verification evidence is missing, failed, or bound to a different bundle; when OpenSpec tasks are not `all_done`; or when documentation drift remains.

## Verification boundary

Applying a patch is not proof that it works. The standalone `/api/fix` path returns a bundle-specific verification report with `canClaimFixed: false` and `canArchive: false`. The UI shows applied changes separately from runtime verification and allows downloading the report. Build, acceptance tests, runtime probes, and browser walkthroughs remain **Not run** for uploaded bundles.

The in-process workflow runner executes the approved deterministic changes and re-scans the bundle. Its verification receipt is labelled **static only**: it records which fixes are no longer detected in the rescan, whether included drift was resolved, and keeps build, tests, runtime, and browser checks as **Not run**. A passing static receipt unlocks **Archive** for that change record; it is not a claim that the app was built, started, or exercised in a browser. Deployment preflight is opt-in and reports **not run** when skipped. See [VERIFICATION.md](VERIFICATION.md). The trusted Tasklight browser test is development evidence for that fixture only; it never certifies arbitrary uploads.

## The demo

Tasklight is a small task board bundled with the server as the built-in demo project ([`server/engine/demo.ts`](server/engine/demo.ts)). It contains four realistic deployment traps:

1. `package.json` has a build script but no production start script.
2. `server/index.js` hard-codes port 3000 and binds to `127.0.0.1`, which Render cannot reach.
3. Express serves `../public`, while Vite writes the frontend to `dist`.
4. `.env.production` compiles `http://localhost:3000` into the browser bundle.
5. The warning: `APP_NAME` is read by the server but missing from `.env.example`.

After applying fixes, the same generated Tasklight project was installed, built, and started with an assigned `PORT`. `/healthz` and `/api/tasks` returned HTTP 200, and `/` returned the built React page.

## Checks and repairs

| Rule | Default severity | What Spec Screen verifies | Deterministic repair |
| --- | --- | --- | --- |
| `PKG_BUILD` | Blocker | `scripts.build` exists | Adds `vite build` when Vite is present |
| `PKG_START` | Blocker | `scripts.start` exists | Infers the entry from Render or conventional server files |
| `RUNTIME_PORT` | Blocker | Server reads `process.env.PORT` and does not bind to loopback | Adds an env fallback and binds `0.0.0.0` |
| `RUNTIME_STATIC` | Blocker | Static directory and SPA fallback match Vite's output directory | Rewrites paths to `dist` |
| `RUNTIME_HEALTH` | Blocker | Render health path has a matching server route | Manual |
| `ENV_LOCALHOST` | Blocker | Production env does not embed a loopback API URL | Clears `VITE_API_URL` when the client has an empty same-origin fallback; otherwise manual |
| `ENV_UNDECLARED` | Warning | Referenced env vars appear in `.env.example` | Appends missing keys without values |
| `SECRET_EXPOSURE` | Blocker | No secret-like `VITE_*` variables are exposed to the client | Manual; rotate any real credential |

Additional guards flag missing or invalid manifests, missing Render services, invalid YAML, missing server entries, and Render build commands that call a missing npm script.

## Model policy

Spec Screen uses **standard inference only**. Every Ultra-fast model is excluded.

| UI label | Exact Fireworks model ID | Role |
| --- | --- | --- |
| DeepSeek V4.1 Flash | `deepseek-v4p1-flash-1214` | Fast triage brief; default implementation stage |
| Kimi K3.1 Pro | `kimi-latest` | Deeper review brief; default reasoning stages |

The shared allowlist lives in [`server/models.ts`](server/models.ts). The advisor and stage-routing policy both reject any other model ID before making a request or resolving a route. During development, Nexus CLI was configured to route Codex to `kimi-latest` (Kimi K3.1 Pro).

The AI boundary is deliberate:

- The scanner computes the verdict, score, findings, and repairs without a model.
- Only finding metadata, stack labels, counts, and passed-check titles are sent to Fireworks when the user clicks **Generate launch brief**.
- Full source files are never included in the model prompt.
- If `FIREWORKS_API_KEY` is missing or a request fails, the UI falls back to a local rules-based brief. The deterministic product remains fully usable.

## Architecture

```mermaid
flowchart LR
    U[Browser] -->|files or demo| API[Express API]
    API --> S[Deterministic scanner]
    S --> R[Evidence-backed report]
    R -->|Apply safe fixes| F[Fix engine]
    F --> S
    F --> D[Fixed files and unified diff]
    R -->|finding metadata only| M[Fireworks]
    M --> K[DeepSeek V4.1 Flash or Kimi K3.1 Pro]
    K --> B[Grounded launch brief]
```

- **Frontend:** React 19, TypeScript, Vite, hand-written responsive CSS, Lucide icons, JSZip for the patched bundle.
- **Backend:** Node.js, Express, YAML parsing, jsdiff, native fetch for Fireworks Chat Completions.
- **Persistence:** workflow runs live in server memory and reset on restart. Each run also writes its isolated OpenSpec workspace under the OS temp directory; original project files are not modified.

## Run locally

Requires Node.js 22.20.0 or newer.

```bash
npm install
cp .env.example .env
# Put a Fireworks API key in .env to enable AI briefs.
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` to `http://127.0.0.1:8787`.

For a production build:

```bash
npm run build
PORT=8791 npm start
# open http://127.0.0.1:8791
```

`FIREWORKS_API_KEY` is optional for deterministic checks. Never commit it.

In **Settings**, you can also paste a Nexus API key and press **Play · Models** to list every model available to that account. The key is sent to the local Spec Screen server, kept in server memory for the current session, and never written to browser storage or returned by the API. `NEXUS_API_KEY` (or `FIREWORKS_API_KEY`) can be set on the server instead. The model drawer shows every returned model, while stage routing still accepts only the standard allowlist.

## Run locally

Spec Screen is intended to run locally. Build it with `npm run build`, then start it with `LAUNCHCHECK_ALLOW_LOCAL_IMPORT=1 PORT=8791 npm start` and open `http://127.0.0.1:8791`. Local folder import and the local OpenCode agent are available only when the app runs on this machine.

## Verify

```bash
npm run test:full # build, 90 unit/API tests, 12 browser flows, axe scans, and the repaired fixture
npm test         # scanner, fixer, drift, workflow, security, API, and model-policy tests
npm run test:e2e # desktop, real OpenSpec workflow interview-to-archive, mobile, rename, and stale-response browser flows
npm run test:repaired # builds trusted Tasklight and exercises it in Chrome; requires npm registry access
npm run build    # frontend typecheck, Vite build, and server compile
curl http://127.0.0.1:8791/api/health
npm run record:demo # optional silent screen recording of the full Brainstorm → Archive workflow (local http://127.0.0.1:8791, or set LAUNCHCHECK_URL)
```

## Honest limits

Spec Screen is a focused preflight for a supported stack: **React + Vite + Express deployed on Render**. It reads source and configuration; it does not execute uploaded code, run a full security audit, provision infrastructure, or guarantee that a deployment will succeed. A green verdict means the supported configuration rules passed. Deployment preflight is static when enabled. Workflow runs and their events live in server memory and reset when the server restarts; Execute never writes to your files on disk. The final smoke test on a live deployment still matters.

## License

MIT

## HTTP API endpoints

Spec Screen exposes the following Express routes. The `openspec:drift` hook compares this list and the rest of the project documentation against the routes implemented in `server/index.ts`.

- `GET /api/health` — service health and configuration summary
- `POST /api/projects/folder` — import a local project folder
- `POST /api/projects/folder/status` — fingerprint a local folder for live refresh
- `POST /api/projects/github` — import a public GitHub repository or profile
- `POST /api/projects/github/status` — fingerprint a GitHub repository for live refresh
- `GET /api/routing` — return stage routing definitions, models, presets, and defaults
- `POST /api/routing/resolve` — validate and resolve a stage route
- `GET /api/openspec/status` — report the installed OpenSpec CLI, lifecycle hooks, and project validation
- `GET /api/runner/status` — report in-process runner status
- `GET /api/nexus/status` — report sanitized Nexus capabilities and masked credential state
- `POST /api/nexus/key` — verify and store a session Nexus API key
- `DELETE /api/nexus/key` — clear the session Nexus API key
- `POST /api/nexus/models` — refresh the available-model catalog
- `POST /api/runs` — create a real OpenSpec change and start Brainstorm
- `GET /api/runs` — return the run snapshot stream payload
- `GET /api/runs/events` — server-sent snapshot stream for all runs
- `GET /api/runs/:id` — return one run and its event history
- `POST /api/runs/:id/brainstorm/answers` — answer one Brainstorm interview question
- `POST /api/runs/:id/propose` — write and strictly validate OpenSpec artifacts
- `POST /api/runs/:id/proposal/decision` — approve or reject a fingerprint-bound proposal
- `POST /api/runs/:id/execute` — run Execute, write verification evidence, and update OpenSpec tasks
- `POST /api/runs/:id/drift` — run documentation drift and OpenSpec validation
- `POST /api/runs/:id/archive` — archive the OpenSpec change after evidence and drift gates pass
- `GET /api/runs/:id/events` — server-sent event stream with sequence replay
- `GET /api/demo` — return the Tasklight demonstration bundle
- `POST /api/scan` — scan a project bundle
- `POST /api/fix` — apply selected deterministic fixes
- `POST /api/advisor` — generate a grounded launch brief with an approved model

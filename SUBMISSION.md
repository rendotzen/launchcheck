# Buildathon submission pack

## Project fields

- **Project name:** Spec Screen
- **Public GitHub:** https://github.com/rendotzen/launchcheck
- **Live URL:** https://launchcheck-wqvm.onrender.com
- **Track:** Indie
- **Coding agent:** Codex
- **Model category:** Open-weight models only
- **Description:** Spec Screen runs the real Fission-AI OpenSpec workflow for connected codebases, iterates on supported repairs until checks pass or the configured limit is reached, enforces verification evidence and documentation drift gates, and separates static checks from runtime verification.
- **Tags:** OpenSpec, React, Vite, TypeScript, Node.js, Express, Fireworks, Kimi K3.1 Pro, DeepSeek V4.1 Flash

## What did you build on?

> Built on [Fission-AI OpenSpec](https://github.com/Fission-AI/OpenSpec/) 2.4.1. I kept the real OpenSpec CLI for change creation, strict validation, apply instructions, and archive. I mapped OpenSpec `explore` to **Brainstorm** and `apply` to **Execute** in the UI and wrapper scripts, added lifecycle hooks (`verify-evidence` on `change.apply.completed` and `drift-gate` on `change.archive.before`), enforced runner-generated `verification.json` evidence with a matching bundle id before Archive, and added a documentation drift gate that blocks Archive while docs and implemented routes differ. Evidence: `openspec/config.yaml`, `server/openspec/`, `scripts/openspec-*.mjs`, and `openspec/changes/archive/2026-12-21-add-openspec-integration/`.

## Model use

The application advisor accepts only the two standard models below and rejects Ultra-fast variants. Do not claim the entire development session used only these models: the earlier usage audit recorded six non-Fireworks host-model requests. Reconcile the complete development history before submitting.

| Purpose | Model |
| --- | --- |
| Codex default through Nexus | `kimi-latest` — Kimi K3.1 Pro |
| Fast triage launch brief | `deepseek-v4p1-flash-1214` — DeepSeek V4.1 Flash |
| Deeper review launch brief | `kimi-latest` — Kimi K3.1 Pro |

`server/advisor.ts` enforces an exact two-model allowlist. Requests for `kimi-k3p1-pro-ultrafast`, `deepseek-v4p1-flash-1214-ultrafast`, or any other model return HTTP 400 before inference.

## Nexus usage note

I installed Nexus CLI v0.12.10 and connected Codex to Fireworks with `nexus codex on`. The CLI was configured with `kimi-latest`, while the earlier session audit recorded Fireworks-routed DeepSeek calls and six non-Fireworks host-model calls. Configuration alone did not change the active session. This is not an exclusively open-weight development history. In Spec Screen itself, Nexus-shaped the model boundary: the Express API exposes only standard Kimi K3.1 Pro and DeepSeek V4.1 Flash for grounded launch briefs, with deterministic preflight rules deciding the verdict. Both live model paths were verified on Render.

## Nexus proof screenshots

Capture both from the registered Nexus account, with the Nexus Account ID visible and API keys, email addresses, and billing details hidden.

1. **Analytics → Usage:** include build-week dates, total tokens, and model names. The session usage report currently shows Fireworks-routed `deepseek-v4p1-flash-1214`; the default Codex model is now `kimi-latest`.
2. **Savings:** set the last 7 days and show total saved plus the spend chart.

The script below requires updating the deployment and re-recording the video after UI changes. Preserve the model-use disclosure above; do not read earlier model-exclusivity wording as a verified claim.

## Four-minute demo script

The rules require your own voice. AI-generated voiceover makes the entry ineligible.

### 0:00–0:25 — Problem and user

“When teams or indie developers change a codebase with AI agents, specs, docs, and implementation drift apart fast. People lose track of what was brainstormed, what was approved, what actually changed, and what is still unverified. Spec Screen is an OpenSpec command center that puts every change on one clear screen.”

### 0:25–0:50 — What we built

“Spec Screen embeds the real Fission-AI OpenSpec 2.4.1 engine and maps a live codebase into an architecture diagram, a status circle matrix, and a six-stage board: **Brainstorm → Proposals → Execute → Verify → Drift → Archived**. Frontend is React and TypeScript; backend is Express. Deterministic rules compute findings, drift, and safe repairs, while Kimi K3.1 Pro and DeepSeek V4.1 Flash only explain the report — they never decide pass or fail.”

### 0:50–1:20 — Nexus and model choice

Show the Nexus dashboard or terminal.

“I used Fireworks Nexus with Codex, and the usage audit records Fireworks-routed DeepSeek calls. It also found six non-Fireworks host-model calls, which I disclose rather than claim an exclusively open-weight build. The application advisor accepts only standard Kimi and DeepSeek models and rejects Ultra-fast variants.”

### 1:20–2:35 — Live product demo

1. Open https://launchcheck-wqvm.onrender.com and click **Try app**. The Tasklight demo opens on the Overview: circle matrix, Mermaid architecture diagram, and live status circles.
2. Open **Workflow**. Point out the full OpenSpec board: **Brainstorm → Proposals → Execute → Verify → Drift → Archived**. Open **Settings** briefly to show the OpenSpec 2.4.1 panel with the real stage aliases and lifecycle hooks, or show the engine card inside the run drawer.
3. Click **Start brainstorm**. Answer the interview (Fix blockers and warnings, All findings, check and fix deterministic drift, apply safe fixes automatically, skip notes). Show the notes Propose will use.
4. Click **Create proposal**. Show the scope, acceptance criteria, tasks, files, fingerprint, and the OpenSpec engine card showing the real change id, `explore → Brainstorm`, `apply → Execute`, strict validation, and generated artifacts. Click **Approve proposal**.
5. Click **Execute approved proposal**. The run card moves to **Verify**: static and OpenSpec verification passed, 5 safe fixes applied, 1 documentation update, static score 100/100, 0 findings remaining, `verification.json` written with the current bundle id, with build/tests/runtime/browser marked **Not run**.
6. Click **Run drift check** and show the clean drift result, then click **Archive change** and show the archive record with the real `openspec/changes/archive/...` path, merged specs, bundle id, and static verification status.
7. Return to **Overview**: Merge pending and Archived circles are updated live from the run snapshot stream. Open **Find and Fix** to show the 100/100 static report and the downloadable patch and bundle.

### 2:35–3:20 — Design decisions and trust

“The verdict is deterministic. A model outage cannot break the scanner. The AI request receives only finding metadata, never source files, and cannot invent new blockers. The repaired bundle is ordinary code the user can inspect and download. The honest limit is that Spec Screen covers this specific stack and configuration rules; it does not replace a live smoke test or a full security audit.”

### 3:20–3:50 — Required Nexus sentence

Say this in your own language:

“My favorite feature about Fireworks Nexus is that it let me keep my coding agent while choosing the right standard open-weight model for each job. In this build, Nexus Codex was configured to Kimi K3.1 Pro, while DeepSeek V4.1 Flash handled fast triage in the live app. I could move between them without rebuilding my workflow.”

### 3:50–4:00 — Close

“Spec Screen keeps every change on one clear screen — from brainstorm and proposal through verified archive. The code and live demo are linked below.”

## Verification already completed

- Current local suite: 90 unit/API tests, twelve Spec Screen browser flows (including Nexus key/model-drawer settings, older-catalog recovery, project alias/rename persistence, and the Brainstorm → Propose → Execute → Verify → Drift → Archive journey), and one repaired-Tasklight browser journey. Rerun `npm run test:full` before submission.
- Production TypeScript and Vite build pass.
- Live Render health check: HTTP 200 with `aiConfigured: true`.
- Live DeepSeek V4.1 Flash brief: HTTP 200.
- Live Kimi K3.1 Pro brief: HTTP 200.
- Live Ultra-fast request: HTTP 400 `MODEL_NOT_ALLOWED`.
- Fixed Tasklight bundle: production build succeeds; health, API, and built page each return HTTP 200.
- OpenSpec integration: `openspec validate --all --json` passes, `openspec lifecycle actions --json` resolves both hooks, `npm run openspec:verify -- --change add-openspec-integration` passes build + tests + strict validation, `npm run openspec:drift -- --change add-openspec-integration` reports zero drift, and the change is archived under `openspec/changes/archive/2026-12-21-add-openspec-integration/`.
- Live Render OpenSpec smoke test: created a real change with OpenSpec 2.4.1, passed strict validation, executed to `all_done`, wrote passing `verification.json`, confirmed zero drift, and archived with delta specs merged.
- Execute iteration loop: bounded by the configured Execute attempt limit (default 2, configurable 1–5), records every iteration in `verification.json` and the Workflow run drawer, and stops on pass, no progress, manual-only findings, OpenSpec block, or the limit. Pending proposal labels read **Proposals** on the board, Overview, Find and Fix, and Analytics.
- Public repository: https://github.com/rendotzen/launchcheck

# Buildathon submission pack

## Project fields

- **Project name:** LaunchCheck
- **Public GitHub:** https://github.com/rendotzen/launchcheck
- **Live URL:** https://launchcheck-wqvm.onrender.com
- **Track:** Indie
- **Coding agent:** Codex
- **Model category:** Open-weight models only
- **Description (157 characters):** LaunchCheck is a pre-deployment doctor for AI-built web apps. It finds deployment blockers, explains the evidence, applies safe fixes, and proves the fix.
- **Tags:** React, Vite, TypeScript, Node.js, Express, Fireworks, Kimi K3.1 Pro, DeepSeek V4.1 Flash

## Model use

Only standard inference was used for this project. No Ultra-fast model was requested or accepted.

| Purpose | Model |
| --- | --- |
| Codex default through Nexus | `kimi-latest` — Kimi K3.1 Pro |
| Fast triage launch brief | `deepseek-v4p1-flash-1214` — DeepSeek V4.1 Flash |
| Deeper review launch brief | `kimi-latest` — Kimi K3.1 Pro |

`server/advisor.ts` enforces an exact two-model allowlist. Requests for `kimi-k3p1-pro-ultrafast`, `deepseek-v4p1-flash-1214-ultrafast`, or any other model return HTTP 400 before inference.

## Nexus usage note

I installed Nexus CLI v0.12.10 and connected Codex to Fireworks with `nexus codex on`. I kept the project on standard inference: the Codex default is `kimi-latest` (Kimi K3.1 Pro), and the session usage report records Fireworks-routed `deepseek-v4p1-flash-1214` calls during development. In LaunchCheck itself, Nexus-shaped the model boundary: the Express API exposes only standard Kimi K3.1 Pro and DeepSeek V4.1 Flash for grounded launch briefs, with deterministic preflight rules deciding the verdict. Both live model paths were verified on Render.

## Nexus proof screenshots

Capture both from the registered Nexus account, with the Nexus Account ID visible and API keys, email addresses, and billing details hidden.

1. **Analytics → Usage:** include build-week dates, total tokens, and model names. The session usage report currently shows Fireworks-routed `deepseek-v4p1-flash-1214`; the default Codex model is now `kimi-latest`.
2. **Savings:** set the last 7 days and show total saved plus the spend chart.

## Four-minute demo script

The rules require your own voice. AI-generated voiceover makes the entry ineligible.

### 0:00–0:25 — Problem and user

“AI coding agents can build an app that works on a laptop, then fail the moment someone deploys it. Indie developers and students hit missing start scripts, hard-coded ports, localhost API URLs, and static folders that never made it into production. LaunchCheck is the pre-deployment doctor for that last mile.”

### 0:25–0:50 — What we built

“LaunchCheck scans a React, Vite, and Express project for Render. It returns evidence-backed findings, applies deterministic fixes, and reruns the checks to prove the verdict changed. The frontend is React and TypeScript; the server is Express. Kimi K3.1 Pro and DeepSeek V4.1 Flash only explain the report. They never decide pass or fail.”

### 0:50–1:20 — Nexus and model choice

Show the Nexus dashboard or terminal.

“I used Fireworks Nexus with Codex. I ran `nexus codex on --model kimi-latest` for standard Kimi K3.1 Pro and kept the build on standard inference. The session usage report also records Fireworks-routed DeepSeek V4.1 Flash calls. I excluded Ultra-fast models from both my workflow and the app's server-side allowlist.”

### 1:20–2:35 — Live product demo

1. Open https://launchcheck-wqvm.onrender.com.
2. Click **Scan the broken demo**.
3. Point out **27/100, NOT READY, four blockers, one warning**.
4. Expand the missing-start-script finding. Show the evidence in `package.json`, why Render fails, and the proposed fix.
5. Expand the localhost finding. Explain that visitors' browsers would call their own laptop.
6. Click **Generate launch brief** with DeepSeek V4.1 Flash. Wait for the grounded memo and read its headline.
7. Optionally switch to Kimi K3.1 Pro and refresh to compare the second approved model.
8. Click **Apply 5 safe fixes**. Show **100/100, READY FOR PREFLIGHT, eight checks passed**, and the unified diff.
9. Click **Download fixed bundle** or **Download .patch**. Mention that the repaired Tasklight bundle was installed, built, and smoke-tested: `/healthz` and `/api/tasks` returned 200 and the built page loaded.

### 2:35–3:20 — Design decisions and trust

“The verdict is deterministic. A model outage cannot break the scanner. The AI request receives only finding metadata, never source files, and cannot invent new blockers. The repaired bundle is ordinary code the user can inspect and download. The honest limit is that LaunchCheck covers this specific stack and configuration rules; it does not replace a live smoke test or a full security audit.”

### 3:20–3:50 — Required Nexus sentence

Say this in your own language:

“My favorite feature about Fireworks Nexus is that it let me keep my coding agent while choosing the right standard open-weight model for each job. In this build, Nexus Codex was configured to Kimi K3.1 Pro, while DeepSeek V4.1 Flash handled fast triage in the live app. I could move between them without rebuilding my workflow.”

### 3:50–4:00 — Close

“LaunchCheck turns a hopeful handoff into an evidence-backed launch gate. The code and live demo are linked below.”

## Verification already completed

- 8 unit tests pass, including model allowlist and Ultra-fast rejection.
- Production TypeScript and Vite build pass.
- Live Render health check: HTTP 200 with `aiConfigured: true`.
- Live DeepSeek V4.1 Flash brief: HTTP 200.
- Live Kimi K3.1 Pro brief: HTTP 200.
- Live Ultra-fast request: HTTP 400 `MODEL_NOT_ALLOWED`.
- Fixed Tasklight bundle: production build succeeds; health, API, and built page each return HTTP 200.
- Public repository: https://github.com/rendotzen/launchcheck

# Two simple local demo apps

Import these folders locally and run one real OpenSpec proposal per app:

- `demo-apps/tasklight` — small task list
- `demo-apps/notes` — basic notes app

Absolute paths:

```text
/home/renslinux/Documents/Codex/2026-12-20/ba/outputs/launchcheck/demo-apps/tasklight
/home/renslinux/Documents/Codex/2026-12-20/ba/outputs/launchcheck/demo-apps/notes
```

## Start Spec Screen

```bash
cd /home/renslinux/Documents/Codex/2026-12-20/ba/outputs/launchcheck
npm run build
PORT=8793 LAUNCHCHECK_ALLOW_LOCAL_IMPORT=1 npm start
```

Open `http://127.0.0.1:8793` in a fresh browser profile and click **Try app**. Folder imports now run preflight, drift, and pending Brainstorm/Proposals automatically.

## App 1 — Tasklight

Import `demo-apps/tasklight`.

Expected: **27/100**, 4 blockers, 1 warning, **5 Proposals**, **3 Brainstorm/explore cards**, and **3 drift items**.

The five real deployment bugs are:

1. No production `start` script.
2. Hard-coded port 3000 and loopback binding.
3. Server serves `public`, but Vite builds to `dist`.
4. Production env points the browser at `http://localhost:3000`.
5. `APP_NAME` is missing from `.env.example`.

The drift items are undocumented routes: `GET /healthz`, `GET /api/stats`, and `PATCH /api/tasks/:id/toggle`.

Workflow steps:

1. Open **Workflow** and point out the populated **Brainstorm**, **Proposals**, and **Drift** columns.
2. Click one of the pending **Proposals** cards, then click **Turn this idea into a brainstorm** (or click **Start brainstorm** if your build shows it).
3. Answer: **Fix blockers and warnings**, **All findings**, **Yes - check and fix deterministic drift**, **Apply safe fixes automatically**, **Skip**
4. **Create proposal → Approve proposal → Execute approved proposal**
5. Show **100/100**, 5 safe fixes, documentation updated, zero findings, zero drift
6. **Run drift check → Archive change**

## App 2 — Notes Studio

Import `demo-apps/notes` (a working persistent Notes app with search, tags, pinning, CRUD routes, and `dist/` built).

Expected: **53/100**, 2 blockers, 1 warning, **3 Proposals**, **4 Brainstorm cards**, and **4 drift items**.

Real pre-deploy & doc-drift items:

1. No `start` script in `package.json` (`node server/index.js`).
2. `server/index.js` binds to `127.0.0.1` instead of `0.0.0.0` for container/Render deployment.
3. `APP_NAME` is missing from `.env.example`.

The drift items are the undocumented routes: `GET /healthz`, `PUT /api/notes/:id`, `PATCH /api/notes/:id/pin`, and `DELETE /api/notes/:id`.

Run **Fix with OpenCode agent** in Find and Fix or **Run with OpenCode agent** inside Workflow Execute to watch the real OpenCode coding agent inspect and patch the isolated workspace, reach **100/100**, zero drift, and archive its own change.

## Optional runtime check

After downloading each repaired ZIP:

```bash
# Tasklight
npm install && npm run build
PORT=43211 APP_NAME=Tasklight npm start

# Notes
npm install && npm run build
PORT=43212 APP_NAME=Notes npm start
```

Open the local port and add one item to show the repaired app working.

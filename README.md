# LaunchCheck

**Your agent says it’s done. Can it actually ship?**

LaunchCheck is a pre-deployment doctor for AI-built web apps. It inspects a React + Vite + Express project targeting Render, points to the exact evidence behind each deployment blocker, applies deterministic safe fixes, and reruns the checks to prove the verdict changed.

Built for the [Fireworks Ultra-fast Buildathon](https://ultra-fast-buildathon.fireworks.ai/) Indie track with **Fireworks Nexus**, using only standard **Kimi K3.1 Pro** and **DeepSeek V4.1 Flash** models.

## What it does

- **Scans a real bundle.** Upload a project folder or files, or open the built-in Tasklight demo. Source and configuration files are scanned in memory and never stored.
- **Finds concrete launch blockers.** The demo begins at **27/100 — NOT READY** with four blockers and one warning. Each finding includes its file and line, exact evidence, why it breaks deployment, and the proposed fix.
- **Repairs supported rules.** **Apply 5 safe fixes** updates `package.json`, `server/index.js`, `.env.production`, and `.env.example`. The rerun returns **100/100 — READY FOR PREFLIGHT**, with 8 checks passing and no unresolved findings.
- **Leaves with artifacts.** Download the fixed project as a ZIP or download the unified diff as a `.patch` file. The original bundle can be restored with one click.
- **Adds a grounded AI launch brief.** Choose DeepSeek V4.1 Flash or Kimi K3.1 Pro. The model explains the deterministic findings in priority order; it never decides the verdict.

## The demo

Tasklight is a small task board included in [`examples/tasklight`](examples/tasklight). It contains four realistic deployment traps:

1. `package.json` has a build script but no production start script.
2. `server/index.js` hard-codes port 3000 and binds to `127.0.0.1`, which Render cannot reach.
3. Express serves `../public`, while Vite writes the frontend to `dist`.
4. `.env.production` compiles `http://localhost:3000` into the browser bundle.
5. The warning: `APP_NAME` is read by the server but missing from `.env.example`.

After applying fixes, the same generated Tasklight project was installed, built, and started with an assigned `PORT`. `/healthz` and `/api/tasks` returned HTTP 200, and `/` returned the built React page.

## Checks and repairs

| Rule | Default severity | What LaunchCheck verifies | Deterministic repair |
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

LaunchCheck uses **standard inference only**. Every Ultra-fast model is excluded.

| UI label | Exact Fireworks model ID | Role |
| --- | --- | --- |
| DeepSeek V4.1 Flash | `deepseek-v4p1-flash-1214` | Fast triage brief |
| Kimi K3.1 Pro | `kimi-latest` | Deeper review brief |

The allowlist lives in [`server/advisor.ts`](server/advisor.ts). The API rejects any other model ID before making a request. During development, Nexus CLI was configured to route Codex to `kimi-latest` (Kimi K3.1 Pro).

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

- **Frontend:** React 19, TypeScript, Vite, hand-written responsive CSS, Lucide icons, JSZip for the fixed bundle.
- **Backend:** Node.js, Express, YAML parsing, jsdiff, native fetch for Fireworks Chat Completions.
- **Persistence:** none. Bundles stay in request memory and are not written to disk or a database.

## Run locally

Requires Node.js 22 or newer.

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

## Deploy on Render

The repository includes [`render.yaml`](render.yaml). Create a Blueprint from the public repository, then enter `FIREWORKS_API_KEY` when Render prompts for the secret environment variable. The build runs `npm install && npm run build`; the service starts with `npm start` and Render probes `/api/health`.

## Verify

```bash
npm run test:full # build, 15 unit/API tests, 2 browser flows, and axe accessibility scans
npm test         # scanner, fixer, rerun, security, API, and model-policy tests
npm run test:e2e # desktop and mobile browser flows
npm run build    # frontend typecheck, Vite build, and server compile
curl http://127.0.0.1:8791/api/health
npm run record:demo # optional silent screen recording for rehearsal
```

## Honest limits

LaunchCheck is a focused preflight for a supported stack: **React + Vite + Express deployed on Render**. It reads source and configuration; it does not execute uploaded code, run a full security audit, provision infrastructure, or guarantee that a deployment will succeed. A green verdict means the supported configuration rules passed. The final smoke test on a live deployment still matters.

## License

MIT

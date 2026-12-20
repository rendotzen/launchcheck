# LaunchCheck testing guide

## Automated verification

Run the complete suite from the repository root:

```bash
npm run test:full
```

This command builds the frontend and server, runs 15 unit/API tests, and then runs two automated Chrome browser tests.

```bash
npm test          # 15 scanner, fixer, model-policy, API, and failure-path tests
npm run test:e2e  # desktop and mobile browser flows with axe accessibility scans
npm run build     # TypeScript, Vite, and server compilation
```

Coverage currently includes:

- Tasklight starts at 27/100 with four blockers and one warning.
- Five deterministic fixes change the report to 100/100 with eight passing checks.
- The original uploaded bundle is never mutated.
- Unified diffs are emitted and the ZIP/patch downloads work.
- Secret-like `VITE_*` variables are flagged and never auto-fixed.
- Only `kimi-latest` and `deepseek-v4p1-flash-1214` are accepted.
- Ultra-fast variants, Nexus Auto, and closed host models are rejected before inference.
- Missing Fireworks configuration falls back to the local rules brief.
- Traversal paths, null bytes, binary content, oversized files, oversized bundles, and more than 120 files are rejected.
- Unknown API routes return 404.
- Desktop scan → brief → fix → patch → downloads → restore works end to end.
- Mobile layout has no horizontal overflow.
- axe finds no accessibility violations on the landing page or initial report.

## Manual production smoke test

1. Open https://launchcheck-wqvm.onrender.com.
2. Confirm **Kimi + DeepSeek · Standard only** appears.
3. Click **Scan the broken demo**.
4. Expect **27/100 · NOT READY**, 4 blockers, 1 warning, and 3 passed.
5. Expand the four blockers and one warning. Confirm each card shows a file, line, evidence, cause, impact, and fix.
6. Generate the **DeepSeek V4.1 Flash** launch brief. Wait for the headline and three priorities.
7. Optionally switch to **Kimi K3.1 Pro** and refresh. Both must be standard models.
8. Click **Apply 5 safe fixes**.
9. Expect **100/100 · READY FOR PREFLIGHT**, 0 blockers, 0 warnings, and 8 passed.
10. Review **Passed** and **Patch**.
11. Download the fixed ZIP and the unified patch.
12. Click **Restore original** and verify the report returns to the blocked state.

## Repaired Tasklight smoke test

```bash
unzip tasklight-fixed.zip -d tasklight-test
cd tasklight-test/tasklight-fixed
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

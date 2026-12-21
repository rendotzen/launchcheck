# Spec Screen video production plan

## What is generated

`../launchcheck-demo-screen.webm` is a 1440×900, 25 fps, VP9 screen recording. Duration: about 29 seconds. It is silent by design.

**This recording predates the verification-status UI. Re-record after the current source is deployed.**

**Do not submit this file by itself.** The buildathon requires a human speaker explaining the project and explicitly prohibits AI-generated voiceovers. Use this recording as the timing/storyboard reference, or record a new take while following the same click path with your microphone on.

## Preferred way to produce the final submission video

1. Open https://launchcheck-wqvm.onrender.com in a full browser window at about 1440×900.
2. Open a screen recorder with your microphone enabled. OBS is the safest choice; set the canvas to 1440×900 or 1920×1080.
3. Do one rehearsal without recording.
4. Record a single take of no more than four minutes. The recorder must stop before five minutes.
5. Speak in your own natural voice. You may use your native language. Do not use synthetic narration.
6. Watch the finished video and confirm your voice is clear and all screens are readable.

## Exact click path used in the generated screen recording

The recording is produced by `npm run record:demo`, which drives the current UI through the full OpenSpec workflow:

1. Open the Spec Screen landing page.
2. Click **Try app** to open the Tasklight demo Overview (circle matrix, Mermaid architecture).
3. Open **Workflow** and show the **Brainstorm, Propose, Execute, Verify, Drift, Archived** board.
4. Click **Start brainstorm** and answer the interview: **Fix blockers and warnings**, **All findings**, **Yes - check and fix deterministic drift**, **Apply safe fixes automatically**, **Skip**.
5. Show the Brainstorm notes, then click **Create proposal** and review the proposal plus the OpenSpec engine card: real change id, `explore → Brainstorm`, `apply → Execute`, strict validation, generated artifacts, and the verification lifecycle hook.
6. Click **Approve proposal**, then **Execute approved proposal**.
7. Show the **Verify** section: **Static verification passed**, OpenSpec validation passed, 5 safe fixes applied, 1 documentation update, static score 100/100, 0 findings remaining, `verification.json` evidence recorded, checks passed, and build/tests/runtime/browser **Not run**.
8. Click **Run drift check** and show the clean drift result.
9. Click **Archive change** and show the archive record with the real `openspec/changes/archive/...` path, merged specs, bundle id, and verification status.
10. Return to **Overview** to show the live Archived count, then open **Find and Fix** to show the 100/100 static report.

## Four-minute narration

Use the timed script in `SUBMISSION.md`. The rough timing is:

- **0:00–0:25** — Problem and affected users.
- **0:25–0:50** — What Spec Screen does and how the architecture is split.
- **0:50–1:20** — How you used Fireworks Nexus with Codex, Kimi, and DeepSeek.
- **1:20–2:35** — Live product run from blocked report to a clean static rerun, with runtime verification still pending.
- **2:35–3:20** — Trust boundaries and honest limits.
- **3:20–3:50** — Required sentence: **“My favorite feature about Fireworks Nexus is…”** with your own concrete example.
- **3:50–4:00** — Close with the live URL and repository.

## Compliance notes for your voiceover

- Say that Spec Screen uses only standard `kimi-latest` and `deepseek-v4p1-flash-1214` in the app.
- Say that Ultra-fast variants are explicitly excluded.
- Do not claim that the entire development session used only open-weight models. The Nexus usage audit found 155 Fireworks-routed DeepSeek requests and six non-Fireworks host-model requests. Disclose this honestly.
- Do not claim the generated silent WebM is the final submission video. Your human narration is required.
- Do not show API keys, email addresses, billing details, or private prompts.

## Final video checklist

- Human voice is present and understandable.
- Real input and real output are shown.
- Nexus use is explained with a specific task.
- The required Nexus sentence is included.
- Video is under five minutes.
- Live URL and public repository remain accessible.
- No credentials or unrelated personal data are visible.

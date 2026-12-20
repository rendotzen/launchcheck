# LaunchCheck video production plan

## What is generated

`../launchcheck-demo-screen.webm` is a 1440×900, 25 fps, VP9 screen recording. Duration: about 29 seconds. It is silent by design.

**Do not submit this file by itself.** The buildathon requires a human speaker explaining the project and explicitly prohibits AI-generated voiceovers. Use this recording as the timing/storyboard reference, or record a new take while following the same click path with your microphone on.

## Preferred way to produce the final submission video

1. Open https://launchcheck-wqvm.onrender.com in a full browser window at about 1440×900.
2. Open a screen recorder with your microphone enabled. OBS is the safest choice; set the canvas to 1440×900 or 1920×1080.
3. Do one rehearsal without recording.
4. Record a single take of no more than four minutes. The recorder must stop before five minutes.
5. Speak in your own natural voice. You may use your native language. Do not use synthetic narration.
6. Watch the finished video and confirm your voice is clear and all screens are readable.

## Exact click path used in the generated screen recording

1. Open the live LaunchCheck landing page.
2. Click **Scan the broken demo**.
3. Show the 27/100 **NOT READY** report.
4. Expand **Server ignores Render's port and binds to loopback**.
5. Expand **Production frontend still points at localhost**.
6. Click **Generate launch brief** with **DeepSeek V4.1 Flash**.
7. Show the grounded headline, summary, and three priorities.
8. Click **Apply 5 safe fixes**.
9. Show **100/100 · READY FOR PREFLIGHT**, 0 blockers, 0 warnings, 8 passed.
10. Open **Passed**.
11. Open **Patch** and show the changed files.
12. Click **Download patch**.
13. Click **Download fixed bundle**.

## Four-minute narration

Use the timed script in `SUBMISSION.md`. The rough timing is:

- **0:00–0:25** — Problem and affected users.
- **0:25–0:50** — What LaunchCheck does and how the architecture is split.
- **0:50–1:20** — How you used Fireworks Nexus with Codex, Kimi, and DeepSeek.
- **1:20–2:35** — Live product run from blocked report to fixed 100/100 rerun.
- **2:35–3:20** — Trust boundaries and honest limits.
- **3:20–3:50** — Required sentence: **“My favorite feature about Fireworks Nexus is…”** with your own concrete example.
- **3:50–4:00** — Close with the live URL and repository.

## Compliance notes for your voiceover

- Say that LaunchCheck uses only standard `kimi-latest` and `deepseek-v4p1-flash-1214` in the app.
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

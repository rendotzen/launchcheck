import type { ScanReport } from "./engine/types.js";
import { getConfiguredApiKey } from "./nexus.js";

import { ALLOWED_MODELS, MODEL_LIST, isAllowedModel, type AllowedModelId } from "./models.js";

export { ALLOWED_MODELS, MODEL_LIST };
export type { AllowedModelId };

export interface AdvisorBrief {
  headline: string;
  summary: string;
  priorities: Array<{ title: string; action: string; why: string }>;
  model: { id: AllowedModelId; label: string; vendor: string };
  grounded: boolean;
}

function extractJson(text: string): unknown {
  const cleaned = text.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("The model returned a non-JSON response.");
}

export async function generateBrief(model: unknown, report: ScanReport): Promise<AdvisorBrief> {
  if (!isAllowedModel(model)) throw Object.assign(new Error("Choose an approved model."), { status: 400, code: "MODEL_NOT_ALLOWED" });
  const apiKey = getConfiguredApiKey()?.apiKey;
  if (!apiKey) throw Object.assign(new Error("The AI advisor is not configured on this server. Deterministic checks remain fully available."), { status: 503, code: "AI_NOT_CONFIGURED" });

  const evidence = report.findings.map((finding) => ({
    rule: finding.ruleId, severity: finding.severity, title: finding.title, file: finding.file,
    evidence: finding.evidence.slice(0, 300), why: finding.impact.slice(0, 300), proposedFix: finding.fixSummary.slice(0, 300),
  }));
  const input = {
    readiness: report.verdict, score: report.score, stack: report.stack,
    counts: report.counts, findings: evidence, passed: report.passed.map((item) => item.title),
  };
  const system = [
    "You are Spec Screen's deployment reviewer. You explain deterministic preflight results for a React/Vite + Express app targeting Render.",
    "Use ONLY the supplied findings and passed checks. Never invent a check, a file, a credential, or a guarantee. A ready verdict only means the supported rules passed.",
    "All supplied evidence is static source/configuration inspection. Build, acceptance tests, runtime probes, and browser walkthroughs have NOT run. Never claim an issue is fully fixed, verified at runtime, or eligible for archival. Explain what remains unverified.",
    "Return strict JSON with this exact shape:",
    '{"headline":"short editorial verdict, max 9 words","summary":"2 concise sentences explaining the launch risk","priorities":[{"title":"short label","action":"concrete next action grounded in a finding","why":"one sentence on impact"}]}',
    "Include 1 to 3 priorities. If there are no blockers, say what was verified and give one pre-launch verification step. Keep the whole answer under 150 words. Do not use markdown.",
  ].join(" ");

  const response = await fetch("https://api.fireworks.ai/inference/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model, temperature: 0.2, max_tokens: model === "kimi-latest" ? 2400 : 1500,
      ...(model === "deepseek-v4p1-flash-1214" ? { reasoning_effort: "none" } : {}),
      response_format: { type: "json_object" },
      messages: [ { role: "system", content: system }, { role: "user", content: JSON.stringify(input) } ],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw Object.assign(new Error(`Fireworks rejected the request (HTTP ${response.status}).${detail ? " " + detail : ""}`), { status: 502, code: "MODEL_REQUEST_FAILED" });
  }
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const text = payload.choices?.[0]?.message?.content;
  if (!text) throw Object.assign(new Error("The model returned an empty response."), { status: 502, code: "MODEL_EMPTY_RESPONSE" });
  let parsed: { headline?: unknown; summary?: unknown; priorities?: Array<{ title?: unknown; action?: unknown; why?: unknown }> };
  try { parsed = extractJson(text) as typeof parsed; } catch (error) { throw Object.assign(new Error((error as Error).message), { status: 502, code: "MODEL_INVALID_RESPONSE" }); }
  const priorities = (Array.isArray(parsed.priorities) ? parsed.priorities : []).slice(0, 3).map((item) => ({
    title: String(item.title ?? "Launch action").slice(0, 80),
    action: String(item.action ?? "").slice(0, 320),
    why: String(item.why ?? "").slice(0, 260),
  })).filter((item) => item.action);
  if (typeof parsed.headline !== "string" || typeof parsed.summary !== "string" || priorities.length === 0) {
    throw Object.assign(new Error("The model response did not match the brief format."), { status: 502, code: "MODEL_INVALID_RESPONSE" });
  }
  const meta = ALLOWED_MODELS[model];
  return { headline: parsed.headline.slice(0, 100), summary: parsed.summary.slice(0, 600), priorities, model: { id: model, label: meta.label, vendor: meta.vendor }, grounded: true };
}

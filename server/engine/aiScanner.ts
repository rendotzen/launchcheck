import { getConfiguredApiKey } from "../nexus.js";
import { buildBrainstormItems } from "./brainstorm.js";
import type { Category, FileMap, Finding, ScanOptions, ScanReport, Severity } from "./types.js";

const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
const AI_SCAN_MODEL = "deepseek-v4p1-flash-1214";
const MAX_PROMPT_FILES = 24;
const MAX_FILE_CHARS = 12_000;
const MAX_TOTAL_CHARS = 60_000;

interface RawAiFinding {
  title?: unknown;
  severity?: unknown;
  category?: unknown;
  file?: unknown;
  line?: unknown;
  evidence?: unknown;
  explanation?: unknown;
  impact?: unknown;
  fixSummary?: unknown;
}

function selectSourceFiles(files: FileMap): Array<[string, string]> {
  const entries = Object.entries(files)
    .filter(([name]) => /\.(?:[cm]?[jt]sx?|json|ya?ml|md)$/i.test(name) || /^\.env\.(?:example|production)$/.test(name))
    .sort(([a], [b]) => {
      const score = (f: string) =>
        /^server\//.test(f) ? 0
          : /^src\//.test(f) ? 1
            : f === "package.json" || f === "README.md" ? 2
              : 3;
      return score(a) - score(b) || a.localeCompare(b);
    });

  const selected: Array<[string, string]> = [];
  let total = 0;
  for (const [name, content] of entries) {
    if (selected.length >= MAX_PROMPT_FILES || total >= MAX_TOTAL_CHARS) break;
    const clipped = content.slice(0, MAX_FILE_CHARS);
    selected.push([name, clipped]);
    total += clipped.length;
  }
  return selected;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { /* fall through */ }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeSeverity(value: unknown): Severity {
  return value === "blocker" ? "blocker" : "warning";
}

function normalizeCategory(value: unknown): Category {
  return value === "build" || value === "runtime" || value === "network" || value === "config" || value === "security"
    ? value
    : "runtime";
}

function recomputeVerdict(report: ScanReport, findings: Finding[]): ScanReport {
  const severityRank: Record<Severity, number> = { blocker: 0, warning: 1 };
  const sorted = [...findings].sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const blockers = sorted.filter((f) => f.severity === "blocker").length;
  const warnings = sorted.filter((f) => f.severity === "warning").length;
  const passed = report.passed.length;
  const totalChecks = passed + blockers + warnings;
  const earned = passed + warnings * 0.25;
  const denominator = passed + warnings + blockers * 2;
  const score = totalChecks === 0 ? 0 : Math.round((100 * earned) / Math.max(denominator, 1));
  const ready = blockers === 0;
  const verdict: ScanReport["verdict"] = !ready ? "blocked" : warnings ? "almost" : "ready";
  return {
    ...report,
    ready,
    verdict,
    score,
    counts: { blockers, warnings, passed },
    findings: sorted,
    brainstormItems: buildBrainstormItems(sorted, report.documentationDrift),
  };
}

/**
 * Run a real Fireworks/Nexus AI code review on top of deterministic checks when
 * a Nexus/Fireworks API key is configured. Falls back cleanly to the baseline
 * report when no key is present or if the provider request fails.
 */
export async function enhanceScanWithAi(
  files: FileMap,
  baseline: ScanReport,
  _options: ScanOptions = {},
): Promise<ScanReport> {
  const configured = getConfiguredApiKey();
  if (!configured?.apiKey) return baseline;

  const selectedFiles = selectSourceFiles(files);
  if (selectedFiles.length === 0) return baseline;

  const existingSummary = baseline.findings.map((f) => `- ${f.ruleId} (${f.file}): ${f.title}`).join("\n") || "None";
  const fileBundle = selectedFiles
    .map(([name, content]) => `=== FILE: ${name} ===\n${content}`)
    .join("\n\n");

  const system = [
    "You are Spec Screen's AI code scanner powered by Nexus/Fireworks.",
    "Inspect the actual source code below for real runtime, security, validation, error-handling, or configuration bugs that the deterministic baseline missed.",
    "Do NOT repeat findings already listed in Baseline Findings.",
    "Every finding MUST cite an exact file path from the bundle and a real line or code snippet from that file.",
    "Return strict JSON: {\"findings\":[{\"title\":\"short bug title\",\"severity\":\"warning|blocker\",\"category\":\"runtime|security|network|config|build\",\"file\":\"exact/path\",\"line\":1,\"evidence\":\"exact code snippet\",\"explanation\":\"why it fails\",\"impact\":\"user/runtime impact\",\"fixSummary\":\"concrete fix\"}]}",
    "Return at most 3 high-signal, real findings (or an empty array if the code has no additional real bugs).",
  ].join(" ");

  const user = `Baseline Findings (do not duplicate):\n${existingSummary}\n\nSource Files:\n${fileBundle}`;

  try {
    const response = await fetch(FIREWORKS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${configured.apiKey}`,
      },
      body: JSON.stringify({
        model: AI_SCAN_MODEL,
        temperature: 0.1,
        max_tokens: 1500,
        reasoning_effort: "none",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) return baseline;
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = payload.choices?.[0]?.message?.content;
    if (!text) return baseline;
    const parsed = extractJsonObject(text);
    const rawFindings = Array.isArray(parsed?.findings) ? (parsed.findings as RawAiFinding[]) : [];
    const existingKeys = new Set(baseline.findings.map((f) => `${f.file}:${f.title.toLowerCase()}`));
    const aiFindings: Finding[] = [];

    for (let i = 0; i < rawFindings.length && aiFindings.length < 3; i += 1) {
      const item = rawFindings[i];
      const file = typeof item.file === "string" ? item.file.trim() : "";
      const title = typeof item.title === "string" ? item.title.trim().slice(0, 110) : "";
      if (!file || !title || files[file] === undefined) continue;
      const key = `${file}:${title.toLowerCase()}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `item-${i}`;
      const lineNum = typeof item.line === "number" && Number.isFinite(item.line) && item.line > 0 ? Math.floor(item.line) : undefined;
      aiFindings.push({
        id: `AI_SCAN:${file}:${slug}`,
        ruleId: "AI_SCAN",
        title,
        severity: normalizeSeverity(item.severity),
        category: normalizeCategory(item.category),
        file,
        ...(lineNum ? { line: lineNum } : {}),
        evidence: String(item.evidence ?? `Detected by Nexus AI scan in ${file}`).trim().slice(0, 220),
        explanation: String(item.explanation ?? "Detected by Nexus AI code inspection.").trim().slice(0, 360),
        impact: String(item.impact ?? "May cause runtime errors or unexpected behavior.").trim().slice(0, 300),
        fixSummary: String(item.fixSummary ?? "Inspect and fix the flagged code with OpenCode.").trim().slice(0, 300),
        autofix: false,
      });
    }

    if (aiFindings.length === 0) return baseline;
    return recomputeVerdict(baseline, [...baseline.findings, ...aiFindings]);
  } catch {
    return baseline;
  }
}

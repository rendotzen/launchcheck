import type { BrainstormItem, DocumentationDriftReport, Finding } from "./types.js";

function short(value: string, max = 110): string {
  const cleaned = value.replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
  return cleaned.length > max ? cleaned.slice(0, max - 1).trimEnd() + "…" : cleaned;
}

/** Derive lightweight Brainstorm/Propose prompts from open findings and drift items. */
export function buildBrainstormItems(findings: Finding[], drift: DocumentationDriftReport): BrainstormItem[] {
  const items: BrainstormItem[] = findings.slice(0, 10).map((finding) => {
    const stage = finding.autofix ? "propose" : "brainstorm";
    return {
      id: `brainstorm:${finding.id}`,
      stage,
      title: stage === "propose" ? `Propose: ${short(finding.fixSummary)}` : `Brainstorm: ${short(finding.title)}`,
      summary: stage === "propose"
        ? `Acceptance idea: remove the failure where ${short(finding.impact, 120)}. Likely owner: ${finding.file}.`
        : `${short(finding.explanation, 130)} Start by inspecting ${finding.file}.`,
      file: finding.file,
      sourceFindingId: finding.id,
      status: "open",
    };
  });

  if (drift.status === "checked") {
    for (const finding of drift.findings.slice(0, 4)) {
      items.push({
        id: `brainstorm:${finding.id}`,
        stage: "brainstorm",
        title: `Brainstorm docs: ${short(finding.title)}`,
        summary: short(finding.detail, 150),
        ...(finding.docFile ? { file: finding.docFile } : {}),
        sourceDriftId: finding.id,
        status: "open",
      });
    }
  }

  return items.slice(0, 14);
}

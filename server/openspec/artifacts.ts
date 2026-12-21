import fs from "node:fs";
import path from "node:path";
import { changeDirectory } from "./workspace.js";
import type { BrainstormNotes } from "../runner/types.js";
import type { DocumentationDriftFinding, DocumentationDriftReport, Finding } from "../engine/types.js";

const DOC_FIXABLE_KINDS = new Set(["undocumented_endpoint", "missing_docs"]);

function oneLine(value: string, max = 240): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function bulletList(items: string[], fallback: string): string {
  return (items.length ? items : [fallback]).map((item) => `- ${oneLine(item, 260)}`).join("\n");
}

function requirementScenario(name: string, when: string, then: string): string {
  return `#### Scenario: ${oneLine(name, 120)}\n- **WHEN** ${oneLine(when, 240)}\n- **THEN** ${oneLine(then, 240)}`;
}

export interface OpenSpecArtifactInput {
  projectName: string;
  taskSummary: string;
  notes: BrainstormNotes;
  scopedFindings: Finding[];
  drift: DocumentationDriftReport | null;
  includeDrift: boolean;
  autoApply: boolean;
  files: Record<string, string>;
}

export interface OpenSpecArtifactResult {
  capability: string;
  trackedTasks: number;
  manualFindings: number;
  manualDrift: number;
  writtenFiles: string[];
}

function trackedTask(group: number, index: number, description: string): string {
  return `- [ ] ${group}.${index} ${oneLine(description, 320)}`;
}

function buildTasks(input: OpenSpecArtifactInput): { content: string; tracked: number; manualFindings: number; manualDrift: number } {
  const fixTasks: string[] = [];
  const manualFollowUps: string[] = [];
  const autoFindings = input.scopedFindings.filter((finding) => finding.autofix);
  const manualFindings = input.scopedFindings.filter((finding) => !finding.autofix);

  for (const finding of autoFindings) {
    fixTasks.push(input.autoApply
      ? `Apply the safe fix for ${finding.ruleId} in ${finding.file} and verify the static scan no longer reports it.`
      : `Propose-only: keep ${finding.ruleId} in ${finding.file} unchanged and verify Execute records no source edit.`);
  }
  for (const finding of manualFindings) {
    manualFollowUps.push(`Review manual finding ${finding.ruleId} in ${finding.file}: ${finding.title}.`);
  }

  const docTasks: string[] = [];
  const manualDrift = (input.drift?.findings ?? []).filter((finding) => !DOC_FIXABLE_KINDS.has(finding.kind));
  const fixableDrift = (input.drift?.findings ?? []).filter((finding) => DOC_FIXABLE_KINDS.has(finding.kind));
  if (input.includeDrift && input.autoApply && fixableDrift.length > 0) {
    docTasks.push("Update project documentation (README or docs) to match implemented routes and verify documentation drift is zero.");
  } else if (input.includeDrift && !input.autoApply && (fixableDrift.length > 0 || manualDrift.length > 0)) {
    docTasks.push("Propose-only: report documentation drift without changing documentation and verify Archive stays locked.");
  }
  for (const finding of manualDrift) {
    manualFollowUps.push(`Resolve manual drift (${finding.kind}) in ${finding.docFile ?? finding.targetFile ?? "project docs"}: ${finding.title}.`);
  }

  const verificationTask = "Run OpenSpec validation, re-scan the bundle, and verify verification.json has status passed with the current bundle id before Archive.";

  let group = 1;
  const sections: string[] = ["# Tasks", ""];
  if (fixTasks.length > 0) {
    sections.push(`## ${group}. Source repairs`, "");
    fixTasks.forEach((task, index) => sections.push(trackedTask(group, index + 1, task)));
    sections.push("");
    group += 1;
  }
  if (docTasks.length > 0) {
    sections.push(`## ${group}. Documentation alignment`, "");
    docTasks.forEach((task, index) => sections.push(trackedTask(group, index + 1, task)));
    sections.push("");
    group += 1;
  }
  sections.push(`## ${group}. Verification evidence`, "", trackedTask(group, 1, verificationTask), "");
  const tracked = fixTasks.length + docTasks.length + 1;
  if (manualFollowUps.length > 0) {
    sections.push("## Workflow follow-up", "", ...manualFollowUps.map((item) => `- ${oneLine(item, 320)}`), "");
  }
  return { content: sections.join("\n").replace(/\n{3,}/g, "\n\n"), tracked, manualFindings: manualFindings.length, manualDrift: manualDrift.length };
}

function buildProposal(input: OpenSpecArtifactInput): string {
  const blockers = input.scopedFindings.filter((finding) => finding.severity === "blocker").length;
  const warnings = input.scopedFindings.length - blockers;
  const fixable = input.scopedFindings.filter((finding) => finding.autofix).length;
  const changes = [
    `Apply ${fixable} deterministic safe repair${fixable === 1 ? "" : "s"} to the in-memory bundle when approved.`,
    input.includeDrift ? "Check documentation drift and align documented routes with implemented endpoints." : "Leave documentation drift outside the automatic change scope, while keeping it visible in the final archive gate.",
    "Validate the change with Fission-AI OpenSpec and record machine-readable verification evidence before Archive.",
  ];
  if (!input.autoApply) changes.unshift("Propose-only execution: record the plan without modifying source or documentation.");
  return `# Proposal

## Why

${oneLine(input.projectName, 120)} currently reports ${input.scopedFindings.length} in-scope finding${input.scopedFindings.length === 1 ? "" : "s"} (${blockers} blocker${blockers === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}). The approved change should repair what can be repaired safely and preserve honest evidence about what remains.

## What Changes

${bulletList(changes, "Review the scoped findings without changing code.")}

## Capabilities

### New Capabilities

- \`launch-readiness\`: Defines observable launch-readiness behavior, verification evidence, and documentation alignment for this change.

### Modified Capabilities

## Impact

- Task summary: ${oneLine(input.taskSummary, 360)}
- Brainstorm goal: ${oneLine(input.notes.goal, 160)}
- Brainstorm scope: ${oneLine(input.notes.scope, 160)}
- Affected files: ${oneLine([...new Set(input.scopedFindings.map((finding) => finding.file))].join(", ") || "documentation only", 360)}
`;
}

function buildSpec(input: OpenSpecArtifactInput): string {
  const autoFindings = input.scopedFindings.filter((finding) => finding.autofix);
  const scenarios: string[] = [];
  for (const finding of autoFindings) {
    scenarios.push(requirementScenario(
      `${finding.ruleId} repair is verified`,
      `Execute runs the approved change for ${finding.file}`,
      `${finding.ruleId} is no longer reported by the static scan or the task remains explicitly unverified`,
    ));
  }
  if (scenarios.length === 0) {
    scenarios.push(requirementScenario(
      "No automatic source repair is claimed",
      "Execute runs a scope with no supported automatic repair",
      "no source file is changed and the verification receipt records the actual result",
    ));
  }
  const driftScenarios = [
    requirementScenario(
      "Documentation drift is measured against implemented routes",
      "the documentation drift hook runs against the current bundle",
      "undocumented routes and missing documentation are reported with evidence",
    ),
    requirementScenario(
      "Archive is blocked while drift remains",
      "Archive runs with a non-zero documentation drift count",
      "the archive action is rejected and the drift items remain visible",
    ),
  ];
  return `# Spec Delta

## Purpose

Defines observable launch-readiness behavior for ${oneLine(input.projectName, 100)} so operators can rely on verified repairs and aligned documentation instead of unsupported completion claims.

## ADDED Requirements

### Requirement: Supported launch repairs are applied and verified
The system SHALL apply the approved deterministic repairs for in-scope findings and SHALL report any manual findings that remain for follow-up.

${scenarios.join("\n\n")}

### Requirement: Verification evidence is recorded before archive
The system SHALL run OpenSpec validation, re-scan the resulting bundle, and write a machine-readable verification receipt with a matching bundle identifier before Archive is allowed.

${requirementScenario(
  "Verification receipt is written by the runner",
  "Execute completes its checks",
  "verification.json is written with passed or failed status and the current bundle id",
)}

${requirementScenario(
  "Archive requires passing evidence",
  "Archive is requested without passing evidence for the current bundle",
  "Archive is rejected and the change remains open",
)}

### Requirement: Documentation stays aligned with implemented routes
The system SHALL compare project documentation with implemented routes and SHALL block Archive when documentation drift remains.

${driftScenarios.join("\n\n")}
`;
}

function buildDesign(input: OpenSpecArtifactInput, changeId: string): string {
  return `# Design

## Context

See proposal.md — Why. The run uses Fission-AI OpenSpec 2.4.1 with the spec-driven schema. The UI maps OpenSpec explore to Brainstorm and OpenSpec apply to Execute.

## Goals / Non-Goals

**Goals:**
- Produce valid OpenSpec planning artifacts before approval.
- Run real validation and record verification evidence instead of accepting agent claims.
- Block Archive when documentation drift remains.

**Non-Goals:**
- Claim build, test, runtime, or browser verification that did not actually run.
- Modify the original user source outside the run workspace.

## Decisions

- Use the real OpenSpec CLI for change creation, validation, apply instructions, and archive.
- Store verification evidence at openspec/changes/${changeId}/verification.json with the exact bundle id.
- Keep manual findings as workflow follow-ups so tracked tasks represent verifiable work.

## Risks / Trade-offs

- Uploaded projects are verified by static checks and OpenSpec validation, not by running arbitrary dependencies. Build, tests, runtime, and browser checks remain explicitly not_run.
- Archive requires zero documentation drift, so unresolved drift must be repaired before closing the change.
`;
}

function writeText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

export function writeOpenSpecArtifacts(runId: string, workspace: string, changeId: string, input: OpenSpecArtifactInput): OpenSpecArtifactResult {
  const dir = changeDirectory(workspace, changeId);
  const tasks = buildTasks(input);
  const proposal = buildProposal(input);
  const spec = buildSpec(input);
  const design = buildDesign(input, changeId);
  writeText(path.join(dir, "proposal.md"), proposal);
  writeText(path.join(dir, "specs", "launch-readiness", "spec.md"), spec);
  writeText(path.join(dir, "design.md"), design);
  writeText(path.join(dir, "tasks.md"), tasks.content);
  return {
    capability: "launch-readiness",
    trackedTasks: tasks.tracked,
    manualFindings: tasks.manualFindings,
    manualDrift: tasks.manualDrift,
    writtenFiles: [
      path.posix.join("openspec", "changes", changeId, "proposal.md"),
      path.posix.join("openspec", "changes", changeId, "specs", "launch-readiness", "spec.md"),
      path.posix.join("openspec", "changes", changeId, "design.md"),
      path.posix.join("openspec", "changes", changeId, "tasks.md"),
    ],
  };
}

export function manualDriftFindings(drift: DocumentationDriftReport | null): DocumentationDriftFinding[] {
  return (drift?.findings ?? []).filter((finding) => !DOC_FIXABLE_KINDS.has(finding.kind));
}

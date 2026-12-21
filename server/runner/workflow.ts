import { createHash, randomUUID } from "node:crypto";
import { createTwoFilesPatch } from "diff";
import { applyDocumentationFixes, checkDocumentationDrift } from "../engine/docDrift.js";
import { applySafeFixes } from "../engine/fixer.js";
import { publicReport, scanFiles } from "../engine/scanner.js";
import { bundleId } from "../engine/verification.js";
import {
  archiveOpenSpecChange,
  createOpenSpecRun,
  getOpenSpecApplyInstructions,
  getOpenSpecWorkspace,
  markOpenSpecTasks,
  readArtifactStatus,
  readVerificationEvidence,
  validateOpenSpecChange,
  verificationEvidencePath,
  writeBundleFiles,
  writeDriftEvidence,
  writeOpenSpecArtifacts,
  writeVerificationEvidence,
} from "../openspec/index.js";
import type { OpenSpecVerificationEvidence } from "../openspec/types.js";
import type { AppliedFix, DocumentationDriftReport, FileMap, Finding, FixVerification, ScanOptions, ScanReport } from "../engine/types.js";
import type { RoutedStage, RoutingConfig } from "../routing/policy.js";
import { runStore } from "./store.js";
import type {
  BrainstormAnswer,
  BrainstormNotes,
  BrainstormQuestion,
  BrainstormState,
  ExecutionResult,
  Proposal,
  ProposalScope,
  ProposalTask,
  RunFinding,
  RunRecord,
} from "./types.js";

export const GOAL_OPTIONS = [
  "Fix deployment blockers",
  "Fix blockers and warnings",
  "Documentation drift only",
  "Something else",
] as const;

export const SCOPE_OPTIONS = [
  "All findings",
  "Blockers only",
  "Safe automatic fixes only",
  "Let me choose",
] as const;

export const DRIFT_OPTIONS = [
  "Yes - check and fix deterministic drift",
  "Yes - check only",
  "No",
] as const;

export const EXECUTE_OPTIONS = [
  "Apply safe fixes automatically",
  "Propose only - do not apply",
] as const;

export interface StartWorkflowInput {
  projectId?: string | null;
  projectName: string;
  taskSummary: string;
  findings: RunFinding[];
  routes: RoutedStage[];
  routingConfig: RoutingConfig;
  files: FileMap;
  scanOptions?: ScanOptions;
}

function httpError(message: string, status: number, code: string): Error {
  return Object.assign(new Error(message), { status, code });
}

function requireRun(runId: string): RunRecord {
  const run = runStore.getRun(runId);
  if (!run) throw httpError("Run not found.", 404, "RUN_NOT_FOUND");
  return run;
}

function toRunFindings(findings: Finding[]): RunFinding[] {
  return findings.map((finding) => ({
    ...(finding.id ? { id: finding.id } : {}),
    ruleId: finding.ruleId,
    title: finding.title,
    severity: finding.severity,
    file: finding.file,
  }));
}

export function buildBrainstormQuestions(report: ScanReport): BrainstormQuestion[] {
  const driftNote = report.documentationDrift.status === "checked"
    ? `${report.documentationDrift.driftCount} drift item${report.documentationDrift.driftCount === 1 ? "" : "s"}`
    : "documentation drift not checked yet";
  const topFindings = report.findings.slice(0, 4).map((finding) => finding.title).join("; ");
  return [
    {
      id: "goal",
      prompt: "What should this run accomplish?",
      hint: `Current scan: ${report.counts.blockers} blocker${report.counts.blockers === 1 ? "" : "s"}, ${report.counts.warnings} warning${report.counts.warnings === 1 ? "" : "s"}, ${driftNote}.`,
      kind: "choice",
      options: [...GOAL_OPTIONS],
      required: true,
    },
    {
      id: "scope",
      prompt: "Which findings should the proposal include?",
      hint: topFindings ? `Open findings include: ${topFindings}${report.findings.length > 4 ? "; …" : "."}` : "The static scan currently has no open findings.",
      kind: "choice",
      options: [...SCOPE_OPTIONS],
      required: true,
    },
    {
      id: "drift",
      prompt: "Should documentation drift be part of this change?",
      hint: "Drift compares README/docs links, npm scripts, and endpoints with the implemented bundle.",
      kind: "choice",
      options: [...DRIFT_OPTIONS],
      required: true,
    },
    {
      id: "execute",
      prompt: "When Execute runs, how should the approved change be applied?",
      hint: "Deterministic safe fixes update the in-memory bundle; your files on disk are never modified.",
      kind: "choice",
      options: [...EXECUTE_OPTIONS],
      required: true,
    },
    {
      id: "notes",
      prompt: "Anything the scanner cannot see that should shape this change?",
      hint: "Optional. Constraints, priorities, or context for the proposal.",
      kind: "text",
      required: false,
    },
  ];
}

function normalizeAnswer(question: BrainstormQuestion, raw: unknown): string {
  if (typeof raw !== "string") throw httpError(`${question.id} must be text.`, 400, "BRAINSTORM_ANSWER_INVALID");
  const answer = raw.trim().slice(0, 600);
  if (!answer && question.required) throw httpError(`Answer the "${question.id}" question before continuing.`, 400, "BRAINSTORM_ANSWER_REQUIRED");
  if (question.kind === "choice" && answer && !(question.options ?? []).includes(answer)) {
    throw httpError(`Choose one of the offered options for "${question.id}".`, 400, "BRAINSTORM_ANSWER_INVALID");
  }
  return answer;
}

function allQuestionsAnswered(brainstorm: BrainstormState): boolean {
  return brainstorm.questions.every((question) => brainstorm.answers.some((answer) => {
    if (answer.questionId !== question.id) return false;
    return question.required ? answer.answer.trim().length > 0 : true;
  }));
}

export function buildBrainstormNotes(answers: BrainstormAnswer[]): BrainstormNotes {
  const get = (id: string) => answers.find((answer) => answer.questionId === id)?.answer.trim() ?? "";
  const goal = get("goal") || GOAL_OPTIONS[0];
  const scope = get("scope") || SCOPE_OPTIONS[0];
  const drift = get("drift") || DRIFT_OPTIONS[0];
  const executeMode = get("execute") || EXECUTE_OPTIONS[0];
  const scopeDetail = get("scope_detail");
  const goalDetail = get("goal_detail");
  const notes = get("notes");
  const assumptions: string[] = [];
  if (goal === GOAL_OPTIONS[3]) assumptions.push(`Custom goal: ${goalDetail || "not specified; using deployment blockers."}`);
  if (scope === SCOPE_OPTIONS[3]) assumptions.push(`Custom scope: ${scopeDetail || "not specified; using blockers."}`);
  if (!notes) assumptions.push("No extra context was provided beyond the scanner evidence.");
  const completedAt = new Date().toISOString();
  const goalText = goal === GOAL_OPTIONS[3] && goalDetail ? `Something else: ${goalDetail}` : goal;
  const summary = `Goal: ${goalText}. Scope: ${scope}. Drift: ${drift}. Execute: ${executeMode}.`;
  return { goal, scope, drift, executeMode, scopeDetail, notes, summary, assumptions, completedAt };
}

export function startWorkflow(input: StartWorkflowInput): { run: RunRecord; events: ReturnType<typeof runStore.getEvents> } {
  const report = publicReport(scanFiles(input.files, input.scanOptions ?? {}));
  const questions = buildBrainstormQuestions(report);
  const now = new Date().toISOString();
  const brainstorm: BrainstormState = {
    status: "in_progress",
    questions,
    answers: [],
    notes: null,
    startedAt: now,
    completedAt: null,
  };
  const runId = `run_${randomUUID()}`;
  const openspec = createOpenSpecRun(runId, input.projectName, input.files);
  const { run } = runStore.createRun({
    id: runId,
    projectId: input.projectId ?? null,
    projectName: input.projectName,
    taskSummary: input.taskSummary,
    findings: input.findings,
    routes: input.routes,
    routingConfig: input.routingConfig,
    files: input.files,
    report,
    brainstorm,
    openspec,
  });
  runStore.appendEvent(run.id, "run.queued", {
    projectName: input.projectName,
    taskSummary: input.taskSummary,
    findingCount: input.findings.length,
    runnerConnected: true,
  }, "queued");
  runStore.appendEvent(run.id, "routing.resolved", { routes: input.routes });
  runStore.appendEvent(run.id, "run.started", { message: "The in-process Spec Screen runner started Brainstorm." });
  runStore.appendEvent(run.id, "openspec.change.created", {
    framework: openspec.framework,
    version: openspec.version,
    changeId: openspec.changeId,
    changeRelativePath: openspec.changeRelativePath,
    stageAliases: openspec.stageAliases,
    message: `Created real OpenSpec change ${openspec.changeId} in an isolated workspace. OpenSpec explore maps to Brainstorm; apply maps to Execute.`,
  }, "completed", "brainstorm");
  runStore.appendEvent(run.id, "stage.started", { message: "Brainstorm started. Interviewing the user before planning." }, "active", "brainstorm");
  for (const question of questions) {
    runStore.appendEvent(run.id, "brainstorm.question", { question }, "awaiting_user", "brainstorm");
  }
  return { run: runStore.getRun(run.id)!, events: runStore.getEvents(run.id) ?? [] };
}

export function answerBrainstorm(runId: string, questionId: unknown, rawAnswer: unknown): RunRecord {
  const run = requireRun(runId);
  if (!run.brainstorm) throw httpError("This run has no brainstorm interview.", 409, "BRAINSTORM_UNAVAILABLE");
  if (run.brainstorm.status === "completed") throw httpError("The brainstorm interview is already complete.", 409, "BRAINSTORM_COMPLETED");
  if (typeof questionId !== "string" || !questionId) throw httpError("questionId is required.", 400, "BRAINSTORM_QUESTION_INVALID");
  const question = run.brainstorm.questions.find((item) => item.id === questionId);
  if (!question) throw httpError("Unknown brainstorm question.", 400, "BRAINSTORM_QUESTION_INVALID");
  const answer = normalizeAnswer(question, rawAnswer);
  const now = new Date().toISOString();

  let addedFollowUp: BrainstormQuestion | null = null;
  let removedFollowUps: string[] = [];
  const updated = runStore.updateRun(runId, (record) => {
    const brainstorm = record.brainstorm!;
    const existing = brainstorm.answers.find((item) => item.questionId === questionId);
    if (existing) {
      existing.answer = answer;
      existing.answeredAt = now;
    } else {
      brainstorm.answers.push({ questionId, prompt: question.prompt, answer, answeredAt: now });
    }

    const desiredFollowUps: BrainstormQuestion[] = [];
    if (questionId === "goal" && answer === GOAL_OPTIONS[3]) {
      desiredFollowUps.push({ id: "goal_detail", prompt: "What outcome do you want from this run?", kind: "text", required: true, followUpOf: "goal" });
    }
    if (questionId === "scope" && answer === SCOPE_OPTIONS[3]) {
      desiredFollowUps.push({ id: "scope_detail", prompt: "Which rules, files, or findings should be included?", kind: "text", required: true, followUpOf: "scope" });
    }
    for (const followUp of desiredFollowUps) {
      if (!brainstorm.questions.some((item) => item.id === followUp.id)) {
        brainstorm.questions.push(followUp);
        addedFollowUp = followUp;
      }
    }
    if (questionId === "goal" || questionId === "scope") {
      const trigger = questionId === "goal" ? GOAL_OPTIONS[3] : SCOPE_OPTIONS[3];
      if (answer !== trigger) {
        const toRemove = brainstorm.questions.filter((item) => item.followUpOf === questionId).map((item) => item.id);
        removedFollowUps = toRemove;
        brainstorm.questions = brainstorm.questions.filter((item) => item.followUpOf !== questionId);
        brainstorm.answers = brainstorm.answers.filter((item) => !toRemove.includes(item.questionId));
      }
    }
    if (allQuestionsAnswered(brainstorm)) {
      brainstorm.status = "completed";
      brainstorm.completedAt = now;
      brainstorm.notes = buildBrainstormNotes(brainstorm.answers);
      record.status = "brainstormed";
    }
  });

  runStore.appendEvent(runId, "brainstorm.answered", { questionId, prompt: question.prompt, answer }, "awaiting_user", "brainstorm");
  if (addedFollowUp) {
    runStore.appendEvent(runId, "brainstorm.question", { question: addedFollowUp }, "awaiting_user", "brainstorm");
  }
  for (const removed of removedFollowUps) {
    runStore.appendEvent(runId, "brainstorm.answered", { questionId: removed, removed: true, message: "Follow-up question removed after the answer changed." }, "awaiting_user", "brainstorm");
  }
  if (updated.brainstorm?.status === "completed") {
    runStore.appendEvent(runId, "brainstorm.completed", { notes: updated.brainstorm.notes, answerCount: updated.brainstorm.answers.length }, "completed", "brainstorm");
    runStore.appendEvent(runId, "stage.completed", { message: "Brainstorm complete. The interview notes are ready for Propose." }, "completed", "brainstorm");
  }
  return runStore.getRun(runId)!;
}

function scopedFindings(findings: Finding[], notes: BrainstormNotes): Finding[] {
  let scoped = [...findings];
  if (notes.goal === GOAL_OPTIONS[2]) return [];
  if (notes.goal === GOAL_OPTIONS[0]) scoped = scoped.filter((finding) => finding.severity === "blocker");
  if (notes.scope === SCOPE_OPTIONS[1]) scoped = scoped.filter((finding) => finding.severity === "blocker");
  else if (notes.scope === SCOPE_OPTIONS[2]) scoped = scoped.filter((finding) => finding.autofix);
  else if (notes.scope === SCOPE_OPTIONS[3]) {
    const tokens = notes.scopeDetail.toLowerCase().split(/[\s,;]+/).filter((token) => token.length >= 3);
    if (tokens.length) {
      const matched = scoped.filter((finding) => tokens.some((token) => (
        finding.ruleId.toLowerCase().includes(token)
        || finding.file.toLowerCase().includes(token)
        || finding.id.toLowerCase().includes(token)
        || finding.title.toLowerCase().includes(token)
      )));
      scoped = matched.length ? matched : scoped.filter((finding) => finding.severity === "blocker");
    } else {
      scoped = scoped.filter((finding) => finding.severity === "blocker");
    }
  }
  return scoped;
}

function proposalFingerprint(changeId: string, title: string, scope: ProposalScope, tasks: ProposalTask[], acceptance: string[]): string {
  return createHash("sha256").update(JSON.stringify({ changeId, title, scope, tasks: tasks.map((task) => [task.id, task.title]), acceptance })).digest("hex");
}

const DOC_FIXABLE_KINDS = new Set(["undocumented_endpoint", "missing_docs"]);

export function createProposal(runId: string): RunRecord {
  const run = requireRun(runId);
  if (!run.brainstorm || run.brainstorm.status !== "completed" || !run.brainstorm.notes) {
    throw httpError("Finish the Brainstorm interview before creating a proposal.", 409, "BRAINSTORM_REQUIRED");
  }
  if (!run.report) throw httpError("This run has no scan report.", 409, "RUN_REPORT_MISSING");
  if (run.proposal?.approval.status === "approved") {
    throw httpError("The current proposal is already approved. Execute or archive it before creating another.", 409, "PROPOSAL_ALREADY_APPROVED");
  }
  const notes = run.brainstorm.notes;
  const scoped = scopedFindings(run.report.findings, notes);
  const includeDrift = notes.drift !== DRIFT_OPTIONS[2];
  const autoApply = notes.executeMode !== EXECUTE_OPTIONS[1];
  const drift = includeDrift && run.files ? checkDocumentationDrift(run.files, run.report.architecture.routes) : null;

  const tasks: ProposalTask[] = scoped.map((finding) => ({
    id: `task:fix:${finding.id}`,
    kind: finding.autofix ? "fix" : "manual",
    title: finding.autofix ? `Apply safe fix: ${finding.fixSummary}` : `Review manually: ${finding.fixSummary}`,
    detail: `${finding.severity} · ${finding.file} · ${finding.ruleId}`,
    file: finding.file,
    ruleId: finding.ruleId,
  }));
  if (drift) {
    for (const finding of drift.findings) {
      tasks.push({
        id: `task:drift:${finding.id}`,
        kind: DOC_FIXABLE_KINDS.has(finding.kind) ? "docs" : "manual",
        title: DOC_FIXABLE_KINDS.has(finding.kind) ? `Document: ${finding.title}` : `Review drift: ${finding.title}`,
        detail: finding.detail,
        ...(finding.docFile ? { file: finding.docFile } : finding.targetFile ? { file: finding.targetFile } : {}),
      });
    }
  }
  tasks.push({
    id: "task:verify",
    kind: "verify",
    title: "Re-scan and record check evidence",
    detail: "Deterministic static checks run after Execute. Build, tests, runtime, and browser checks remain not run.",
  });

  const scope: ProposalScope = {
    findingIds: scoped.map((finding) => finding.id),
    ruleIds: [...new Set(scoped.map((finding) => finding.ruleId))],
    includeWarnings: scoped.some((finding) => finding.severity === "warning"),
    includeDrift,
    autoApply,
  };
  const fixableCount = scoped.filter((finding) => finding.autofix).length;
  const manualCount = scoped.length - fixableCount;
  const acceptance: string[] = [];
  if (fixableCount) acceptance.push(`${fixableCount} in-scope safe fix${fixableCount === 1 ? " is" : "es are"} applied and no longer detected by the static scan.`);
  if (manualCount) acceptance.push(`${manualCount} manual finding${manualCount === 1 ? " remains" : "s remain"} listed for review (${scoped.filter((finding) => !finding.autofix).map((finding) => finding.ruleId).join(", ")}).`);
  if (includeDrift) acceptance.push(autoApply ? "Documentation drift is re-checked after Execute and deterministic doc gaps are fixed." : "Documentation drift is re-checked and reported without changing files.");
  acceptance.push("Execute records real events and a verification receipt; Archive unlocks only when the checks pass.");

  const title = notes.goal === GOAL_OPTIONS[2]
    ? `Documentation drift plan for ${run.projectName}`
    : scoped.length
      ? `Fix ${scoped.length} finding${scoped.length === 1 ? "" : "s"} in ${run.projectName}`
      : `Review ${run.projectName} with no automatic fixes`;
  const summary = `${notes.summary} Proposal covers ${scoped.length} finding${scoped.length === 1 ? "" : "s"}${includeDrift ? ` and ${drift?.driftCount ?? 0} drift item${drift?.driftCount === 1 ? "" : "s"}` : ""}. ${autoApply ? "Execute will apply deterministic safe fixes to the in-memory bundle." : "Execute will record the plan without changing files."}`;
  if (!run.openspec) throw httpError("This run has no OpenSpec change.", 409, "OPENSPEC_CHANGE_MISSING");
  const openspecWorkspace = getOpenSpecWorkspace(runId);
  writeOpenSpecArtifacts(runId, openspecWorkspace, run.openspec.changeId, {
    projectName: run.projectName,
    taskSummary: run.taskSummary,
    notes,
    scopedFindings: scoped,
    drift,
    includeDrift,
    autoApply,
    files: run.files ?? {},
  });
  const openspecValidation = validateOpenSpecChange(runId, run.openspec.changeId);
  const openspecArtifacts = readArtifactStatus(openspecWorkspace, run.openspec.changeId);
  runStore.updateRun(runId, (record) => {
    if (record.openspec) {
      record.openspec = { ...record.openspec, artifacts: openspecArtifacts, validation: openspecValidation };
    }
  });
  if (!openspecValidation.valid) {
    const detail = openspecValidation.issues.map((issue) => issue.message).join(" ");
    runStore.appendEvent(runId, "openspec.validated", {
      changeId: run.openspec.changeId,
      valid: false,
      issues: openspecValidation.issues,
      summary: openspecValidation.summary,
    }, "failed", "propose");
    throw httpError(`OpenSpec validation failed for ${run.openspec.changeId}. ${detail}`, 422, "OPENSPEC_VALIDATION_FAILED");
  }
  const proposal: Proposal = {
    id: `prop_${createHash("sha256").update(`${runId}:${Date.now()}:${title}`).digest("hex").slice(0, 12)}`,
    title,
    summary,
    goals: [notes.goal === GOAL_OPTIONS[3] && notes.scopeDetail ? `Something else: ${notes.scopeDetail}` : notes.goal],
    nonGoals: [
      "No build, runtime, or browser verification is claimed by this static workflow.",
      ...(includeDrift ? [] : ["Documentation drift is out of scope for this change."]),
    ],
    scope,
    acceptance,
    tasks,
    files: [...new Set(tasks.map((task) => task.file).filter((file): file is string => Boolean(file)))].sort(),
    createdAt: new Date().toISOString(),
    fingerprint: proposalFingerprint(run.openspec.changeId, title, scope, tasks, acceptance),
    approval: { status: "pending", decidedAt: null },
  };

  runStore.updateRun(runId, (record) => {
    record.proposal = proposal;
    record.drift = drift ?? record.drift;
    if (drift && record.report) record.report = { ...record.report, documentationDrift: drift };
    record.status = "proposed";
  });
  runStore.appendEvent(runId, "stage.started", { message: "Propose started from the brainstorm notes." }, "active", "propose");
  runStore.appendEvent(runId, "openspec.validated", {
    changeId: run.openspec.changeId,
    valid: openspecValidation.valid,
    summary: openspecValidation.summary,
    artifacts: openspecArtifacts,
    command: openspecValidation.command,
  }, "completed", "propose");
  if (drift) {
    runStore.appendEvent(runId, "drift.checked", { driftCount: drift.driftCount, summary: drift.summary, findings: drift.findings }, drift.driftCount === 0 ? "completed" : "failed", "drift");
  }
  runStore.appendEvent(runId, "proposal.created", {
    proposalId: proposal.id,
    title: proposal.title,
    taskCount: proposal.tasks.length,
    fingerprint: proposal.fingerprint,
    includeDrift,
    autoApply,
  }, "awaiting_approval", "propose");
  return runStore.getRun(runId)!;
}

export function decideProposal(runId: string, approve: unknown, fingerprint: unknown): RunRecord {
  const run = requireRun(runId);
  if (!run.proposal) throw httpError("Create a proposal before approving or rejecting it.", 409, "PROPOSAL_REQUIRED");
  if (typeof approve !== "boolean") throw httpError("approve must be a boolean.", 400, "PROPOSAL_DECISION_INVALID");
  if (run.proposal.approval.status === "approved") throw httpError("The proposal is already approved.", 409, "PROPOSAL_ALREADY_DECIDED");
  if (run.proposal.approval.status === "rejected") throw httpError("This proposal was rejected. Create a new proposal first.", 409, "PROPOSAL_ALREADY_DECIDED");
  if (typeof fingerprint !== "string" || fingerprint !== run.proposal.fingerprint) {
    throw httpError("The proposal changed after you reviewed it. Reload it before approving.", 409, "PROPOSAL_CHANGED");
  }
  const now = new Date().toISOString();
  runStore.updateRun(runId, (record) => {
    if (!record.proposal) return;
    record.proposal.approval = { status: approve ? "approved" : "rejected", decidedAt: now };
    record.status = approve ? "approved" : "brainstormed";
  });
  if (approve) {
    runStore.appendEvent(runId, "proposal.approved", { proposalId: run.proposal.id, title: run.proposal.title, fingerprint }, "completed", "propose");
    runStore.appendEvent(runId, "stage.completed", { message: "Proposal approved. Execute is now available." }, "completed", "propose");
  } else {
    runStore.appendEvent(runId, "proposal.rejected", { proposalId: run.proposal.id, title: run.proposal.title }, "failed", "propose");
    runStore.appendEvent(runId, "stage.failed", { message: "Proposal rejected. Revise the brainstorm answers or create a new proposal." }, "failed", "propose");
  }
  return runStore.getRun(runId)!;
}

function buildDiff(original: FileMap, next: FileMap): string {
  const changedFiles = [...new Set([...Object.keys(original), ...Object.keys(next)])].filter((file) => original[file] !== next[file]);
  return changedFiles.map((file) => createTwoFilesPatch(`a/${file}`, `b/${file}`, original[file] ?? "", next[file] ?? "", "", "", { context: 2 })).join("\n");
}

export function executeProposal(runId: string): RunRecord {
  const run = requireRun(runId);
  if (!run.proposal) throw httpError("Create and approve a proposal before executing.", 409, "PROPOSAL_REQUIRED");
  if (run.proposal.approval.status !== "approved") throw httpError("Approve the proposal before executing it.", 409, "PROPOSAL_NOT_APPROVED");
  if (!run.files || !run.report) throw httpError("This run has no bundle to execute.", 409, "RUN_BUNDLE_MISSING");
  if (!run.openspec) throw httpError("This run has no OpenSpec change.", 409, "OPENSPEC_CHANGE_MISSING");
  const workspace = getOpenSpecWorkspace(runId);
  const applyBefore = getOpenSpecApplyInstructions(runId, run.openspec.changeId);
  const lifecycle = applyBefore.lifecycle;
  const verificationHook = lifecycle?.completed.find((action) => action.id === "verify-evidence");
  if (!verificationHook) {
    throw httpError("OpenSpec did not load the verification lifecycle hook for this change.", 409, "OPENSPEC_HOOK_MISSING");
  }

  const scope = run.proposal.scope;
  const originalFiles = { ...run.files };
  let files: FileMap = { ...run.files };
  const applied: AppliedFix[] = [];
  let docChanges: ExecutionResult["docChanges"] = [];
  const scanOptions: ScanOptions = { runDocumentationDrift: scope.includeDrift };

  runStore.updateRun(runId, (record) => { record.status = "executing"; });
  runStore.appendEvent(runId, "stage.started", { message: scope.autoApply ? "Execute started. Applying the approved deterministic changes." : "Execute started in propose-only mode. No files will be changed." }, "active", "execute");

  if (scope.autoApply) {
    const fixResult = applySafeFixes(files, scanOptions, { findingIds: scope.findingIds });
    if (fixResult.applied.length) {
      files = fixResult.files;
      applied.push(...fixResult.applied);
    }
    if (scope.includeDrift) {
      const driftBefore = checkDocumentationDrift(files, run.report.architecture.routes);
      const docResult = applyDocumentationFixes(files, driftBefore);
      if (docResult.applied.length) {
        files = docResult.files;
        docChanges = docResult.applied;
      }
    }
  }

  writeBundleFiles(workspace, files);
  const report = scanFiles(files, scanOptions);
  const publicScan = publicReport(report);
  const remainingAutofix = report.findings.filter((finding) => finding.autofix && scope.findingIds.includes(finding.id));
  const manualRemaining = report.findings.filter((finding) => scope.findingIds.includes(finding.id) && !finding.autofix);
  const driftAfter = scope.includeDrift ? report.documentationDrift : null;
  const remainingFixableDrift = driftAfter?.findings.filter((finding) => DOC_FIXABLE_KINDS.has(finding.kind)) ?? [];
  const staticOk = scope.autoApply && remainingAutofix.length === 0;
  const driftOk = !scope.includeDrift || !scope.autoApply || remainingFixableDrift.length === 0;
  const openspecOk = run.openspec.validation?.valid === true && applyBefore.state !== "blocked";
  const basePassed = staticOk && driftOk && openspecOk;
  markOpenSpecTasks(workspace, run.openspec.changeId, basePassed);
  const applyAfter = getOpenSpecApplyInstructions(runId, run.openspec.changeId);
  const tasksComplete = !applyAfter.taskTrackingConfigured || applyAfter.progress.remaining === 0;
  const passed = basePassed && tasksComplete && applyAfter.state !== "blocked";
  const checkedAt = new Date().toISOString();
  const staticDetail = scope.autoApply
    ? `Applied ${applied.length} safe fix${applied.length === 1 ? "" : "es"}. ${report.counts.blockers} blocker${report.counts.blockers === 1 ? "" : "s"} and ${report.counts.warnings} warning${report.counts.warnings === 1 ? "" : "s"} remain in the static scan.${manualRemaining.length ? ` Manual findings still need review: ${manualRemaining.map((finding) => finding.ruleId).join(", ")}.` : ""}`
    : "No files were changed because the brainstorm selected propose-only execution.";
  const checks: FixVerification["checks"] = [
    { id: "static", title: "Supported source and configuration checks", status: staticOk ? "passed" : "failed", detail: staticDetail },
    {
      id: "openspec",
      title: "OpenSpec validation and lifecycle hook",
      status: passed ? "passed" : "failed",
      detail: `OpenSpec ${run.openspec.version} ${run.openspec.validation?.valid ? "validated" : "did not validate"} change ${run.openspec.changeId}; apply state ${applyAfter.state}; ${applyAfter.progress.complete}/${applyAfter.progress.total} tracked tasks complete; hook ${verificationHook.id} (${verificationHook.mode}) loaded from change.apply.completed.`,
    },
  ];
  if (scope.includeDrift) {
    checks.push({
      id: "drift",
      title: "Documentation drift check",
      status: driftOk ? "passed" : "failed",
      detail: scope.autoApply
        ? `${driftAfter?.driftCount ?? 0} drift item${driftAfter?.driftCount === 1 ? "" : "s"} remain after execution; ${docChanges.length} documentation update${docChanges.length === 1 ? "" : "s"} applied.`
        : `${driftAfter?.driftCount ?? 0} drift item${driftAfter?.driftCount === 1 ? "" : "s"} reported; no files changed in propose-only mode.`,
    });
  }
  checks.push(
    { id: "build", title: "Production build", status: "not_run", detail: "This workflow does not install dependencies or build the bundle." },
    { id: "tests", title: "Acceptance and regression tests", status: "not_run", detail: "Issue-specific acceptance scenarios and regression tests have not run." },
    { id: "runtime", title: "Startup and health checks", status: "not_run", detail: "The bundle has not been started or probed by this workflow." },
    { id: "browser", title: "Browser walkthrough", status: "not_run", detail: "No browser has exercised the repaired user journey or checked its network responses." },
  );
  const verification: FixVerification = {
    bundleId: bundleId(files),
    checkedAt,
    scope: "static_only",
    status: passed ? "passed" : "blocked",
    canClaimFixed: passed,
    canArchive: passed,
    checks,
    fixes: applied.map((fix) => ({
      findingId: fix.findingId,
      title: fix.title,
      file: fix.file,
      status: report.findings.some((finding) => finding.id === fix.findingId) ? "still_detected" : "resolved_static",
    })),
  };
  const evidence: OpenSpecVerificationEvidence = {
    schemaVersion: 1,
    runner: "spec-screen-openspec-runner",
    framework: "Fission-AI/OpenSpec",
    openspecVersion: run.openspec.version,
    changeId: run.openspec.changeId,
    status: passed ? "passed" : "failed",
    checkedAt,
    bundleId: verification.bundleId,
    openspecValid: openspecOk,
    applyState: applyAfter.state,
    lifecycleHooks: [...(lifecycle?.before ?? []), ...(lifecycle?.completed ?? [])].map((action) => action.id),
    checks: checks.map((check) => ({ id: check.id, status: check.status, detail: check.detail })),
  };
  writeVerificationEvidence(workspace, run.openspec.changeId, evidence);
  const relativeEvidencePath = `openspec/changes/${run.openspec.changeId}/verification.json`;
  const diff = buildDiff(originalFiles, files);
  const execution: ExecutionResult = {
    executedAt: checkedAt,
    applied,
    docChanges,
    diff,
    report: publicScan,
    files,
    verification,
    remainingFindings: toRunFindings(report.findings),
    drift: driftAfter,
    openspecValidation: run.openspec.validation,
    verificationEvidencePath: relativeEvidencePath,
  };

  runStore.updateRun(runId, (record) => {
    record.files = files;
    record.report = publicScan;
    record.execution = execution;
    record.drift = driftAfter ?? record.drift;
    record.status = passed ? "executed" : "failed";
    if (record.openspec) {
      record.openspec = {
        ...record.openspec,
        artifacts: readArtifactStatus(workspace, record.openspec.changeId),
        lifecycle,
        applyState: applyAfter.state,
        evidencePath: relativeEvidencePath,
        evidence: {
          status: passed ? "passed" : "failed",
          bundleId: verification.bundleId,
          checkedAt,
        },
      };
    }
  });
  runStore.appendEvent(runId, "verification.evidence.recorded", {
    changeId: run.openspec.changeId,
    path: relativeEvidencePath,
    status: evidence.status,
    bundleId: evidence.bundleId,
    openspecValid: evidence.openspecValid,
    applyState: evidence.applyState,
    lifecycleHooks: evidence.lifecycleHooks,
  }, passed ? "completed" : "failed", "execute");
  if (passed) {
    runStore.appendEvent(runId, "verification.passed", {
      message: `${staticDetail} OpenSpec validation passed; verification.json recorded with bundle ${verification.bundleId.slice(0, 12)}.`,
      checks: checks.filter((check) => check.status === "passed").map((check) => check.id),
    }, "completed", "execute");
    runStore.appendEvent(runId, "stage.completed", { message: "Execute finished. Static and OpenSpec verification passed and Archive is available." }, "completed", "execute");
  } else {
    runStore.appendEvent(runId, "verification.failed", {
      message: `${staticDetail} OpenSpec apply state is ${applyAfter.state}; verification evidence is ${evidence.status}.`,
      checks: checks.filter((check) => check.status === "failed").map((check) => check.id),
    }, "failed", "execute");
    runStore.appendEvent(runId, "stage.failed", { message: "Execute did not pass its static, OpenSpec, or task-completion checks. Archive stays locked." }, "failed", "execute");
  }
  return runStore.getRun(runId)!;
}

export function runDriftCheck(runId: string): RunRecord {
  const run = requireRun(runId);
  if (!run.files || !run.report) throw httpError("This run has no bundle to check.", 409, "RUN_BUNDLE_MISSING");
  const drift: DocumentationDriftReport = checkDocumentationDrift(run.files, run.report.architecture.routes);
  let openspecValid: boolean | null = run.openspec?.validation?.valid ?? null;
  if (run.openspec && !run.openspec.archive) {
    const validation = validateOpenSpecChange(runId, run.openspec.changeId);
    openspecValid = validation.valid;
    const workspace = getOpenSpecWorkspace(runId);
    writeDriftEvidence(workspace, run.openspec.changeId, { checkedAt: drift.checkedAt, driftCount: drift.driftCount, summary: drift.summary, findings: drift.findings, openspecValid });
    runStore.updateRun(runId, (record) => {
      if (record.openspec) record.openspec = { ...record.openspec, validation, artifacts: readArtifactStatus(workspace, record.openspec.changeId) };
    });
  }
  runStore.updateRun(runId, (record) => {
    record.drift = drift;
    if (record.report) record.report = { ...record.report, documentationDrift: drift };
  });
  runStore.appendEvent(runId, "drift.checked", {
    driftCount: drift.driftCount,
    summary: drift.summary,
    findings: drift.findings,
    openspecValid,
  }, drift.driftCount === 0 && openspecValid !== false ? "completed" : "failed", "drift");
  return runStore.getRun(runId)!;
}

export function archiveRun(runId: string): RunRecord {
  const run = requireRun(runId);
  if (run.archive) return run;
  if (!run.execution) throw httpError("Execute the approved proposal before archiving.", 409, "ARCHIVE_BLOCKED");
  if (!run.execution.verification.canArchive) {
    throw httpError("Static verification did not pass, so this change stays open and cannot be archived.", 409, "ARCHIVE_BLOCKED");
  }
  if (!run.openspec) throw httpError("This run has no OpenSpec change to archive.", 409, "ARCHIVE_BLOCKED");
  const workspace = getOpenSpecWorkspace(runId);
  const evidence = readVerificationEvidence(workspace, run.openspec.changeId);
  if (!evidence || evidence.status !== "passed" || evidence.bundleId !== run.execution.verification.bundleId || !evidence.openspecValid) {
    throw httpError("Verification evidence is missing, failed, or does not match the current bundle. Re-run Execute before archiving.", 409, "ARCHIVE_BLOCKED");
  }
  if (run.openspec.applyState !== "all_done") {
    throw httpError("OpenSpec tasks are not complete, so this change cannot be archived.", 409, "ARCHIVE_BLOCKED");
  }
  if (!run.files || !run.report) throw httpError("This run has no bundle to archive.", 409, "ARCHIVE_BLOCKED");
  const finalDrift: DocumentationDriftReport = checkDocumentationDrift(run.files, run.report.architecture.routes);
  writeDriftEvidence(workspace, run.openspec.changeId, { checkedAt: finalDrift.checkedAt, driftCount: finalDrift.driftCount, summary: finalDrift.summary, findings: finalDrift.findings, openspecValid: true, stage: "archive.before" });
  runStore.updateRun(runId, (record) => {
    record.drift = finalDrift;
    if (record.report) record.report = { ...record.report, documentationDrift: finalDrift };
  });
  if (finalDrift.driftCount > 0) {
    const examples = finalDrift.findings.slice(0, 3).map((finding) => finding.title).join("; ");
    throw httpError(`Documentation drift remains (${finalDrift.driftCount} item${finalDrift.driftCount === 1 ? "" : "s"}): ${examples}. Fix the drift before archiving.`, 409, "ARCHIVE_BLOCKED");
  }
  let openspecArchive;
  try {
    openspecArchive = archiveOpenSpecChange(runId, run.openspec.changeId);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw httpError(`OpenSpec archive failed: ${detail}`, 409, "ARCHIVE_BLOCKED");
  }
  const archivedAt = new Date().toISOString();
  const archive = {
    archivedAt,
    summary: `${run.proposal?.title ?? "Change"} archived through Fission-AI OpenSpec as ${openspecArchive.archivedAs}. ${openspecArchive.specsUpdated ? "OpenSpec delta specs were merged into the main specs." : "No spec delta was merged."} Static verification passed; Build, runtime, and browser checks were not run.`,
    bundleId: run.execution.verification.bundleId,
    verificationStatus: run.execution.verification.status,
    openspecArchivedAs: openspecArchive.archivedAs,
    specsUpdated: openspecArchive.specsUpdated,
  };
  runStore.updateRun(runId, (record) => {
    record.archive = archive;
    record.status = "archived";
    if (record.openspec) record.openspec = { ...record.openspec, archive: openspecArchive };
  });
  runStore.appendEvent(runId, "openspec.archived", {
    changeId: run.openspec.changeId,
    archivedAs: openspecArchive.archivedAs,
    relativePath: openspecArchive.relativePath,
    specsUpdated: openspecArchive.specsUpdated,
    totals: openspecArchive.totals,
    evidencePath: run.execution.verificationEvidencePath,
  }, "archived", "archive");
  runStore.appendEvent(runId, "stage.completed", { message: archive.summary }, "archived", "archive");
  runStore.appendEvent(runId, "run.archived", { archive }, "archived");
  runStore.appendEvent(runId, "run.completed", { message: "Run archived through OpenSpec." });
  return runStore.getRun(runId)!;
}

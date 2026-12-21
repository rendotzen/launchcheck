import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Clock3,
  FileDiff,
  FileSearch,
  Lightbulb,
  LoaderCircle,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  AppliedFix,
  BrainstormItem,
  BrainstormQuestion,
  DocumentationDriftReport,
  FixVerification,
  ProjectState,
  ProjectView,
  RoutingCatalog,
  RoutingConfig,
  RunRecord,
  RunResponse,
  RunSummary,
  RunnerEvent,
  ScanReport,
  WorkflowFocus,
} from "../types";

interface Props {
  project: ProjectState;
  runs: RunSummary[];
  workflowRunId: string | null;
  focusStage: WorkflowFocus | null;
  onWorkflowRunChange: (runId: string | null) => void;
  onApplied: (result: { files: Record<string, string>; report: ScanReport; applied: AppliedFix[]; diff: string; verification: FixVerification }) => void;
  onReportUpdate: (report: ScanReport) => void;
  onRunProjectDrift: () => void;
  onOpenView: (view: ProjectView) => void;
  onToast: (message: string) => void;
}

type StageState = "pending" | "active" | "awaiting_user" | "awaiting_approval" | "completed" | "failed" | "archived" | "skipped";
type BoardColumnId = "brainstorm" | "propose" | "execute" | "verify" | "drift" | "archive";
type CardTone = "neutral" | "info" | "warning" | "success" | "danger";

interface BoardCard {
  key: string;
  kind: "run" | "item" | "drift";
  column: BoardColumnId;
  title: string;
  summary: string;
  tags: string[];
  meta: string[];
  date?: string;
  tone: CardTone;
  runId?: string;
  item?: BrainstormItem;
  driftFinding?: DocumentationDriftReport["findings"][number];
}

const STAGE_STATE_LABELS: Record<StageState, string> = {
  pending: "Pending",
  active: "Running",
  awaiting_user: "Interviewing",
  awaiting_approval: "Awaiting approval",
  completed: "Completed",
  failed: "Needs attention",
  archived: "Archived",
  skipped: "Skipped",
};

const RUN_STATUS_LABELS: Record<string, string> = {
  queued: "Queued",
  brainstorming: "Interviewing",
  brainstormed: "Brainstormed",
  proposed: "Proposal pending",
  approved: "Approved",
  executing: "Executing",
  executed: "Verified",
  archived: "Archived",
  needs_attention: "Needs attention",
  failed: "Failed",
  stopped: "Stopped",
  cancelled: "Cancelled",
};

const EVENT_LABELS: Record<string, string> = {
  "run.queued": "Run queued",
  "routing.resolved": "Stage routes resolved",
  "run.started": "Workflow runner started",
  "openspec.change.created": "OpenSpec change created",
  "openspec.validated": "OpenSpec validated",
  "verification.evidence.recorded": "Verification evidence recorded",
  "openspec.archived": "OpenSpec archived",
  "brainstorm.question": "Brainstorm question",
  "brainstorm.answered": "Answer recorded",
  "brainstorm.completed": "Brainstorm complete",
  "proposal.created": "Proposal created",
  "proposal.approved": "Proposal approved",
  "proposal.rejected": "Proposal rejected",
  "stage.started": "Stage started",
  "iteration.started": "Iteration started",
  "iteration.completed": "Iteration completed",
  "stage.completed": "Stage completed",
  "stage.failed": "Stage failed",
  "stage.retried": "Stage retried",
  "drift.checked": "Drift checked",
  "verification.passed": "Verification passed (static)",
  "verification.failed": "Verification failed (static)",
  "run.archived": "Run archived",
  "run.completed": "Run completed",
  "run.stopped": "Run stopped",
  "run.cancelled": "Run cancelled",
};

const COLUMNS: Array<{
  id: BoardColumnId;
  focusId: string;
  label: string;
  kicker: string;
  icon: typeof Lightbulb;
  empty: string;
}> = [
  { id: "brainstorm", focusId: "workflow-focus-brainstorm", label: "Brainstorm", kicker: "Interviews & ideas", icon: Lightbulb, empty: "No brainstorm runs yet." },
  { id: "propose", focusId: "workflow-focus-propose", label: "Propose", kicker: "Change proposals", icon: FileDiff, empty: "No proposals yet." },
  { id: "execute", focusId: "workflow-focus-execute", label: "Execute", kicker: "Apply approved change", icon: Play, empty: "Nothing waiting to execute." },
  { id: "verify", focusId: "workflow-focus-verify", label: "Verify", kicker: "Checks & merge ready", icon: ShieldCheck, empty: "Nothing waiting to verify." },
  { id: "drift", focusId: "workflow-focus-drift", label: "Drift", kicker: "Docs vs code", icon: FileSearch, empty: "No drift items found." },
  { id: "archive", focusId: "workflow-focus-archive", label: "Archived", kicker: "Closed runs", icon: Archive, empty: "No archived changes." },
];

function mergeEvents(previous: RunnerEvent[], incoming: RunnerEvent[]): RunnerEvent[] {
  const bySeq = new Map<number, RunnerEvent>();
  for (const event of [...previous, ...incoming]) bySeq.set(event.seq, event);
  return [...bySeq.values()].sort((left, right) => left.seq - right.seq);
}

function eventDetail(event: RunnerEvent): string {
  const data = event.data as Record<string, unknown>;
  if (event.type === "routing.resolved") {
    const routes = (data.routes as Array<{ stage?: string; requestedModel?: string | null; source?: string }> | undefined) ?? [];
    return routes.map((route) => `${route.stage}: ${route.requestedModel ?? "no model call"} (${(route.source ?? "").replace(/_/g, " ")})`).join(" · ");
  }
  if (event.type === "brainstorm.question") {
    const question = data.question as BrainstormQuestion | undefined;
    return question?.prompt ?? "Question for the user.";
  }
  if (event.type === "brainstorm.answered") {
    if (data.removed) return typeof data.message === "string" ? data.message : "Follow-up question removed.";
    return `${String(data.prompt ?? "Question")} → ${String(data.answer ?? "") || "(skipped)"}`;
  }
  if (event.type === "openspec.change.created") return `${String(data.changeId ?? "change")} · explore → Brainstorm · apply → Execute`;
  if (event.type === "openspec.validated") return data.valid ? String(data.summary ?? "OpenSpec validation passed.") : `Validation failed · ${Array.isArray(data.issues) ? data.issues.length : 0} issue(s)`;
  if (event.type === "verification.evidence.recorded") return `${String(data.path ?? "verification.json")} · ${String(data.status ?? "unknown")} · bundle ${String(data.bundleId ?? "").slice(0, 12)}`;
  if (event.type === "openspec.archived") return `${String(data.archivedAs ?? "archived")} · ${data.specsUpdated ? "specs merged" : "specs not merged"} · ${String(data.relativePath ?? "")}`;
  if (event.type === "iteration.started") return `Iteration ${String(data.iteration ?? "?")} of ${String(data.maxIterations ?? "?")}`;
  if (event.type === "iteration.completed") return `Iteration ${String(data.iteration ?? "?")} ${String(data.status ?? "finished")} · ${String(data.applied ?? 0)} fixes · ${String(data.remainingAutofix ?? 0)} automatic findings remain · ${String(data.driftCount ?? 0)} drift`;
  if (event.type === "proposal.created") return `${String(data.title ?? "Proposal")} · ${String(data.taskCount ?? 0)} tasks · fingerprint ${String(data.fingerprint ?? "").slice(0, 10)}`;
  if (event.type === "drift.checked") return `${String(data.driftCount ?? 0)} drift item${Number(data.driftCount) === 1 ? "" : "s"} · ${String(data.summary ?? "")}`;
  if (event.type === "agent.output") return String(data.line ?? "");
  if (event.type === "agent.status") {
    const duration = typeof data.durationMs === "number" ? ` · ${(data.durationMs / 1000).toFixed(1)}s` : "";
    return `${String(data.agent ?? "opencode")} (${String(data.stage ?? "apply")}): ${String(data.summary ?? data.status ?? "")}${duration}`;
  }
  if (typeof data.message === "string") return data.message;
  if (typeof data.summary === "string") return data.summary;
  return event.stage ? `Stage: ${event.stage}` : "Recorded by the workflow runner.";
}

function stageStates(run: RunRecord | null, report: ScanReport): Record<"brainstorm" | "propose" | "execute" | "verify" | "archive" | "drift", StageState> {
  const states: Record<"brainstorm" | "propose" | "execute" | "verify" | "archive" | "drift", StageState> = { brainstorm: "pending", propose: "pending", execute: "pending", verify: "pending", archive: "pending", drift: "pending" };
  const projectDrift = report.documentationDrift;
  if (!run) {
    if (projectDrift.status === "checked") states.drift = projectDrift.driftCount === 0 ? "completed" : "failed";
    return states;
  }
  if (run.brainstorm) states.brainstorm = run.brainstorm.status === "completed" ? "completed" : "awaiting_user";
  if (run.proposal) {
    states.propose = run.proposal.approval.status === "approved" ? "completed" : run.proposal.approval.status === "rejected" ? "failed" : "awaiting_approval";
  }
  if (run.execution) {
    states.execute = "completed";
    states.verify = run.execution.verification.status === "passed" ? "completed" : "failed";
  } else if (run.status === "executing") {
    states.execute = "active";
    states.verify = "active";
  }
  if (run.archive) states.archive = "archived";
  if (run.drift) states.drift = run.drift.driftCount === 0 ? "completed" : "failed";
  else if (projectDrift.status === "checked") states.drift = projectDrift.driftCount === 0 ? "completed" : "failed";
  return states;
}

function brainstormBucket(stage: string): "brainstorm" | "propose" | null {
  // Legacy scans may still carry the old "explore" stage label; it maps to Brainstorm.
  if (stage === "explore" || stage === "brainstorm") return "brainstorm";
  if (stage === "proposal" || stage === "propose") return "propose";
  return null;
}

function checkLabel(status: FixVerification["checks"][number]["status"]): string {
  if (status === "passed") return "Passed";
  if (status === "failed") return "Failed";
  return "Not run";
}

function runStatusLabel(status: string): string {
  return RUN_STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

function runColumn(run: RunSummary): BoardColumnId {
  if (run.archived || run.status === "archived") return "archive";
  if (run.executionSummary) return run.executionSummary.verificationStatus === "passed" ? "verify" : "execute";
  if (run.status === "approved" || run.status === "executing") return "execute";
  if (run.proposalTitle || run.status === "proposed") return "propose";
  if (run.status === "failed" || run.status === "needs_attention" || run.status === "stopped" || run.status === "cancelled") return "execute";
  return "brainstorm";
}

function runTone(run: RunSummary): CardTone {
  if (run.archived) return "success";
  if (run.status === "failed" || run.status === "needs_attention") return "danger";
  if (run.status === "executed" || run.status === "approved" || run.status === "proposed" || run.status === "brainstormed") return "warning";
  if (run.status === "brainstorming" || run.status === "executing") return "info";
  return "neutral";
}

function summaryFromRun(run: RunRecord): RunSummary {
  return {
    id: run.id,
    projectId: run.projectId,
    projectName: run.projectName,
    taskSummary: run.taskSummary,
    findings: run.findings,
    status: run.status,
    routes: run.routes,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    eventCount: run.eventCount,
    score: run.execution?.report.score ?? run.report?.score ?? null,
    archived: Boolean(run.archive),
    driftCount: run.drift?.driftCount ?? run.report?.documentationDrift.driftCount ?? null,
    proposalTitle: run.proposal?.title ?? null,
    openspecChangeId: run.openspec?.changeId ?? null,
    openspecValidated: run.openspec?.validation?.valid === true,
    openspecArchivedAs: run.openspec?.archive?.archivedAs ?? null,
    executionSummary: run.execution
      ? {
        verificationStatus: run.execution.verification.status,
        applied: run.execution.applied.length,
        docChanges: run.execution.docChanges.length,
        iterations: run.execution.iterations.length,
        stopReason: run.execution.stopReason,
      }
      : null,
  };
}

function newerRun(previous: RunRecord | null, next: RunRecord): RunRecord {
  if (!previous || previous.id !== next.id) return next;
  if (next.eventCount < previous.eventCount) return previous;
  if (next.updatedAt < previous.updatedAt) return previous;
  return next;
}

function compactDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function fullDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString([], { month: "short", day: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function WorkflowView({ project, runs, workflowRunId, focusStage, onWorkflowRunChange, onApplied, onReportUpdate, onRunProjectDrift, onOpenView, onToast }: Props) {
  const [catalog, setCatalog] = useState<RoutingCatalog | null>(null);
  const [config, setConfig] = useState<RoutingConfig | null>(null);
  const [run, setRun] = useState<RunRecord | null>(null);
  const [events, setEvents] = useState<RunnerEvent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamState, setStreamState] = useState<"idle" | "connecting" | "live" | "reconnecting">("idle");
  const [draft, setDraft] = useState("");
  const [showDiff, setShowDiff] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousWorkflowRunId = useRef<string | null>(workflowRunId);

  useEffect(() => {
    let cancelled = false;
    api.routing().then((result) => {
      if (cancelled) return;
      setCatalog(result);
      try {
        const stored = window.localStorage.getItem(`launchcheck:routing:${project.id}`);
        if (stored) {
          const parsed = JSON.parse(stored) as RoutingConfig;
          setConfig({ ...structuredClone(result.defaultConfig), ...parsed, decisionApi: parsed.decisionApi ?? result.defaultConfig.decisionApi });
        } else {
          setConfig(structuredClone(result.defaultConfig));
        }
      } catch {
        setConfig(structuredClone(result.defaultConfig));
      }
    }).catch((requestError) => { if (!cancelled) setError((requestError as Error).message); });
    return () => { cancelled = true; };
  }, [project.id]);

  useEffect(() => {
    if (workflowRunId && workflowRunId !== previousWorkflowRunId.current) {
      setSelectedKey(`run:${workflowRunId}`);
    }
    previousWorkflowRunId.current = workflowRunId;
  }, [workflowRunId]);

  useEffect(() => {
    let cancelled = false;
    setDraft("");
    setError(null);
    setShowDiff(false);
    if (!workflowRunId) {
      setRun(null);
      setEvents([]);
      return;
    }
    api.run(workflowRunId).then((result) => {
      if (cancelled) return;
      setRun((previous) => newerRun(previous, result.run));
      setEvents(result.events);
    }).catch(() => {
      if (cancelled) return;
      setRun(null);
      setEvents([]);
    });
    return () => { cancelled = true; };
  }, [workflowRunId]);

  useEffect(() => {
    if (!run?.id) {
      setStreamState("idle");
      return;
    }
    let cancelled = false;
    let detailSequence = 0;
    let detailTimer: number | undefined;
    const runId = run.id;
    setStreamState("connecting");
    const refreshRunDetail = () => {
      const requestSequence = ++detailSequence;
      api.run(runId).then((result) => {
        if (cancelled || requestSequence !== detailSequence) return;
        setRun((previous) => newerRun(previous, result.run));
        setEvents((previous) => mergeEvents(previous, result.events));
      }).catch(() => { /* The event stream keeps retrying; the next event will resync the full run. */ });
    };
    const scheduleDetailRefresh = () => {
      if (detailTimer !== undefined) window.clearTimeout(detailTimer);
      detailTimer = window.setTimeout(refreshRunDetail, 40);
    };
    const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
    source.onopen = () => setStreamState("live");
    source.onerror = () => setStreamState("reconnecting");
    const handler = (message: Event) => {
      try {
        const event = JSON.parse((message as MessageEvent<string>).data) as RunnerEvent;
        setEvents((previous) => mergeEvents(previous, [event]));
        // Events are the wake-up signal; always hydrate the authoritative run record so stage statuses
        // also stay fresh when the change originated in another tab or browser.
        scheduleDetailRefresh();
      } catch { /* Ignore malformed stream data; reconnect will replay valid events. */ }
    };
    source.addEventListener("runner", handler);
    return () => {
      cancelled = true;
      if (detailTimer !== undefined) window.clearTimeout(detailTimer);
      source.removeEventListener("runner", handler);
      source.close();
    };
  }, [run?.id]);

  useEffect(() => {
    if (!focusStage) return;
    const timer = window.setTimeout(() => {
      // "merge" is the legacy focus id for the Verify column, where merge-ready runs wait.
      const targetColumn = focusStage === "merge" ? "verify" : focusStage;
      const target = document.getElementById(`workflow-focus-${targetColumn}`);
      target?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [focusStage, project.id]);

  useEffect(() => {
    if (!selectedKey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedKey(null);
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [selectedKey]);

  const projectRuns = useMemo(() => {
    const byId = new Map<string, RunSummary>();
    for (const summary of runs) {
      const belongsToProject = summary.projectId ? summary.projectId === project.id : summary.projectName === project.name;
      if (belongsToProject) byId.set(summary.id, summary);
    }
    if (run) byId.set(run.id, summaryFromRun(run));
    return [...byId.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }, [runs, project.id, project.name, run]);

  const cards = useMemo(() => {
    const next: BoardCard[] = [];
    for (const item of project.report.brainstormItems) {
      const column = brainstormBucket(String(item.stage));
      if (!column) continue;
      next.push({
        key: `item:${item.id}`,
        kind: "item",
        column,
        title: item.title,
        summary: item.summary,
        tags: [column === "brainstorm" ? "Brainstorm idea" : "Proposal idea", "Workflow"],
        meta: item.file ? [item.file] : ["Derived from latest scan"],
        tone: column === "brainstorm" ? "info" : "warning",
        item,
      });
    }

    if (project.report.documentationDrift.status === "checked") {
      for (const finding of project.report.documentationDrift.findings) {
        next.push({
          key: `drift:${finding.id}`,
          kind: "drift",
          column: "drift",
          title: finding.title,
          summary: finding.detail,
          tags: ["Drift", finding.kind.replace(/_/g, " ")],
          meta: [finding.evidence],
          tone: "warning",
          driftFinding: finding,
        });
      }
    }

    for (const summary of projectRuns) {
      const column = runColumn(summary);
      const title = summary.proposalTitle ?? `Brainstorm run ${summary.id.slice(4, 10)}`;
      const tags = ["Run", runStatusLabel(summary.status)];
      if (summary.executionSummary) {
        tags.push(summary.executionSummary.verificationStatus === "passed" ? "Static passed" : "Static blocked");
        if (summary.executionSummary.iterations > 1) tags.push(`${summary.executionSummary.iterations} iterations`);
      }
      if ((summary.driftCount ?? 0) > 0) tags.push(`${summary.driftCount} drift`);
      const meta = [`ID ${summary.id.slice(4, 10)}`, `${summary.findings.length} finding${summary.findings.length === 1 ? "" : "s"}`];
      if (summary.score !== null) meta.push(`${summary.score}/100`);
      next.push({
        key: `run:${summary.id}`,
        kind: "run",
        column,
        title,
        summary: summary.taskSummary,
        tags,
        meta,
        date: summary.updatedAt,
        tone: runTone(summary),
        runId: summary.id,
      });
    }

    return next;
  }, [project.report, projectRuns]);

  const selectedCard = selectedKey ? cards.find((card) => card.key === selectedKey) ?? null : null;
  const orderedEvents = useMemo(() => [...events].sort((left, right) => left.seq - right.seq), [events]);
  const brainstorm = run?.brainstorm ?? null;
  const proposal = run?.proposal ?? null;
  const execution = run?.execution ?? null;
  const drift = run?.drift ?? (project.report.documentationDrift.status === "checked" ? project.report.documentationDrift : null);
  const archiveRecord = run?.archive ?? null;
  const states = useMemo(() => stageStates(run, project.report), [run, project.report]);
  const nextQuestion = useMemo(() => {
    const current = run?.brainstorm;
    if (!current || current.status === "completed") return null;
    return current.questions.find((question) => !current.answers.some((answer) => answer.questionId === question.id)) ?? null;
  }, [run]);
  const answeredCount = brainstorm?.answers.length ?? 0;
  const focusColumn = focusStage === "merge" ? "verify" : focusStage ?? null;

  function applyResponse(result: RunResponse) {
    setRun((previous) => newerRun(previous, result.run));
    setEvents((previous) => mergeEvents(previous, result.events));
  }

  async function perform(name: string, action: () => Promise<void>) {
    setBusy(name);
    setError(null);
    try { await action(); }
    catch (requestError) { setError((requestError as Error).message); }
    finally { setBusy(null); }
  }

  function startBrainstorm(focus?: Pick<BoardCard, "title" | "summary">) {
    if (!config) return;
    void perform("start", async () => {
      const taskSummary = focus
        ? `${focus.title}. ${focus.summary}`.slice(0, 900)
        : `${project.report.counts.blockers} blockers, ${project.report.counts.warnings} warnings; ${project.report.stack.frontend} / ${project.report.stack.backend} targeting ${project.report.stack.target}. Documentation drift: ${project.report.documentationDrift.status}.`;
      const result = await api.startWorkflow({
        projectId: project.id,
        projectName: project.name.slice(0, 120),
        taskSummary,
        findings: project.report.findings.slice(0, 60).map((finding) => ({ id: finding.id, ruleId: finding.ruleId, title: finding.title, severity: finding.severity, file: finding.file })),
        routingConfig: config,
        files: project.files,
        runDocumentationDrift: project.report.documentationDrift.status === "checked",
      });
      applyResponse(result);
      onWorkflowRunChange(result.run.id);
      setSelectedKey(`run:${result.run.id}`);
      onToast("Brainstorm started. Answer the interview questions to shape the proposal.");
    });
  }

  function answer(question: BrainstormQuestion, value: string) {
    if (!run) return;
    void perform(`answer:${question.id}`, async () => {
      const result = await api.answerBrainstorm(run.id, question.id, value);
      applyResponse(result);
      setDraft("");
    });
  }

  function createProposal() {
    if (!run) return;
    void perform("propose", async () => {
      const result = await api.propose(run.id);
      applyResponse(result);
      onToast("Proposal created. Review and approve it to unlock Execute.");
    });
  }

  function decide(approve: boolean) {
    if (!run?.proposal) return;
    void perform("decide", async () => {
      const result = await api.decideProposal(run.id, approve, run.proposal!.fingerprint);
      applyResponse(result);
      onToast(approve ? "Proposal approved. Execute is unlocked." : "Proposal rejected. Create a new proposal when ready.");
    });
  }

  function execute() {
    if (!run) return;
    void perform("execute", async () => {
      const result = await api.executeWorkflow(run.id);
      applyResponse(result);
      const currentExecution = result.run.execution;
      if (!currentExecution) return;
      const docFixes: AppliedFix[] = currentExecution.docChanges.map((doc) => ({
        findingId: `doc:${doc.file}:${doc.title}`,
        ruleId: "DOC_UPDATE",
        title: doc.title,
        file: doc.file,
        summary: doc.endpoints.join(", "),
      }));
      onApplied({
        files: currentExecution.files,
        report: currentExecution.report,
        applied: [...currentExecution.applied, ...docFixes],
        diff: currentExecution.diff,
        verification: currentExecution.verification,
      });
      onToast(currentExecution.verification.status === "passed"
        ? `Execute passed static verification (${currentExecution.applied.length} fix${currentExecution.applied.length === 1 ? "" : "es"}, ${currentExecution.docChanges.length} doc update${currentExecution.docChanges.length === 1 ? "" : "s"}). Archive is unlocked.`
        : "Execute finished but static verification failed. Archive stays locked.");
    });
  }

  function executeWithAgent() {
    if (!run) return;
    void perform("agent-execute", async () => {
      const result = await api.agentExecute(run.id);
      applyResponse(result);
      const currentExecution = result.run.execution;
      if (currentExecution) {
        onApplied({
          files: currentExecution.files,
          report: currentExecution.report,
          applied: currentExecution.applied,
          diff: currentExecution.diff,
          verification: currentExecution.verification,
        });
      }
      onToast(currentExecution?.verification.status === "passed"
        ? "OpenCode finished and static/OpenSpec checks passed."
        : "OpenCode run finished with remaining issues. Inspect the run output.");
    });
  }

  function runDrift() {
    if (!run) {
      onRunProjectDrift();
      return;
    }
    void perform("drift", async () => {
      const result = await api.runDriftCheck(run.id);
      applyResponse(result);
      if (result.run.report) onReportUpdate(result.run.report);
      onToast(result.run.drift && result.run.drift.driftCount > 0 ? `${result.run.drift.driftCount} drift item${result.run.drift.driftCount === 1 ? "" : "s"} found.` : "No documentation drift found.");
    });
  }

  function archive() {
    if (!run) return;
    void perform("archive", async () => {
      const result = await api.archiveWorkflow(run.id);
      applyResponse(result);
      onToast("Change archived with static verification evidence.");
    });
  }

  function openCard(card: BoardCard) {
    setSelectedKey(card.key);
    if (card.kind === "run" && card.runId) onWorkflowRunChange(card.runId);
  }

  function renderOpenSpecSection() {
    if (!run?.openspec) return null;
    const openspec = run.openspec;
    const lifecycleActions = [...(openspec.lifecycle?.before ?? []), ...(openspec.lifecycle?.completed ?? [])];
    const validated = openspec.validation?.valid === true;
    return (
      <section className="workflow-card card openspec-run-card" aria-labelledby="drawer-openspec-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><ShieldCheck size={17} /></span>
            <div><div className="micro-label">OPENSPEC ENGINE</div><h3 id="drawer-openspec-title">Fission-AI OpenSpec {openspec.version}</h3></div>
          </div>
          <span className={`workflow-status is-${validated ? "completed" : "failed"}`}>{validated ? "Validated" : "Not validated"}</span>
        </div>
        <div className="openspec-facts">
          <span><b>Change</b> <code>{openspec.changeId}</code></span>
          <span><b>Stage mapping</b> <code>explore → Brainstorm</code> · <code>apply → Execute</code></span>
          <span><b>Artifacts</b> {openspec.artifacts.map((artifact) => <code key={artifact.id} className={`openspec-artifact is-${artifact.status}`}>{artifact.id}: {artifact.status}</code>)}</span>
          {openspec.validation && <span><b>Validation</b> {openspec.validation.summary}</span>}
          {lifecycleActions.length > 0 && <span><b>Lifecycle hooks</b> {lifecycleActions.map((action) => <code key={action.id}>{action.id} · {action.mode}</code>)}</span>}
          {openspec.applyState && <span><b>Apply state</b> <code>{openspec.applyState}</code></span>}
          {openspec.evidencePath && <span><b>Evidence</b> <code>{openspec.evidencePath}</code> · {openspec.evidence?.status ?? "missing"}{openspec.evidence?.iterations ? ` · ${openspec.evidence.iterations} iteration${openspec.evidence.iterations === 1 ? "" : "s"}` : ""}</span>}
          {openspec.archive && <span><b>Archived</b> <code>{openspec.archive.relativePath}</code> · specs {openspec.archive.specsUpdated ? "merged" : "not merged"}</span>}
        </div>
        {openspec.validation && openspec.validation.issues.length > 0 && (
          <ul className="proposal-list openspec-issues">
            {openspec.validation.issues.map((issue, index) => <li key={`${issue.path}:${index}`}>{issue.message}</li>)}
          </ul>
        )}
      </section>
    );
  }

  function renderBrainstormSection() {
    if (!run || !brainstorm) {
      return <p className="workflow-muted">This run has no brainstorm state recorded.</p>;
    }
    return (
      <section className="workflow-card card" aria-labelledby="drawer-brainstorm-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><MessageSquareText size={17} /></span>
            <div><div className="micro-label">01 · BRAINSTORM</div><h3 id="drawer-brainstorm-title">Interview with the user</h3></div>
          </div>
          <span className={`workflow-status is-${states.brainstorm}`}>{STAGE_STATE_LABELS[states.brainstorm]}</span>
        </div>

        {brainstorm.status === "in_progress" && (
          <>
            <p className="workflow-card-intro">Answer each question so the proposal reflects your intent. {answeredCount} of {brainstorm.questions.length} answered.</p>
            {brainstorm.answers.length > 0 && (
              <ol className="interview-transcript" aria-label="Brainstorm interview answers">
                {brainstorm.answers.map((item) => (
                  <li key={item.questionId}>
                    <span>{item.prompt}</span>
                    <strong>{item.answer || "(skipped)"}</strong>
                  </li>
                ))}
              </ol>
            )}
            {nextQuestion ? (
              <div className="interview-question" role="group" aria-label={`Brainstorm question: ${nextQuestion.prompt}`}>
                <div className="interview-question-head">
                  <span className="micro-label">QUESTION {answeredCount + 1} OF {brainstorm.questions.length}</span>
                  {!nextQuestion.required && <span className="interview-optional">Optional</span>}
                </div>
                <h3>{nextQuestion.prompt}</h3>
                {nextQuestion.hint && <p>{nextQuestion.hint}</p>}
                {nextQuestion.kind === "choice" ? (
                  <div className="interview-options">
                    {(nextQuestion.options ?? []).map((option) => (
                      <button key={option} type="button" className="interview-option" onClick={() => answer(nextQuestion, option)} disabled={busy !== null}>
                        {busy === `answer:${nextQuestion.id}` ? <LoaderCircle className="spin" size={14} /> : <span className="interview-option-dot" />}
                        {option}
                      </button>
                    ))}
                  </div>
                ) : (
                  <form className="interview-text-form" onSubmit={(event) => { event.preventDefault(); answer(nextQuestion, draft); }}>
                    <label className="visually-hidden" htmlFor={`answer-${nextQuestion.id}`}>Answer to {nextQuestion.prompt}</label>
                    <input id={`answer-${nextQuestion.id}`} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={nextQuestion.required ? "Type your answer…" : "Optional context…"} maxLength={600} disabled={busy !== null} />
                    <button type="submit" className="btn btn-primary btn-small" disabled={busy !== null || (nextQuestion.required && !draft.trim())}>
                      {busy === `answer:${nextQuestion.id}` ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />} Send answer
                    </button>
                    {!nextQuestion.required && (
                      <button type="button" className="btn btn-secondary btn-small" onClick={() => answer(nextQuestion, "")} disabled={busy !== null}>Skip</button>
                    )}
                  </form>
                )}
              </div>
            ) : (
              <p className="workflow-muted">The interview is finishing…</p>
            )}
          </>
        )}

        {brainstorm.status === "completed" && brainstorm.notes && (
          <>
            <p className="workflow-card-intro"><CheckCircle2 size={15} /> Brainstorm complete. The notes below are the only input Propose uses.</p>
            <div className="brainstorm-notes">
              <strong>Interview summary</strong>
              <p>{brainstorm.notes.summary}</p>
              {brainstorm.notes.notes && <p><em>Extra context:</em> {brainstorm.notes.notes}</p>}
              {brainstorm.notes.assumptions.length > 0 && (
                <ul>{brainstorm.notes.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
              )}
            </div>
            <details className="workflow-details">
              <summary>Review {brainstorm.answers.length} interview answer{brainstorm.answers.length === 1 ? "" : "s"}</summary>
              <ol className="interview-transcript">
                {brainstorm.answers.map((item) => (
                  <li key={item.questionId}><span>{item.prompt}</span><strong>{item.answer || "(skipped)"}</strong></li>
                ))}
              </ol>
            </details>
          </>
        )}
      </section>
    );
  }

  function renderProposalSection() {
    if (!run) return null;
    return (
      <section className="workflow-card card" aria-labelledby="drawer-propose-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><FileDiff size={17} /></span>
            <div><div className="micro-label">02 · PROPOSE</div><h3 id="drawer-propose-title">Approval-bound change proposal</h3></div>
          </div>
          <span className={`workflow-status is-${states.propose}`}>{STAGE_STATE_LABELS[states.propose]}</span>
        </div>

        {!proposal || proposal.approval.status === "rejected" ? (
          <>
            <p className="workflow-card-intro">{proposal?.approval.status === "rejected" ? "The previous proposal was rejected. Revise the brainstorm with a new run, or create a fresh proposal from the same notes." : "Propose turns the brainstorm notes and current scan into a scoped plan with acceptance criteria and tasks. Nothing is executed yet."}</p>
            <button type="button" className="btn btn-primary btn-small" onClick={createProposal} disabled={brainstorm?.status !== "completed" || busy !== null}>
              {busy === "propose" ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
              {busy === "propose" ? "Building proposal…" : proposal?.approval.status === "rejected" ? "Create a new proposal" : "Create proposal"}
            </button>
          </>
        ) : (
          <>
            <div className="proposal-head">
              <div><h3>{proposal.title}</h3><p>{proposal.summary}</p></div>
              <span className={`proposal-state is-${proposal.approval.status}`}>{proposal.approval.status === "approved" ? "Approved" : "Pending approval"}</span>
            </div>
            <div className="proposal-meta">
              <span>{proposal.scope.findingIds.length} finding{proposal.scope.findingIds.length === 1 ? "" : "s"} in scope</span>
              <span>{proposal.scope.includeDrift ? "Drift included" : "Drift excluded"}</span>
              <span>{proposal.scope.autoApply ? "Execute applies safe fixes" : "Execute is propose-only"}</span>
              <span>fingerprint <code>{proposal.fingerprint.slice(0, 10)}</code></span>
            </div>
            <div className="proposal-columns">
              <div>
                <h3>Acceptance criteria</h3>
                <ul className="proposal-list">{proposal.acceptance.map((item) => <li key={item}>{item}</li>)}</ul>
                <h3>Non-goals</h3>
                <ul className="proposal-list">{proposal.nonGoals.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
              <div>
                <h3>Tasks ({proposal.tasks.length})</h3>
                <ul className="proposal-task-list">
                  {proposal.tasks.map((task) => (
                    <li key={task.id}>
                      <span className={`proposal-task-kind is-${task.kind}`}>{task.kind}</span>
                      <div><strong>{task.title}</strong><small>{task.detail}</small></div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            {proposal.files.length > 0 && (
              <div className="proposal-files"><span className="micro-label">FILES IN SCOPE</span>{proposal.files.map((file) => <code key={file}>{file}</code>)}</div>
            )}
            {proposal.approval.status === "pending" && (
              <div className="workflow-button-row">
                <button type="button" className="btn btn-primary btn-small" onClick={() => decide(true)} disabled={busy !== null}>
                  {busy === "decide" ? <LoaderCircle className="spin" size={15} /> : <CheckCircle2 size={15} />} Approve proposal
                </button>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => decide(false)} disabled={busy !== null}>Reject</button>
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  function renderExecutionSection() {
    if (!run) return null;
    return (
      <section className="workflow-card card" aria-labelledby="drawer-execute-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><Play size={17} /></span>
            <div><div className="micro-label">03 · EXECUTE</div><h3 id="drawer-execute-title">Apply the approved change</h3></div>
          </div>
          <span className={`workflow-status is-${states.execute}`}>{STAGE_STATE_LABELS[states.execute]}</span>
        </div>

        {!execution ? (
          <>
            <p className="workflow-card-intro">Execute runs inside the isolated OpenSpec workspace and re-scans the result. Use the local <strong>OpenCode</strong> coding agent to inspect files and apply edits in real time, or run the deterministic safe-fix pass. Your files on disk are never modified.</p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn btn-primary btn-small" onClick={executeWithAgent} disabled={proposal?.approval.status !== "approved" || busy !== null}>
                {busy === "agent-execute" ? <LoaderCircle className="spin" size={15} /> : <Terminal size={15} />}
                {busy === "agent-execute" ? "Running OpenCode…" : "Run with OpenCode agent"}
              </button>
              <button type="button" className="btn btn-secondary btn-small" onClick={execute} disabled={proposal?.approval.status !== "approved" || busy !== null}>
                {busy === "execute" ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}
                {busy === "execute" ? "Executing…" : "Execute approved proposal"}
              </button>
            </div>
            {(busy === "agent-execute" || run.agent) && (
              <div className="execution-section" style={{ marginTop: "0.85rem" }}>
                <div className="workflow-diff-head">
                  <h3>OpenCode agent log</h3>
                  <span>{busy === "agent-execute" ? "Running in isolated workspace…" : run.agent?.durationMs ? `${(run.agent.durationMs / 1000).toFixed(1)}s · ${run.agent.model ?? "default"}` : ""}</span>
                </div>
                <pre className="diff-code workflow-diff" tabIndex={0}>
                  {events
                    .filter((event) => event.type === "agent.output" || event.type === "agent.status")
                    .map((event) => eventDetail(event))
                    .filter(Boolean)
                    .slice(-24)
                    .join("\n") || run.agent?.output || "Waiting for OpenCode tool calls…"}
                </pre>
              </div>
            )}
            {proposal?.approval.status !== "approved" && <p className="workflow-muted">Approve the proposal to unlock Execute.</p>}
          </>
        ) : (
          <>
            {execution.applied.length > 0 && (
              <div className="execution-section">
                <h3>Applied fixes</h3>
                <ul className="proposal-task-list">
                  {execution.applied.map((fix) => (
                    <li key={fix.findingId}><span className="proposal-task-kind is-fix">fix</span><div><strong>{fix.title}</strong><small>{fix.file} · {fix.summary}</small></div></li>
                  ))}
                </ul>
              </div>
            )}
            {execution.docChanges.length > 0 && (
              <div className="execution-section">
                <h3>Documentation updates</h3>
                <ul className="proposal-task-list">
                  {execution.docChanges.map((doc) => (
                    <li key={`${doc.file}:${doc.title}`}><span className="proposal-task-kind is-docs">docs</span><div><strong>{doc.title}</strong><small>{doc.file} · {doc.endpoints.length ? doc.endpoints.join(", ") : "README created"}</small></div></li>
                  ))}
                </ul>
              </div>
            )}
            <div className="execution-section iteration-section">
              <div className="workflow-diff-head">
                <h3>OpenSpec iterations ({execution.iterations.length}/{execution.maxIterations})</h3>
                <span className="iteration-stop">Stop reason: {execution.stopReason.replace(/_/g, " ")}</span>
              </div>
              <ol className="iteration-list" aria-label="OpenSpec repair iterations">
                {execution.iterations.map((item) => (
                  <li key={item.iteration} className={`is-${item.status}`}>
                    <span className="iteration-number">{item.iteration}</span>
                    <div>
                      <strong>Iteration {item.iteration} · {item.status === "passed" ? "Passed" : "Needs attention"}</strong>
                      <small>{item.message} {item.applied.length ? `${item.applied.length} safe fix${item.applied.length === 1 ? "" : "es"}.` : "No source edit."} {item.driftCount === null ? "Drift not checked." : `${item.driftCount} drift item${item.driftCount === 1 ? "" : "s"}.`}</small>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            {execution.remainingFindings.length > 0 && (
              <div className="execution-section">
                <h3>Findings remaining after Execute</h3>
                <ul className="proposal-task-list">
                  {execution.remainingFindings.map((finding) => (
                    <li key={`${finding.ruleId}:${finding.file}`}><span className={`proposal-task-kind is-${finding.severity === "blocker" ? "manual" : "verify"}`}>{finding.severity}</span><div><strong>{finding.title}</strong><small>{finding.file} · {finding.ruleId}</small></div></li>
                  ))}
                </ul>
              </div>
            )}
            {execution.diff && (
              <div className="execution-section">
                <div className="workflow-diff-head">
                  <h3>Unified diff</h3>
                  <button type="button" className="text-button" onClick={() => setShowDiff((value) => !value)} aria-expanded={showDiff}>{showDiff ? "Hide diff" : "Show diff"}</button>
                </div>
                {showDiff && <pre className="diff-code workflow-diff" tabIndex={0}>{execution.diff}</pre>}
              </div>
            )}
            <div className="workflow-button-row">
              <button type="button" className="btn btn-secondary btn-small" onClick={() => onOpenView("scan")}>Open Find and Fix</button>
              {execution.verification.status !== "passed" && <button type="button" className="btn btn-secondary btn-small" onClick={() => startBrainstorm()} disabled={!config || busy !== null}>Start another brainstorm</button>}
            </div>
          </>
        )}
      </section>
    );
  }

  function renderVerifySection() {
    if (!run) return null;
    return (
      <section className="workflow-card card" aria-labelledby="drawer-verify-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><ShieldCheck size={17} /></span>
            <div><div className="micro-label">04 · VERIFY</div><h3 id="drawer-verify-title">Static verification receipt</h3></div>
          </div>
          <span className={`workflow-status is-${states.verify}`}>{STAGE_STATE_LABELS[states.verify]}</span>
        </div>
        {execution ? (
          <>
            <div className={`execution-banner is-${execution.verification.status}`}>
              {execution.verification.status === "passed" ? <CheckCircle2 size={18} /> : <TriangleAlert size={18} />}
              <div>
                <strong>{execution.verification.status === "passed" ? "Static verification passed" : "Static verification failed"}</strong>
                <span>{execution.applied.length} safe fix{execution.applied.length === 1 ? "" : "es"} applied across {execution.iterations.length} iteration{execution.iterations.length === 1 ? "" : "s"} · {execution.docChanges.length} documentation update{execution.docChanges.length === 1 ? "" : "s"} · static score {execution.report.score}/100 · {execution.remainingFindings.length} finding{execution.remainingFindings.length === 1 ? "" : "s"} remain. Build, tests, runtime, and browser checks were not run.</span>
              </div>
            </div>
            <div className="execution-section">
              <h3>Verification checks</h3>
              <ul className="verification-checks workflow-checks">
                {execution.verification.checks.map((check) => (
                  <li key={check.id}>
                    <div><strong>{check.title}</strong><p>{check.detail}</p></div>
                    <span className={`verification-status is-${check.status}`}>{checkLabel(check.status)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="workflow-muted">Receipt for bundle <code>{execution.verification.bundleId.slice(0, 16)}</code> · checked {fullDate(execution.verification.checkedAt)} · scope {execution.verification.scope.replace(/_/g, " ")}. Archive unlocks only when this static receipt passes.</p>
          </>
        ) : (
          <>
            <p className="workflow-card-intro">Verify re-scans the executed bundle and records which checks passed. It runs as the final step of Execute, and Archive unlocks only when the static receipt passes.</p>
            <p className="workflow-muted">{run.status === "executing" ? "Verification is running…" : "Execute an approved proposal to record a verification receipt."}</p>
          </>
        )}
      </section>
    );
  }

  function renderDriftSection() {
    if (!run) return null;
    return (
      <section className="workflow-card card" aria-labelledby="drawer-drift-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><FileSearch size={17} /></span>
            <div><div className="micro-label">OPTION · DRIFT</div><h3 id="drawer-drift-title">Documentation drift check</h3></div>
          </div>
          <span className={`workflow-status is-${states.drift}`}>{STAGE_STATE_LABELS[states.drift]}</span>
        </div>
        <p className="workflow-card-intro">Drift compares README/docs links, npm scripts, and endpoints with the implementation. It can run at any time, including after Execute.</p>
        <div className="workflow-button-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={runDrift} disabled={busy !== null}>
            {busy === "drift" ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
            {busy === "drift" ? "Checking drift…" : "Run drift check"}
          </button>
        </div>
        {drift ? (
          drift.findings.length === 0 ? (
            <div className="drift-clear"><CheckCircle2 size={17} /><span>No drift found between the checked documents and the implementation.</span></div>
          ) : (
            <ul className="overview-result-list drift-list workflow-drift-list">
              {drift.findings.map((finding) => (
                <li key={finding.id} className="is-failed">
                  <CircleAlert size={15} />
                  <div><strong>{finding.title}</strong><span>{finding.detail}</span><code>{finding.evidence}</code></div>
                  <em>{finding.kind.replace(/_/g, " ")}</em>
                </li>
              ))}
            </ul>
          )
        ) : <p className="workflow-muted">No drift check has been recorded yet.</p>}
      </section>
    );
  }

  function renderArchiveSection() {
    if (!run) return null;
    return (
      <section className="workflow-card card" aria-labelledby="drawer-archive-title">
        <div className="workflow-card-head">
          <div className="runner-title-row">
            <span className="runner-icon"><Archive size={17} /></span>
            <div><div className="micro-label">05 · ARCHIVE</div><h3 id="drawer-archive-title">Close the change with evidence</h3></div>
          </div>
          <span className={`workflow-status is-${states.archive}`}>{STAGE_STATE_LABELS[states.archive]}</span>
        </div>
        {archiveRecord ? (
          <div className="archive-record">
            <CheckCircle2 size={18} />
            <div>
              <strong>Archived {fullDate(archiveRecord.archivedAt)}</strong>
              <span>{archiveRecord.summary}</span>
              <small>Bundle <code>{archiveRecord.bundleId.slice(0, 16)}</code> · verification {archiveRecord.verificationStatus}</small>
            </div>
          </div>
        ) : execution?.verification.canArchive ? (
          <>
            <p className="workflow-card-intro">Static verification passed for bundle <code>{execution.verification.bundleId.slice(0, 12)}</code>. Archive records this change with that evidence. Build, runtime, and browser checks were not run.</p>
            <button type="button" className="btn btn-primary btn-small" onClick={archive} disabled={busy !== null}>
              {busy === "archive" ? <LoaderCircle className="spin" size={15} /> : <Archive size={15} />}
              {busy === "archive" ? "Archiving…" : "Archive change"}
            </button>
          </>
        ) : (
          <p className="workflow-muted">Execute must pass its static checks before Archive unlocks.</p>
        )}
      </section>
    );
  }

  function renderRunDrawer() {
    if (!selectedCard?.runId) return null;
    if (!run || run.id !== selectedCard.runId) {
      return (
        <div className="workflow-drawer-loading">
          <LoaderCircle className="spin" size={18} />
          <span>Loading run details…</span>
        </div>
      );
    }
    return (
      <>
        <div className="workflow-drawer-run-meta">
          <span className={`workflow-status is-${selectedCard.column === "archive" ? states.archive : selectedCard.column === "verify" ? states.verify : selectedCard.column === "execute" ? states.execute : selectedCard.column === "propose" ? states.propose : selectedCard.column === "drift" ? states.drift : states.brainstorm}`}>{runStatusLabel(run.status)}</span>
          <span>Started {fullDate(run.createdAt)}</span>
          <span>{run.eventCount} events</span>
          <span>{streamState === "live" ? "Event stream live" : streamState === "reconnecting" ? "Reconnecting to events" : "Connecting to events"}</span>
        </div>
        {error && <div className="routing-error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
        <p className="workflow-drawer-run-task">{run.taskSummary}</p>
        {renderOpenSpecSection()}
        {renderBrainstormSection()}
        {(brainstorm?.status === "completed" || proposal) && renderProposalSection()}
        {(proposal?.approval.status === "approved" || execution || run.status === "executing") && renderExecutionSection()}
        {(execution || run.status === "executing") && renderVerifySection()}
        {(execution || run.drift || archiveRecord) && renderDriftSection()}
        {(execution || archiveRecord) && renderArchiveSection()}
        <section className="workflow-card card" aria-labelledby="workflow-timeline-title">
          <div className="workflow-card-head">
            <div className="runner-title-row">
              <span className="runner-icon"><Clock3 size={17} /></span>
              <div><div className="micro-label">RUN TIMELINE</div><h3 id="workflow-timeline-title">Real server events only</h3></div>
            </div>
          </div>
          {orderedEvents.length === 0 ? (
            <div className="timeline-empty"><CircleDashed size={19} /><div><strong>No events recorded yet.</strong><span>The timeline updates from the server-sent event stream.</span></div></div>
          ) : (
            <ol className="run-timeline" aria-label="Workflow event timeline" tabIndex={0}>
              {orderedEvents.map((event) => (
                <li key={event.seq} className={`event-${event.type.replace(/\./g, "-")}`}>
                  <span className="timeline-dot" />
                  <div><strong>{EVENT_LABELS[event.type] ?? event.type}</strong><p>{eventDetail(event)}</p></div>
                  <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
                </li>
              ))}
            </ol>
          )}
        </section>
      </>
    );
  }

  function renderItemDrawer() {
    if (!selectedCard) return null;
    return (
      <div className="workflow-drawer-ticket">
        <div className="workflow-drawer-callout">
          {selectedCard.kind === "drift"
            ? "This drift item compares documentation with the implementation. Turn it into a brainstorm or re-check the project."
            : "This workflow idea is derived from the latest scan. Turn it into a brainstorm run to interview, propose, and execute it."}
        </div>
        <p className="workflow-drawer-summary">{selectedCard.summary}</p>
        {selectedCard.meta.length > 0 && (
          <div className="workflow-drawer-facts">
            {selectedCard.meta.map((item) => <code key={item}>{item}</code>)}
          </div>
        )}
        {selectedCard.kind === "drift" && selectedCard.driftFinding && (
          <div className="workflow-drawer-facts">
            <span>Kind: {selectedCard.driftFinding.kind.replace(/_/g, " ")}</span>
          </div>
        )}
        <div className="workflow-button-row">
          <button type="button" className="btn btn-primary btn-small" onClick={() => startBrainstorm(selectedCard)} disabled={!config || busy !== null}>
            {busy === "start" ? <LoaderCircle className="spin" size={15} /> : <Lightbulb size={15} />}
            {selectedCard.kind === "drift" ? "Turn this drift into a brainstorm" : "Turn this idea into a brainstorm"}
          </button>
          {selectedCard.kind === "drift" && (
            <button type="button" className="btn btn-secondary btn-small" onClick={onRunProjectDrift}>Check project documentation drift</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="workflow-view">
      <div className="workflow-board-head">
        <div>
          <div className="micro-label">WORKFLOW BOARD</div>
          <h1>Changes by stage</h1>
          <p>{project.description}</p>
        </div>
        <div className="workflow-board-actions">
          <span className="workflow-board-stat"><b>{projectRuns.length}</b> runs</span>
          {run?.openspec && <span className="workflow-board-stat openspec-board-pill"><b>OpenSpec {run.openspec.version}</b> real CLI</span>}
          <span className="workflow-board-stat"><b>{project.report.brainstormItems.length}</b> scan ideas</span>
          {run && (
            <span className={`stream-pill is-${streamState === "live" ? "live" : streamState === "reconnecting" ? "reconnecting" : "connecting"}`}><i />{streamState === "live" ? "Event stream live" : streamState === "reconnecting" ? "Reconnecting to events" : "Connecting to events"}</span>
          )}
          <button type="button" className="btn btn-primary btn-small" onClick={() => startBrainstorm()} disabled={!config || busy !== null}>
            {busy === "start" ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
            {busy === "start" ? "Starting…" : "Start brainstorm"}
          </button>
        </div>
      </div>

      <section className="kanban-board card" aria-label="Workflow board">
        <div className="kanban-scroll">
          {COLUMNS.map((column) => {
            const Icon = column.icon;
            const columnCards = cards.filter((card) => card.column === column.id);
            const isFocused = focusColumn === column.id;
            const displayLabel = column.id === "propose" && columnCards.length > 0 ? "Proposals" : column.label;
            return (
              <section key={column.id} id={column.focusId} className={`kanban-column is-${column.id} ${isFocused ? "is-focused" : ""}`} aria-labelledby={`kanban-${column.id}-title`}>
                <header className="kanban-column-head">
                  <div className="kanban-column-heading">
                    <span className="kanban-column-icon"><Icon size={15} /></span>
                    <div>
                      <h2 id={`kanban-${column.id}-title`}>{displayLabel}</h2>
                      <small>{column.kicker}</small>
                    </div>
                  </div>
                  <div className="kanban-column-tools">
                    <span className="kanban-count" aria-label={`${columnCards.length} cards`}>{columnCards.length}</span>
                    {column.id === "brainstorm" && (
                      <button type="button" className="kanban-column-action" onClick={() => startBrainstorm()} disabled={!config || busy !== null} aria-label="Start a brainstorm" title="Start brainstorm">
                        <Plus size={14} />
                      </button>
                    )}
                    {column.id === "drift" && (
                      <button type="button" className="kanban-column-action" onClick={onRunProjectDrift} aria-label="Check project documentation drift" title="Run project drift check">
                        <RefreshCw size={13} />
                      </button>
                    )}
                  </div>
                </header>
                <div className="kanban-column-body" role="region" aria-label={`${column.label} cards`} tabIndex={0}>
                  {columnCards.length === 0 ? (
                    <p className="kanban-empty">{column.empty}</p>
                  ) : columnCards.map((card) => (
                    <button key={card.key} type="button" className={`kanban-card is-${card.tone}`} onClick={() => openCard(card)}>
                      <span className="kanban-card-tags">
                        {card.tags.map((tag) => <span className="kanban-tag" key={tag}>{tag}</span>)}
                      </span>
                      <span className="kanban-card-title">{card.title}</span>
                      <span className="kanban-card-summary">{card.summary}</span>
                      <span className="kanban-card-meta">
                        {card.meta.map((item) => <span key={item}>{item}</span>)}
                      </span>
                      <span className="kanban-card-footer">
                        <span className="kanban-card-source">{card.kind === "run" ? "LC" : card.kind === "drift" ? "DR" : "OS"}</span>
                        <time dateTime={card.date}>{card.date ? compactDate(card.date) : "Workflow"}</time>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </section>

      {selectedCard && (
        <div className="workflow-drawer-shell">
          <button type="button" className="workflow-drawer-backdrop" aria-label="Close workflow details" onClick={() => setSelectedKey(null)} />
          <div className="workflow-drawer" role="dialog" aria-modal="true" aria-labelledby="workflow-drawer-title">
            <header className="workflow-drawer-head">
              <div className="workflow-drawer-title-wrap">
                <div className="micro-label">{selectedCard.kind === "run" ? "WORKFLOW RUN" : selectedCard.kind === "drift" ? "WORKFLOW DRIFT" : "WORKFLOW IDEA"}</div>
                <h2 id="workflow-drawer-title">{selectedCard.title}</h2>
                <div className="workflow-drawer-tags">
                  {selectedCard.tags.map((tag) => <span className="kanban-tag" key={tag}>{tag}</span>)}
                </div>
              </div>
              <button ref={closeButtonRef} type="button" className="workflow-drawer-close" onClick={() => setSelectedKey(null)} aria-label="Close workflow details"><X size={18} /></button>
            </header>
            <div className="workflow-drawer-body">
              {selectedCard.kind === "run" ? renderRunDrawer() : renderItemDrawer()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

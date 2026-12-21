import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CircleAlert,
  Cpu,
  GitBranch,
  LoaderCircle,
  Play,
  Radio,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  WifiOff,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  DecisionModelApi,
  NexusAvailableModel,
  NexusCapabilities,
  NexusCredentialStatus,
  RoutingCatalog,
  RoutingConfig,
  RoutingMode,
  RoutingPresetId,
  RoutingStageId,
  RunnerStatus,
  ScanReport,
  StageDefinition,
} from "../types";
import NexusModelDrawer from "./NexusModelDrawer";
import NexusRoutingSetup from "./NexusRoutingSetup";

type ModelStageId = Exclude<RoutingStageId, "archive" | "drift">;

interface Props {
  projectId: string;
  projectName: string;
  report: ScanReport;
  files: Record<string, string>;
  runDeploymentPreflight: boolean;
  runDocumentationDrift: boolean;
  onWorkflowStarted: (runId: string) => void;
  onOpenWorkflow: () => void;
}

function modelLabel(catalog: RoutingCatalog | null, id: string | null): string {
  if (!id) return "No model call";
  return catalog?.models.find((model) => model.id === id)?.label ?? id;
}

export default function RunnerPanel({ projectId, projectName, report, files, runDeploymentPreflight, runDocumentationDrift, onWorkflowStarted, onOpenWorkflow }: Props) {
  const [catalog, setCatalog] = useState<RoutingCatalog | null>(null);
  const [config, setConfig] = useState<RoutingConfig | null>(null);
  const [preset, setPreset] = useState<RoutingPresetId | "custom">("manual");
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [runnerStatus, setRunnerStatus] = useState<RunnerStatus | null>(null);
  const [nexus, setNexus] = useState<NexusCapabilities | null>(null);
  const [credentials, setCredentials] = useState<NexusCredentialStatus | null>(null);
  const [nexusLoading, setNexusLoading] = useState(true);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [availableModels, setAvailableModels] = useState<NexusAvailableModel[]>([]);
  const [modelsDiscoveredAt, setModelsDiscoveredAt] = useState<string | null>(null);
  const [modelDrawerOpen, setModelDrawerOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.routing().then((result) => {
      if (cancelled) return;
      setCatalog(result);
      try {
        const stored = window.localStorage.getItem(`launchcheck:routing:${projectId}`);
        if (stored) {
          const parsed = JSON.parse(stored) as RoutingConfig;
          setConfig({ ...structuredClone(result.defaultConfig), ...parsed, decisionApi: parsed.decisionApi ?? result.defaultConfig.decisionApi });
          setPreset("custom");
          return;
        }
      } catch { /* fall back to the server default */ }
      setConfig(structuredClone(result.defaultConfig));
    }).catch((error) => { if (!cancelled) setCatalogError((error as Error).message); });
    api.runnerStatus().then((result) => { if (!cancelled) setRunnerStatus(result); }).catch(() => { if (!cancelled) setRunnerStatus(null); });
    api.nexusStatus().then((result) => {
      if (cancelled) return;
      setNexus(result.nexus);
      setCredentials(result.credentials);
    }).catch(() => { if (!cancelled) { setNexus(null); setCredentials(null); } }).finally(() => { if (!cancelled) setNexusLoading(false); });
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (!config || !catalog) return;
    try { window.localStorage.setItem(`launchcheck:routing:${projectId}`, JSON.stringify(config)); } catch { /* storage is optional */ }
  }, [config, catalog, projectId]);

  const modelStages = useMemo(() => (catalog?.stages ?? []).filter((stage): stage is StageDefinition & { id: ModelStageId } => stage.id !== "archive" && stage.id !== "drift"), [catalog]);

  function editConfig(mutator: (current: RoutingConfig) => RoutingConfig) {
    setConfig((current) => current ? mutator(structuredClone(current)) : current);
    setPreset("custom");
    setStartError(null);
  }

  function applyPreset(id: RoutingPresetId) {
    const selected = catalog?.presets.find((item) => item.id === id);
    if (!selected) return;
    setConfig(structuredClone(selected.config));
    setPreset(id);
    setStartError(null);
  }

  function updateDecisionApi(apiId: DecisionModelApi) {
    editConfig((current) => {
      current.decisionApi = apiId;
      return current;
    });
  }

  function updateStage(stageId: ModelStageId, patch: Partial<RoutingConfig["stages"][ModelStageId]>) {
    editConfig((current) => {
      current.stages[stageId] = { ...current.stages[stageId], ...patch };
      return current;
    });
  }

  function changeStageMode(stageId: ModelStageId, mode: RoutingMode) {
    if (!config) return;
    const current = config.stages[stageId];
    const fallbackChoice = config.allowlist[0];
    if (mode === "smart") {
      updateStage(stageId, { mode, model: null, fallback: current.model ?? current.fallback ?? fallbackChoice });
    } else {
      updateStage(stageId, { mode, model: current.fallback ?? current.model ?? fallbackChoice, fallback: null });
    }
  }

  function toggleAllowlist(modelId: string, checked: boolean) {
    if (!config) return;
    editConfig((current) => {
      const next = checked ? [...new Set([...current.allowlist, modelId])] : current.allowlist.filter((id) => id !== modelId);
      if (next.length === 0) return current;
      const replacement = next[0] as RoutingConfig["routerModel"];
      const typedNext = next as RoutingConfig["allowlist"];
      current.allowlist = typedNext;
      if (!next.includes(current.routerModel)) current.routerModel = replacement;
      for (const stage of modelStages) {
        const stageConfig = current.stages[stage.id];
        if (stageConfig.mode === "fixed" && stageConfig.model && !next.includes(stageConfig.model)) stageConfig.model = replacement;
        if (stageConfig.mode === "smart" && stageConfig.fallback && !next.includes(stageConfig.fallback)) stageConfig.fallback = replacement;
      }
      return current;
    });
  }

  function updateAttemptLimit(value: number) {
    if (!Number.isFinite(value)) return;
    editConfig((current) => {
      current.limits.maxAttemptsPerStage = value;
      for (const stage of modelStages) {
        current.stages[stage.id].maxAttempts = Math.min(current.stages[stage.id].maxAttempts, Math.max(1, value));
      }
      return current;
    });
  }

  async function discoverModels(useTypedKey: boolean) {
    if (discovering) return;
    setDiscovering(true);
    setSetupError(null);
    try {
      const typedKey = apiKeyInput.trim();
      const result = useTypedKey && typedKey
        ? await api.saveNexusKey(typedKey)
        : await api.discoverNexusModels();
      setAvailableModels(result.models);
      setModelsDiscoveredAt(result.discoveredAt);
      setCredentials(result.credentials);
      if (useTypedKey) {
        setApiKeyInput("");
        setShowApiKey(false);
      }
      setModelDrawerOpen(true);
      const status = await api.nexusStatus().catch(() => null);
      if (status) {
        setNexus(status.nexus);
        setCredentials(status.credentials);
      }
    } catch (error) {
      const message = (error as Error).message;
      setSetupError(message);
      if (modelDrawerOpen) setSetupError(message);
    } finally {
      setDiscovering(false);
    }
  }

  async function clearNexusKey() {
    setSetupError(null);
    try {
      const result = await api.clearNexusKey();
      setCredentials(result.credentials);
      setAvailableModels([]);
      setModelsDiscoveredAt(null);
      setModelDrawerOpen(false);
    } catch (error) {
      setSetupError((error as Error).message);
    }
  }

  async function startWorkflowRun() {
    if (!config) return;
    setStarting(true);
    setStartError(null);
    try {
      const result = await api.startWorkflow({
        projectId,
        projectName: projectName.slice(0, 120),
        taskSummary: `${report.counts.blockers} blockers, ${report.counts.warnings} warnings; ${report.stack.frontend} / ${report.stack.backend} targeting ${report.stack.target}. Deployment preflight: ${report.deploymentPreflight.status}; documentation drift: ${report.documentationDrift.status}.`,
        findings: report.findings.slice(0, 60).map((finding) => ({
          id: finding.id, ruleId: finding.ruleId, title: finding.title, severity: finding.severity, file: finding.file,
        })),
        routingConfig: config,
        files,
        runDeploymentPreflight,
        runDocumentationDrift,
      });
      onWorkflowStarted(result.run.id);
    } catch (error) {
      const err = error as Error & { details?: string[] };
      setStartError([err.message, ...(err.details ?? [])].filter(Boolean).join(" "));
    } finally {
      setStarting(false);
    }
  }

  const decisionApiLabel = catalog?.decisionApis?.find((item) => item.id === (config?.decisionApi ?? "jev"))?.label
    ?? ((config?.decisionApi ?? "jev") === "drex" ? "Drex" : "Jev");

  return (
    <>
      <NexusRoutingSetup
        catalog={catalog}
        config={config}
        preset={preset}
        nexus={nexus}
        credentials={credentials}
        apiKeyInput={apiKeyInput}
        showApiKey={showApiKey}
        discovering={discovering}
        setupError={setupError}
        onApiKeyInputChange={(value) => { setApiKeyInput(value); setSetupError(null); }}
        onToggleShowApiKey={() => setShowApiKey((value) => !value)}
        onDiscoverModels={() => { void discoverModels(true); }}
        onClearKey={() => { void clearNexusKey(); }}
        onDecisionApiChange={updateDecisionApi}
        onApplyManual={() => applyPreset("manual")}
      />

      <section className="routing-panel card" aria-labelledby="routing-title">
        <div className="routing-heading">
          <div className="runner-title-row">
            <span className="runner-icon"><Route size={19} /></span>
            <div><div className="micro-label">STAGE ROUTING</div><h2 id="routing-title">Stage routing settings</h2></div>
          </div>
          <div className="preset-row" aria-label="Routing presets">
            {catalog?.presets.map((item) => (
              <button type="button" key={item.id} className={`preset-button ${preset === item.id ? "is-active" : ""}`} onClick={() => applyPreset(item.id)} disabled={!config}>{item.label}</button>
            ))}
            {preset === "custom" && <span className="custom-preset">Custom</span>}
          </div>
        </div>
        <div className="routing-context-row">
          <p className="routing-intro">Choose a fixed model for each stage, or let Smart Routing use a validated decision with a configured fallback. Fixed stages are user locks; router output cannot change them. Archive and Drift always run as Spec Screen application actions with no model call.</p>
          <span className="decision-api-chip">Decision API · {decisionApiLabel}</span>
        </div>

        {catalogError && <div className="routing-error" role="alert"><CircleAlert size={16} />{catalogError}</div>}
        {!config && !catalogError && <div className="routing-loading"><LoaderCircle className="spin" size={17} /> Loading the server routing policy…</div>}

        {config && catalog && (
          <>
            <div className="routing-table-wrap">
              <table className="routing-table">
                <thead><tr><th scope="col">Stage</th><th scope="col">Mode</th><th scope="col">Model</th><th scope="col">Attempts</th></tr></thead>
                <tbody>
                  {catalog.stages.map((stage) => {
                    if (stage.id === "archive" || stage.id === "drift") {
                      return (
                        <tr key={stage.id} className="is-fixed-rule">
                          <th scope="row"><strong>{stage.label}</strong><span>{stage.description}</span></th>
                          <td><span className="fixed-rule-tag"><ShieldCheck size={13} /> Fixed rule</span></td>
                          <td><span className="no-model">Application action · no model call</span></td>
                          <td><span className="no-model">0</span></td>
                        </tr>
                      );
                    }
                    const stageId = stage.id as ModelStageId;
                    const stageConfig = config.stages[stageId];
                    const isSmart = stageConfig.mode === "smart";
                    const selectedModel = isSmart ? stageConfig.fallback : stageConfig.model;
                    return (
                      <tr key={stage.id}>
                        <th scope="row"><strong>{stage.label}</strong><span>{stage.description}</span></th>
                        <td>
                          <select aria-label={`${stage.label} mode`} value={stageConfig.mode} onChange={(event) => changeStageMode(stageId, event.target.value as RoutingMode)}>
                            <option value="fixed">Manual lock</option>
                            <option value="smart">Smart + fallback</option>
                          </select>
                        </td>
                        <td>
                          <select aria-label={`${stage.label} ${isSmart ? "fallback" : "model"}`} value={selectedModel ?? ""} onChange={(event) => updateStage(stageId, isSmart ? { fallback: event.target.value as RoutingConfig["routerModel"] } : { model: event.target.value as RoutingConfig["routerModel"] })}>
                            {config.allowlist.map((modelId) => <option key={modelId} value={modelId}>{modelLabel(catalog, modelId)}</option>)}
                          </select>
                          {isSmart && <small className="field-hint">{decisionApiLabel} is selected for decisions. Until that decision API is connected, this fallback is used if no valid decision exists.</small>}
                        </td>
                        <td><input aria-label={`${stage.label} maximum attempts`} type="number" min={1} max={config.limits.maxAttemptsPerStage} value={stageConfig.maxAttempts} onChange={(event) => updateStage(stageId, { maxAttempts: Number(event.target.value) })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="routing-config-grid">
              <div className="config-group">
                <div className="config-group-head"><Cpu size={15} /><div><strong>Model allowlist</strong><span>The router can only choose checked models.</span></div></div>
                <div className="check-row">
                  {catalog.models.map((model) => (
                    <label key={model.id} className="compact-check">
                      <input type="checkbox" aria-label={`Allow ${model.label}`} checked={config.allowlist.includes(model.id as RoutingConfig["routerModel"])} disabled={config.allowlist.length === 1 && config.allowlist.includes(model.id as RoutingConfig["routerModel"])} onChange={(event) => toggleAllowlist(model.id, event.target.checked)} />
                      <span><strong>{model.label}</strong><small>{model.vendor}</small></span>
                    </label>
                  ))}
                </div>
                <label className="field-label" htmlFor="router-model">Router model (fixed policy reference)</label>
                <select id="router-model" value={config.routerModel} onChange={(event) => editConfig((current) => { current.routerModel = event.target.value as RoutingConfig["routerModel"]; return current; })}>
                  {config.allowlist.map((modelId) => <option key={modelId} value={modelId}>{modelLabel(catalog, modelId)}</option>)}
                </select>
              </div>

              <div className="config-group">
                <div className="config-group-head"><SlidersHorizontal size={15} /><div><strong>Limits</strong><span>Bounded work; exhausting a limit stops the run.</span></div></div>
                <div className="limits-grid">
                  <label><span>Parallel agents</span><input aria-label="Maximum parallel agents" type="number" min={1} max={5} value={config.limits.maxParallelAgents} onChange={(event) => editConfig((current) => { current.limits.maxParallelAgents = Number(event.target.value); return current; })} /></label>
                  <label><span>Attempts / stage</span><input aria-label="Maximum attempts per stage" type="number" min={1} max={5} value={config.limits.maxAttemptsPerStage} onChange={(event) => updateAttemptLimit(Number(event.target.value))} /></label>
                  <label><span>Escalations</span><input aria-label="Maximum escalations" type="number" min={0} max={3} value={config.limits.maxEscalations} onChange={(event) => editConfig((current) => { current.limits.maxEscalations = Number(event.target.value); return current; })} /></label>
                  <label><span>Tokens</span><input aria-label="Maximum tokens" type="number" min={1000} max={10000000} step={1000} value={config.limits.maxTokens} onChange={(event) => editConfig((current) => { current.limits.maxTokens = Number(event.target.value); return current; })} /></label>
                  <label><span>Spend (USD)</span><input aria-label="Maximum spend in USD" type="number" min={0.01} max={10000} step={0.01} value={config.limits.maxSpendUsd} onChange={(event) => editConfig((current) => { current.limits.maxSpendUsd = Number(event.target.value); return current; })} /></label>
                </div>
              </div>

              <div className="config-group">
                <div className="config-group-head"><GitBranch size={15} /><div><strong>Approval rules</strong><span>Models cannot approve, expand scope, or archive.</span></div></div>
                <label className="compact-check"><input type="checkbox" checked={config.approvals.proposalsBeforeImplementation} onChange={(event) => editConfig((current) => { current.approvals.proposalsBeforeImplementation = event.target.checked; return current; })} /><span><strong>Approve proposals before execution</strong><small>Approval is bound to proposal contents and findings.</small></span></label>
                <label className="compact-check"><input type="checkbox" checked={config.approvals.extraSpending} onChange={(event) => editConfig((current) => { current.approvals.extraSpending = event.target.checked; return current; })} /><span><strong>Approve extra spending</strong><small>Ask before crossing a configured spend boundary.</small></span></label>
                <label className="compact-check"><input type="checkbox" checked={config.approvals.scopeChanges} onChange={(event) => editConfig((current) => { current.approvals.scopeChanges = event.target.checked; return current; })} /><span><strong>Approve scope changes</strong><small>Edited proposals return for approval.</small></span></label>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="runner-panel card" aria-labelledby="runner-title">
        <div className="runner-heading">
          <div className="runner-title-row">
            <span className="runner-icon"><Route size={19} /></span>
            <div><div className="micro-label">STAGE-AWARE RUNNER</div><h2 id="runner-title">Resolve every stage. Start with Brainstorm.</h2></div>
          </div>
          <span className={`runner-pill ${runnerStatus?.connected ? "is-online" : "is-offline"}`}>
            {runnerStatus?.connected ? <Radio size={13} /> : <WifiOff size={13} />}
            {runnerStatus?.connected ? "Runner ready" : "Runner offline"}
          </span>
        </div>
        <p className="runner-intro">The in-process Spec Screen runner resolves these stage routes before it starts a run. Brainstorm interviews you, Propose builds the approval-bound plan, Execute applies the approved deterministic changes, Archive closes the change, and Drift checks documentation at any time.</p>

        <div className="runner-lower-grid">
          <div className="timeline-block">
            <div className="block-heading"><div><div className="micro-label">WORKFLOW</div><h3>{report.findings.length ? `${report.findings.length} finding${report.findings.length === 1 ? "" : "s"} ready for a brainstorm` : "No findings to plan right now"}</h3></div><ShieldCheck size={17} /></div>
            <div className="workflow-start">
              <div>
                <strong>Start a Brainstorm run with these routing settings.</strong>
                <span>The run opens in the Workflow view and waits for your interview answers. Nothing is changed until you approve a proposal and run Execute.</span>
              </div>
              <div className="workflow-button-row">
                <button type="button" className="btn btn-primary" onClick={() => { void startWorkflowRun(); }} disabled={!config || starting}>
                  {starting ? <LoaderCircle className="spin" size={17} /> : <Play size={16} fill="currentColor" />}
                  {starting ? "Resolving routes…" : "Start brainstorm run"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={onOpenWorkflow}>Open workflow</button>
              </div>
            </div>
            {startError && <div className="routing-error" role="alert"><CircleAlert size={16} /><span>{startError}</span></div>}
          </div>

          <aside className="runner-connection" aria-label="Runner connection status">
            <div className="connection-row"><span className={runnerStatus?.connected ? "is-ok" : "is-warn"}>{runnerStatus?.connected ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}</span><div><strong>{runnerStatus?.connected ? "In-process runner ready" : "Runner offline"}</strong><p>{runnerStatus?.reason ?? "Checking runner status…"}</p></div></div>
            <div className="connection-row"><span className={nexus?.cliInstalled || credentials?.apiKeyConfigured ? "is-ok" : "is-warn"}>{nexusLoading ? <LoaderCircle className="spin" size={15} /> : nexus?.cliInstalled || credentials?.apiKeyConfigured ? <Cpu size={15} /> : <WifiOff size={15} />}</span><div><strong>{nexusLoading ? "Checking Nexus connection…" : credentials?.apiKeyConfigured ? `Nexus API key ${credentials.keySource === "environment" ? "from environment" : "connected"}` : nexus?.cliInstalled ? `Nexus CLI ${nexus.cliVersion ?? ""} detected` : "Nexus not connected"}</strong><p>{nexusLoading ? "Reading sanitized capability fields only." : credentials?.apiKeyConfigured ? `Key ${credentials.keyHint ?? "••••••••"} is kept in server memory. ${nexus?.note ?? "Press Play above to discover available models."}` : nexus?.note ?? "Add a Nexus API key above or connect Nexus in the local runner."}</p></div></div>
            {nexus?.cliInstalled && (
              <div className="nexus-model-access">
                <span className="micro-label">ACCOUNT MODEL ACCESS</span>
                {nexus.approvedModels.map((model) => <span key={model.id} className={model.available ? "is-ok" : "is-warn"}>{model.available ? <CheckCircle2 size={12} /> : <CircleAlert size={12} />}{model.label}</span>)}
                <small>Explicit model selection: {nexus.explicitModelSelection}. {nexus.readyForRouting ? "Ready for the runner to start." : "No inference starts from this browser."}</small>
              </div>
            )}
            <div className="privacy-note"><ShieldCheck size={14} /><span>The bundle is sent to the local Spec Screen server for the run and kept in server memory only. The Nexus key is kept in server memory for this session and is never stored in browser storage.</span></div>
          </aside>
        </div>
      </section>

      <NexusModelDrawer
        open={modelDrawerOpen}
        models={availableModels}
        discoveredAt={modelsDiscoveredAt}
        allowlist={config?.allowlist ?? []}
        refreshing={discovering}
        error={modelDrawerOpen ? setupError : null}
        onRefresh={() => { void discoverModels(false); }}
        onToggleAllowlist={toggleAllowlist}
        onClose={() => setModelDrawerOpen(false)}
      />
    </>
  );
}

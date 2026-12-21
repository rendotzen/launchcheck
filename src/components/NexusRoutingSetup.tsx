import {
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type {
  DecisionModelApi,
  NexusCapabilities,
  NexusCredentialStatus,
  RoutingCatalog,
  RoutingConfig,
  RoutingPresetId,
} from "../types";

const FALLBACK_DECISION_APIS: RoutingCatalog["decisionApis"] = [
  { id: "jev", label: "Jev", description: "Use the Jev decision API for Smart Routing stages." },
  { id: "drex", label: "Drex", description: "Use the Drex decision API for Smart Routing stages." },
];

interface Props {
  catalog: RoutingCatalog | null;
  config: RoutingConfig | null;
  preset: RoutingPresetId | "custom";
  nexus: NexusCapabilities | null;
  credentials: NexusCredentialStatus | null;
  apiKeyInput: string;
  showApiKey: boolean;
  discovering: boolean;
  setupError: string | null;
  onApiKeyInputChange: (value: string) => void;
  onToggleShowApiKey: () => void;
  onDiscoverModels: () => void;
  onClearKey: () => void;
  onDecisionApiChange: (api: DecisionModelApi) => void;
  onApplyManual: () => void;
}

export default function NexusRoutingSetup({
  catalog,
  config,
  preset,
  nexus,
  credentials,
  apiKeyInput,
  showApiKey,
  discovering,
  setupError,
  onApiKeyInputChange,
  onToggleShowApiKey,
  onDiscoverModels,
  onClearKey,
  onDecisionApiChange,
  onApplyManual,
}: Props) {
  const keyConfigured = Boolean(credentials?.apiKeyConfigured);
  const keySourceLabel = credentials?.keySource === "settings"
    ? `Connected for this session (${credentials.keyHint ?? "••••••••"})`
    : credentials?.keySource === "environment"
      ? `Connected from the server environment (${credentials.keyHint ?? "••••••••"})`
      : "No Nexus API key connected";
  const canDiscover = !discovering && (Boolean(apiKeyInput.trim()) || keyConfigured);
  const selectedDecisionApi = config?.decisionApi ?? "jev";
  const decisionApis = catalog?.decisionApis?.length ? catalog.decisionApis : FALLBACK_DECISION_APIS;

  return (
    <section className="nexus-setup-panel card" aria-labelledby="nexus-setup-title">
      <div className="nexus-setup-heading">
        <div className="runner-title-row">
          <span className="runner-icon"><KeyRound size={19} /></span>
          <div>
            <div className="micro-label">NEXUS CONNECTION &amp; DECISION ROUTING</div>
            <h2 id="nexus-setup-title">Connect Nexus, then choose how routes are decided</h2>
          </div>
        </div>
        <span className={`nexus-connection-pill ${keyConfigured ? "is-connected" : "is-disconnected"}`}>
          {keyConfigured ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}
          {keyConfigured ? "API key ready" : "API key needed"}
        </span>
      </div>
      <p className="nexus-setup-intro">Add a Nexus API key, press Play to load every model available to that account on the right, and choose the decision API used by Smart Routing. Manual efficient routing stays available for full per-stage control.</p>

      <div className="nexus-key-block">
        <form className="nexus-key-form" onSubmit={(event) => { event.preventDefault(); onDiscoverModels(); }}>
          <label className="field-label" htmlFor="nexus-api-key">Nexus API key</label>
          <div className="nexus-key-row">
            <div className="nexus-key-input">
              <KeyRound size={15} />
              <input
                id="nexus-api-key"
                type={showApiKey ? "text" : "password"}
                value={apiKeyInput}
                onChange={(event) => onApiKeyInputChange(event.target.value)}
                placeholder={keyConfigured ? "Enter a new key to replace the connected key" : "Paste your Nexus API key"}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
              <button type="button" className="nexus-key-visibility" onClick={onToggleShowApiKey} aria-label={showApiKey ? "Hide Nexus API key" : "Show Nexus API key"} title={showApiKey ? "Hide API key" : "Show API key"}>
                {showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <button
              type="submit"
              className="btn btn-primary nexus-play-button"
              aria-label="Play · Models: discover all available Nexus models"
              title="Play: fetch all available Nexus models and open them on the right"
              disabled={!canDiscover}
            >
              {discovering ? <LoaderCircle className="spin" size={16} /> : <Play size={15} fill="currentColor" />}
              {discovering ? "Loading models…" : "Play · Models"}
            </button>
          </div>
        </form>

        <div className={`nexus-key-status ${keyConfigured ? "is-connected" : ""}`}>
          <span>{keyConfigured ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}{keySourceLabel}</span>
          {credentials?.keySource === "settings" && (
            <button type="button" className="text-button" onClick={onClearKey} disabled={discovering}><Trash2 size={13} /> Remove session key</button>
          )}
        </div>
        <div className="privacy-note nexus-privacy-note">
          <ShieldCheck size={14} />
          <span>The key is sent only to the local Spec Screen server and kept in server memory for this session. It is never written to browser storage or returned in API responses. {keyConfigured ? "" : "You can also configure NEXUS_API_KEY or FIREWORKS_API_KEY on the server."}</span>
        </div>
        {!canDiscover && !discovering && <small className="field-hint">Enter a Nexus API key to enable the Play button.</small>}
        {setupError && <div className="routing-error" role="alert"><CircleAlert size={16} /><span>{setupError}</span></div>}
        {nexus && !nexus.cliInstalled && keyConfigured && <small className="field-hint">Nexus CLI is not installed locally; model discovery uses the connected API key.</small>}
      </div>

      <fieldset className="decision-api-group">
        <legend>Decision model API</legend>
        <p>Choose which API Smart Routing stages use to request a route decision. Manual locks ignore this setting.</p>
        <div className="decision-api-options">
          {decisionApis.map((api) => (
            <label key={api.id} className={`decision-api-option ${selectedDecisionApi === api.id ? "is-active" : ""}`}>
              <input
                type="radio"
                name="decision-model-api"
                value={api.id}
                aria-label={`${api.label} decision model API`}
                checked={selectedDecisionApi === api.id}
                onChange={() => onDecisionApiChange(api.id)}
                disabled={!config}
              />
              <span>
                <strong>{api.label}</strong>
                <small>{api.description}</small>
              </span>
              {selectedDecisionApi === api.id && <CheckCircle2 size={16} />}
            </label>
          ))}
        </div>
        <small className="field-hint">Saved with this project&apos;s routing policy. Until a decision API is connected, Smart stages safely use their configured fallback.</small>
      </fieldset>

      <div className={`manual-efficient-card ${preset === "manual" ? "is-active" : ""}`}>
        <div className="manual-efficient-copy">
          <div className="micro-label">MOST CUSTOMIZABLE</div>
          <strong>Manual efficient routing</strong>
          <span>Keep every model stage on an exact manual lock. You decide the model and attempt limit for Brainstorm, Propose, and Execute.</span>
        </div>
        {preset === "manual" ? (
          <span className="manual-active-badge"><CheckCircle2 size={14} /> Manual mode active</span>
        ) : (
          <button type="button" className="btn btn-primary btn-small" onClick={onApplyManual} disabled={!config}>
            <SlidersHorizontal size={14} />
            Use manual efficient routing
          </button>
        )}
      </div>
    </section>
  );
}

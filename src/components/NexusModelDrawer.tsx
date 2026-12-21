import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, CircleAlert, Cpu, LoaderCircle, Plus, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import type { NexusAvailableModel } from "../types";

interface Props {
  open: boolean;
  models: NexusAvailableModel[];
  discoveredAt: string | null;
  allowlist: string[];
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  onToggleAllowlist: (modelId: string, checked: boolean) => void;
  onClose: () => void;
}

function formatContext(length: number | null): string | null {
  if (!length) return null;
  if (length >= 1_000_000) return `${(length / 1_000_000).toFixed(length % 1_000_000 === 0 ? 0 : 1)}M context`;
  return `${Math.round(length / 1_000)}K context`;
}

export default function NexusModelDrawer({ open, models, discoveredAt, allowlist, refreshing, error, onRefresh, onToggleAllowlist, onClose }: Props) {
  const [search, setSearch] = useState("");
  const closeButton = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setSearch("");
    const previousFocus = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => closeButton.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus?.();
    };
  }, [open]);

  const visibleModels = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return models;
    return models.filter((model) => `${model.label} ${model.id} ${model.vendor} ${model.note}`.toLowerCase().includes(query));
  }, [models, search]);

  const routableCount = models.filter((model) => model.routable).length;

  if (!open) return null;

  return createPortal(
    <div className="model-drawer-layer">
      <button type="button" className="model-drawer-backdrop" aria-label="Close available models panel" onClick={onClose} />
      <div className="model-drawer" role="dialog" aria-modal="true" aria-labelledby="model-drawer-title">
        <div className="model-drawer-header">
          <div>
            <div className="micro-label">NEXUS MODEL CATALOG</div>
            <h2 id="model-drawer-title">Available models</h2>
            <p>{models.length} model{models.length === 1 ? "" : "s"} returned{discoveredAt ? ` · ${new Date(discoveredAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}</p>
          </div>
          <button ref={closeButton} type="button" className="model-drawer-close" onClick={onClose} aria-label="Close available models panel"><X size={18} /></button>
        </div>

        <div className="model-drawer-tools">
          <label className="model-search">
            <Search size={15} />
            <span className="visually-hidden">Search available models</span>
            <input type="search" aria-label="Search available models" placeholder="Search by model, ID, or vendor" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <button type="button" className="btn btn-secondary btn-small" onClick={onRefresh} disabled={refreshing} aria-label="Refresh available Nexus models">
            {refreshing ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
            Refresh
          </button>
        </div>

        <div className="model-drawer-summary">
          <span><Cpu size={13} /> {routableCount} routable standard model{routableCount === 1 ? "" : "s"}</span>
          <span><ShieldCheck size={13} /> {models.length - routableCount} view-only</span>
        </div>

        {error && <div className="routing-error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}

        <div className="model-drawer-list" aria-live="polite">
          {refreshing && models.length === 0 && <div className="model-drawer-empty"><LoaderCircle className="spin" size={20} /><strong>Loading available models…</strong><span>Asking Nexus for the full catalog on this API key.</span></div>}
          {!refreshing && !error && visibleModels.length === 0 && <div className="model-drawer-empty"><Search size={20} /><strong>No matching models</strong><span>Try a shorter search, or refresh the catalog.</span></div>}
          {visibleModels.map((model) => {
            const routingId = model.routingId;
            const inAllowlist = Boolean(routingId && allowlist.includes(routingId));
            const isLastAllowed = inAllowlist && allowlist.length === 1;
            return (
              <article key={model.id} className={`model-card ${model.routable ? "is-routable" : ""}`}>
                <div className="model-card-main">
                  <div className="model-card-title-row">
                    <strong>{model.label}</strong>
                    {model.routable ? <span className="model-badge is-routable"><CheckCircle2 size={11} /> Routable</span> : <span className="model-badge">View only</span>}
                  </div>
                  <code>{model.id}</code>
                  <p>{model.vendor}{model.note ? ` · ${model.note}` : ""}</p>
                  <div className="model-card-meta">
                    {formatContext(model.contextLength) && <span>{formatContext(model.contextLength)}</span>}
                    {!model.routable && <span>Outside the standard allowlist</span>}
                  </div>
                </div>
                {model.routable && (
                  <button
                    type="button"
                    className={`btn btn-small ${inAllowlist ? "btn-secondary" : "btn-primary"}`}
                    onClick={() => { if (routingId) onToggleAllowlist(routingId, !inAllowlist); }}
                    disabled={isLastAllowed}
                    aria-label={`${inAllowlist ? "Allowed" : "Allow"} — ${inAllowlist ? "remove" : "add"} ${model.label} ${inAllowlist ? "from" : "to"} routing allowlist`}
                    title={isLastAllowed ? "At least one routable model must stay in the allowlist" : undefined}
                  >
                    {inAllowlist ? <CheckCircle2 size={14} /> : <Plus size={14} />}
                    {inAllowlist ? "Allowed" : "Allow"}
                  </button>
                )}
              </article>
            );
          })}
        </div>

        <div className="model-drawer-footer">
          <ShieldCheck size={14} />
          <span>All models available to this Nexus account are shown here. Only standard allowlisted models can be selected for stage routing.</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

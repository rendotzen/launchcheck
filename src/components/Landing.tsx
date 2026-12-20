import { ArrowRight, Check, CircleAlert, FolderUp, Play, ScanSearch, ShieldCheck, Sparkles, Upload, WandSparkles } from "lucide-react";

interface Props {
  onDemo: () => void;
  onFolder: () => void;
  onFiles: () => void;
  loading: boolean;
}

const steps = [
  { number: "01", title: "Inspect", copy: "Read the build scripts, Render blueprint, server entry, Vite config, and production environment.", icon: ScanSearch },
  { number: "02", title: "Explain", copy: "Every finding points to a file, the exact evidence, and the deployment failure it causes.", icon: CircleAlert },
  { number: "03", title: "Patch", copy: "Apply deterministic fixes for supported rules, or download the corrected project and unified diff.", icon: WandSparkles },
  { number: "04", title: "Verify", copy: "Rerun the same checks on the patched files. The verdict changes only when the evidence does.", icon: Check },
];

export default function Landing({ onDemo, onFolder, onFiles, loading }: Props) {
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> Pre-deployment doctor for AI-built apps</div>
          <h1>Your agent says it’s done.<br /><span>Can it actually ship?</span></h1>
          <p className="hero-lead">LaunchCheck inspects the last mile between a working local demo and a successful deploy. It finds concrete blockers, explains the failure, and proves the fix.</p>
          <div className="hero-actions">
            <button className="btn btn-primary btn-large" onClick={onDemo} disabled={loading}>
              {loading ? <span className="spinner" /> : <Play size={18} fill="currentColor" />}
              {loading ? "Running preflight…" : "Scan the broken demo"}
              {!loading && <ArrowRight size={18} />}
            </button>
            <button className="btn btn-secondary btn-large" onClick={onFolder} disabled={loading}><FolderUp size={18} /> Upload a project</button>
          </div>
          <div className="hero-notes">
            <span><ShieldCheck size={16} /> Scanned in memory</span>
            <span><Upload size={16} /> Source and config files</span>
            <span><Check size={16} /> No repo access needed</span>
          </div>
        </div>

        <div className="hero-stage" aria-label="Illustration of a LaunchCheck report">
          <div className="stage-glow stage-glow-one" />
          <div className="stage-glow stage-glow-two" />
          <div className="launch-card">
            <div className="launch-card-head">
              <div>
                <div className="micro-label">PREFLIGHT REPORT</div>
                <div className="launch-name">tasklight <span>/ production</span></div>
              </div>
              <div className="window-dots"><i /><i /><i /></div>
            </div>
            <div className="launch-verdict-row">
              <div className="mock-score"><span>27</span><small>/100</small></div>
              <div>
                <div className="status-chip status-blocked"><span /> NOT READY</div>
                <p>4 blockers between this build and a working launch.</p>
              </div>
            </div>
            <div className="mock-findings">
              <div className="mock-finding">
                <div className="mock-icon mock-icon-red"><CircleAlert size={15} /></div>
                <div><strong>No production start script</strong><code>package.json</code></div>
                <span className="mock-tag">BLOCKER</span>
              </div>
              <div className="mock-finding">
                <div className="mock-icon mock-icon-red"><CircleAlert size={15} /></div>
                <div><strong>API URL compiled as localhost</strong><code>.env.production</code></div>
                <span className="mock-tag">BLOCKER</span>
              </div>
              <div className="mock-finding">
                <div className="mock-icon mock-icon-red"><CircleAlert size={15} /></div>
                <div><strong>Server serves the wrong folder</strong><code>server/index.js</code></div>
                <span className="mock-tag">BLOCKER</span>
              </div>
            </div>
            <div className="mock-ai-row">
              <div className="mock-ai-icon"><Sparkles size={16} /></div>
              <div><span>AI launch brief</span><strong>“The API can boot while visitors see a blank page.”</strong></div>
              <div className="model-pip"><i /> STANDARD</div>
            </div>
            <div className="launch-card-foot">
              <span><Check size={14} /> Deterministic verdict</span>
              <span className="mock-action">Apply 5 safe fixes <ArrowRight size={14} /></span>
            </div>
          </div>
          <div className="floating-note note-one"><Check size={15} /> Evidence attached</div>
          <div className="floating-note note-two"><WandSparkles size={15} /> Fix verified</div>
        </div>
      </section>

      <section className="how-section" id="how">
        <div className="section-intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> A real launch gate</div>
          <h2>From “works on my machine”<br />to evidence it can ship.</h2>
          <p>Rules decide what passes. Kimi and DeepSeek explain what matters. You leave with a safer bundle and a rerun that proves it.</p>
        </div>
        <div className="steps-grid">
          {steps.map(({ number, title, copy, icon: Icon }) => (
            <article className="step-card" key={number}>
              <div className="step-top"><span>{number}</span><div className="step-icon"><Icon size={20} /></div></div>
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="supported-strip">
        <div><span className="micro-label">BUILT FOR THE HANDOFF</span><h3>React + Vite + Express <ArrowRight size={19} /> Render</h3></div>
        <p>Eight focused checks. Five deterministic repairs. One honest readiness verdict.</p>
      </section>
    </div>
  );
}

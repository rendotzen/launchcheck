import {
  ArrowRight,
  Check,
  FileDiff,
  FolderGit2,
  GitMerge,
  Lightbulb,
  Play,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";

interface Props {
  onTryApp: () => void;
  onConnect: () => void;
  loading: boolean;
}

const steps = [
  {
    number: "01",
    title: "Map the project",
    copy: "Read the source, architecture, documentation drift, and open scan findings — then keep watching connected folders and repos as they change.",
    icon: ScanSearch,
  },
  {
    number: "02",
    title: "Brainstorm and propose",
    copy: "Interview the user, capture intent, and turn it into an approval-bound proposal with scope, tasks, acceptance criteria, and a fingerprint.",
    icon: Lightbulb,
  },
  {
    number: "03",
    title: "Execute and verify",
    copy: "Apply approved deterministic fixes in memory, re-scan the bundle, and record exactly what static verification did — and did not — prove.",
    icon: FileDiff,
  },
  {
    number: "04",
    title: "Merge and archive",
    copy: "Track what is ready to integrate, close verified changes into the archive, and compare detailed analytics across every connected project.",
    icon: GitMerge,
  },
];

const previewCircles = [
  { label: "Findings", count: 5, tone: "is-warning" },
  { label: "Drift", count: 3, tone: "is-warning" },
  { label: "Brainstorm", count: 2, tone: "is-info" },
  { label: "Proposals", count: 3, tone: "is-warning" },
  { label: "Merge", count: 1, tone: "is-info" },
  { label: "Archived", count: 2, tone: "is-success" },
];

export default function Landing({ onTryApp, onConnect, loading }: Props) {
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> OpenSpec command center for real codebases</div>
          <h1>Every change.<br /><span>One clear screen.</span></h1>
          <p className="hero-lead">Spec Screen maps your codebase, turns open work into brainstorm runs and proposals, and carries every change through execute, verify, drift, merge, and archive on one live board.</p>
          <div className="hero-actions">
            <button className="btn btn-primary btn-large" onClick={onTryApp} disabled={loading}>
              {loading ? <span className="spinner" /> : <Play size={18} fill="currentColor" />}
              {loading ? "Opening workspace…" : "Try app"}
              {!loading && <ArrowRight size={18} />}
            </button>
            <button className="btn btn-secondary btn-large" onClick={onConnect} disabled={loading}><FolderGit2 size={18} /> Connect a project</button>
          </div>
          <div className="hero-notes">
            <span><Sparkles size={16} /> Tasklight demo included</span>
            <span><Workflow size={16} /> Full OpenSpec workflow board</span>
            <span><ShieldCheck size={16} /> Evidence stays attached</span>
          </div>
        </div>

        <div className="hero-stage" aria-label="Preview of the Spec Screen workspace">
          <div className="stage-glow stage-glow-one" />
          <div className="stage-glow stage-glow-two" />
          <div className="launch-card spec-preview">
            <div className="launch-card-head">
              <div>
                <div className="micro-label">PROJECT COMMAND CENTER</div>
                <div className="launch-name">tasklight <span>/ live workspace</span></div>
              </div>
              <div className="window-dots"><i /><i /><i /></div>
            </div>

            <div className="launch-verdict-row">
              <div className="spec-score"><span>41</span><small>/100</small></div>
              <div>
                <div className="status-chip status-warning"><span /> OPEN WORK</div>
                <p>No single verdict hides what is actually pending across the project.</p>
              </div>
            </div>

            <div className="preview-circles" aria-label="Open work summary">
              {previewCircles.map((circle) => (
                <div className={`preview-circle ${circle.tone}`} key={circle.label}>
                  <strong>{circle.count}</strong>
                  <span>{circle.label}</span>
                </div>
              ))}
            </div>

            <div className="preview-board" aria-label="Kanban workflow preview">
              <div className="preview-column"><span>BRAINSTORM</span><i style={{ width: "82%" }} /><i style={{ width: "64%" }} /></div>
              <div className="preview-column"><span>PROPOSE</span><i style={{ width: "70%" }} /><i style={{ width: "86%" }} /></div>
              <div className="preview-column"><span>EXECUTE</span><i style={{ width: "78%" }} /><i style={{ width: "56%" }} /></div>
              <div className="preview-column"><span>VERIFY</span><i style={{ width: "72%" }} /><i style={{ width: "60%" }} /></div>
              <div className="preview-column"><span>DRIFT</span><i style={{ width: "68%" }} /><i style={{ width: "58%" }} /></div>
              <div className="preview-column"><span>ARCHIVED</span><i style={{ width: "66%" }} /><i style={{ width: "74%" }} /></div>
            </div>

            <div className="launch-card-foot">
              <span><Check size={14} /> Architecture, board, and evidence together</span>
              <span className="mock-action">Open workspace <ArrowRight size={14} /></span>
            </div>
          </div>
          <div className="floating-note note-one"><Check size={15} /> Live watching</div>
          <div className="floating-note note-two"><Lightbulb size={15} /> Brainstorm → Archive</div>
        </div>
      </section>

      <section className="how-section" id="how">
        <div className="section-intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> One workflow, six clear stages</div>
          <h2>Stop hiding pending work<br />behind one score.</h2>
          <p>Spec Screen separates findings, drift, brainstorm runs, proposals, verification, merge readiness, and archived changes — then keeps every action attached to real project evidence.</p>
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
        <div><span className="micro-label">OPENSPEC BOARD</span><h3>Brainstorm <ArrowRight size={19} /> Propose <ArrowRight size={19} /> Execute <ArrowRight size={19} /> Verify <ArrowRight size={19} /> Drift <ArrowRight size={19} /> Archived</h3></div>
        <p>Try the included Tasklight demo, then connect a live folder, GitHub repository, or uploaded project.</p>
      </section>
    </div>
  );
}

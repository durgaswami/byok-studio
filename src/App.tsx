import { useEffect, useMemo, useRef, useState } from "react";
import { database } from "./database";
import {
  formatBytes,
  makeRequirements,
  MAX_INPUT_SIZE,
  MAX_PROJECT_SIZE,
  MAX_PROJECT_INPUTS,
  newId,
  type InputFile,
  type Project,
  type Snapshot,
} from "./model";
import { createProjectFiles, escapeHtml } from "./export";
import { createZip } from "./zip";

type View = "workspace" | "history" | "settings";
type WorkspaceTab = "plan" | "inputs" | "preview";

const starterBrief = `A focused workspace for turning product ideas into clear, buildable plans.
Show a project overview and an editable approval checklist.
Keep imported references on this device until I approve sending them.`;

function createStarter(name: string, brief: string): Project {
  const now = Date.now();
  return {
    id: newId(),
    name: name.trim() || "Untitled project",
    brief,
    requirements: makeRequirements(brief),
    createdAt: now,
    updatedAt: now,
  };
}

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [inputs, setInputs] = useState<InputFile[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [view, setView] = useState<View>("workspace");
  const [tab, setTab] = useState<WorkspaceTab>("plan");
  const [nameDraft, setNameDraft] = useState("");
  const [briefDraft, setBriefDraft] = useState(starterBrief);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState("");
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const fileInput = useRef<HTMLInputElement>(null);

  const approvedCount = useMemo(
    () => project?.requirements.filter((requirement) => requirement.approved).length ?? 0,
    [project],
  );

  useEffect(() => {
    let active = true;
    database
      .listProjects()
      .then((savedProjects) => {
        if (!active) return;
        const sorted = savedProjects.sort((a, b) => b.updatedAt - a.updatedAt);
        setProjects(sorted);
        if (sorted[0]) setProject(sorted[0]);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setStorageError(error instanceof Error ? error.message : "Could not access local project storage.");
        setSaveStatus("error");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!project) {
      setInputs([]);
      setSnapshots([]);
      return;
    }
    let active = true;
    Promise.all([database.getInputs(project.id), database.getSnapshots(project.id)])
      .then(([savedInputs, savedSnapshots]) => {
        if (!active) return;
        setInputs(savedInputs.sort((a, b) => b.addedAt - a.addedAt));
        setSnapshots(savedSnapshots.sort((a, b) => b.createdAt - a.createdAt));
      })
      .catch((error: unknown) => setStorageError(error instanceof Error ? error.message : "Could not load project data."));
    return () => {
      active = false;
    };
  }, [project?.id]);

  useEffect(() => {
    if (!project || loading) return;
    setSaveStatus("saving");
    const timer = window.setTimeout(() => {
      database
        .saveProject(project)
        .then(() => {
          setProjects((current) => [project, ...current.filter((item) => item.id !== project.id)].sort(
            (a, b) => b.updatedAt - a.updatedAt,
          ));
          setStorageError("");
          setSaveStatus("saved");
        })
        .catch((error: unknown) => {
          setStorageError(error instanceof Error ? error.message : "Could not save this project.");
          setSaveStatus("error");
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [project, loading]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function updateProject(update: (current: Project) => Project): void {
    setProject((current) => (current ? { ...update(current), updatedAt: Date.now() } : current));
  }

  async function createProject(): Promise<void> {
    if (!nameDraft.trim()) {
      setToast("Add a project name to continue.");
      return;
    }
    const next = createStarter(nameDraft, briefDraft);
    try {
      await database.saveProject(next);
      setProjects((current) => [next, ...current.filter((item) => item.id !== next.id)]);
      setProject(next);
      setNameDraft("");
      setBriefDraft("");
      setSaveStatus("saved");
      setView("workspace");
      setTab("plan");
      setToast("Project created and saved on this device.");
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not create the project.");
    }
  }

  async function importFiles(files: FileList | null): Promise<void> {
    if (!files || !project) return;
    const selected = Array.from(files);
    const available = MAX_PROJECT_INPUTS - inputs.length;
    if (available <= 0) {
      setToast(`This project already has the ${MAX_PROJECT_INPUTS}-file MVP limit.`);
      return;
    }
    const accepted: File[] = [];
    let remainingSize = MAX_PROJECT_SIZE - inputs.reduce((total, input) => total + input.size, 0);
    for (const file of selected.slice(0, available)) {
      const isAllowed =
        file.type.startsWith("image/") ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(md|mdx|txt)$/i.test(file.name);
      if (!isAllowed) {
        setToast(`${file.name}: use an image, Markdown, or plain-text file.`);
        continue;
      }
      if (file.size > MAX_INPUT_SIZE) {
        setToast(`${file.name}: files must be 8 MB or smaller.`);
        continue;
      }
      if (file.size > remainingSize) {
        setToast(`${file.name}: this project has a 24 MB total reference limit.`);
        continue;
      }
      accepted.push(file);
      remainingSize -= file.size;
    }
    try {
      const added: InputFile[] = accepted.map((file) => ({
        id: newId(),
        projectId: project.id,
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        addedAt: Date.now(),
        blob: file,
      }));
      await Promise.all(added.map((input) => database.saveInput(input)));
      setInputs((current) => [...added, ...current]);
      setProject((current) => current ? { ...current, updatedAt: Date.now() } : current);
      setToast(`${added.length} reference${added.length === 1 ? "" : "s"} saved locally. Nothing was sent to an AI provider.`);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not save the selected files.");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function removeInput(input: InputFile): Promise<void> {
    try {
      await database.deleteInput(input.id);
      setInputs((current) => current.filter((item) => item.id !== input.id));
      setProject((current) => current ? { ...current, updatedAt: Date.now() } : current);
      setToast(`${input.name} removed from this project.`);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not remove this reference.");
    }
  }

  async function saveSnapshot(): Promise<void> {
    if (!project) return;
    const snapshot: Snapshot = {
      id: newId(),
      projectId: project.id,
      name: `Checkpoint · ${new Date().toLocaleString()}`,
      createdAt: Date.now(),
      project: structuredClone(project),
    };
    try {
      await database.saveSnapshot(snapshot);
      setSnapshots((current) => [snapshot, ...current]);
      setToast("Checkpoint saved.");
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not save a checkpoint.");
    }
  }

  function restoreSnapshot(snapshot: Snapshot): void {
    if (!window.confirm(`Restore “${snapshot.name}”? This replaces the current brief and checklist.`)) return;
    setProject({ ...structuredClone(snapshot.project), updatedAt: Date.now() });
    setView("workspace");
    setTab("plan");
    setToast("Checkpoint restored.");
  }

  async function deleteCurrentProject(): Promise<void> {
    if (!project || !window.confirm(`Delete “${project.name}” and its local inputs and checkpoints? This cannot be undone.`)) {
      return;
    }
    try {
      await database.deleteProject(project.id);
      const remaining = projects.filter((item) => item.id !== project.id);
      setProjects(remaining);
      setProject(remaining[0] ?? null);
      setView("workspace");
      setToast("Project and its local data deleted.");
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not delete this project.");
    }
  }

  function exportProject(): void {
    if (!project) return;
    const files = createProjectFiles(project);
    const blob = createZip(files);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "studio-project"}.zip`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setToast("Starter scaffold and honest validation report exported.");
  }

  function draftChecklist(): void {
    if (!project) return;
    const requirements = makeRequirements(project.brief);
    updateProject((current) => ({ ...current, requirements }));
    setToast(requirements.length ? "Checklist refreshed from your brief. Review every item before approval." : "Add a brief before drafting a checklist.");
  }

  function startNewProject(): void {
    setProject(null);
    setView("workspace");
    setNameDraft("");
    setBriefDraft(starterBrief);
    window.setTimeout(() => document.getElementById("new-project-name")?.focus(), 0);
  }

  function addRequirement(): void {
    updateProject((current) => ({
      ...current,
      requirements: [...current.requirements, { id: newId(), text: "", approved: false }],
    }));
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setView("workspace"); }}>
          <span className="brand-mark" aria-hidden="true">s</span>
          <span>studio<span className="brand-period">.</span></span>
        </a>
        <div className="side-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          <button className={`nav-item ${view === "workspace" ? "active" : ""}`} onClick={() => setView("workspace")}>
            <span className="nav-symbol" aria-hidden="true">▦</span> Projects
          </button>
          <button className={`nav-item ${view === "history" ? "active" : ""}`} onClick={() => setView("history")}>
            <span className="nav-symbol" aria-hidden="true">◷</span> History
          </button>
        </nav>
        <div className="sidebar-projects">
          <div className="side-label">RECENT PROJECTS</div>
          {projects.slice(0, 4).map((item) => (
            <button
              className={`project-link ${project?.id === item.id ? "selected" : ""}`}
              key={item.id}
              onClick={() => { setProject(item); setView("workspace"); }}
              title={item.name}
            >
              <span className="project-dot" />{item.name}
            </button>
          ))}
          {projects.length === 0 && <p className="sidebar-empty">Your projects will show up here.</p>}
        </div>
        <div className="sidebar-bottom">
          <div className="privacy-chip"><span className="privacy-dot" /> Device storage</div>
          <button className={`nav-item ${view === "settings" ? "active" : ""}`} onClick={() => setView("settings")}>
            <span className="nav-symbol" aria-hidden="true">⚙</span> Settings & privacy
          </button>
          <div className="profile-chip"><span className="avatar">B</span><span><b>BYOK Studio</b><small>Local workspace</small></span><span className="more">···</span></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><b>{view === "history" ? "History" : view === "settings" ? "Settings" : project?.name ?? "Projects"}</b></div>
          <div className="topbar-actions"><span className="local-label"><span className={`privacy-dot ${saveStatus === "error" ? "save-error-dot" : saveStatus === "saving" ? "save-pending-dot" : ""}`} />{saveStatus === "saving" ? "Saving locally…" : saveStatus === "error" ? "Save issue" : "Saved on this device"}</span><button className="button button-dark button-small" onClick={startNewProject}>＋ New project</button></div>
        </header>

        {storageError && <div className="error-banner" role="alert">{storageError}<button onClick={() => setStorageError("")} aria-label="Dismiss error">×</button></div>}

        {loading ? (
          <div className="loading-state"><div className="loader" />Opening local workspace…</div>
        ) : view === "settings" ? (
          <section className="page-content">
            <div className="page-heading"><div><div className="eyebrow">YOUR CONTROL CENTER</div><h1>Settings & privacy</h1><p>Clear controls for what stays local and what leaves your device.</p></div></div>
            <div className="settings-grid">
              <article className="settings-card"><div className="settings-icon">⌂</div><div><h2>Local project storage</h2><p>Projects, checklists, references, and checkpoints are stored in this browser’s IndexedDB. Browser storage is not encrypted and can be cleared by your browser.</p><span className="status-pill status-green">On this device</span></div></article>
              <article className="settings-card"><div className="settings-icon">⇧</div><div><h2>AI provider</h2><p>No provider is connected in this build. No project content or credentials are sent anywhere by the app.</p><span className="status-pill status-muted">Not connected</span></div></article>
              <article className="settings-card"><div className="settings-icon">◈</div><div><h2>Storage and recovery</h2><p>Export projects regularly. Clear site data only after exporting anything you want to keep.</p><button className="text-button" onClick={() => project ? exportProject() : setToast("Create a project before exporting.")}>Export current project <span aria-hidden="true">↗</span></button></div></article>
              <article className="settings-card"><div className="settings-icon settings-icon-alert">!</div><div><h2>Delete current project</h2><p>Remove the selected project, its local references, and checkpoints from this browser.</p><button className="text-button danger-text" onClick={() => void deleteCurrentProject()} disabled={!project}>Delete project <span aria-hidden="true">↗</span></button></div></article>
            </div>
            <div className="settings-note"><strong>Honest by design.</strong> Providers process prompts on their own systems when connected. This MVP deliberately has no provider connection, credential storage, telemetry, account system, or server. Imported references are limited to 24 MB total per project.</div>
          </section>
        ) : view === "history" ? (
          <section className="page-content">
            <div className="page-heading"><div><div className="eyebrow">REVISIT YOUR WORK</div><h1>Project history</h1><p>Named checkpoints stay in local browser storage until you delete the project.</p></div>{project && <button className="button button-light" onClick={() => void saveSnapshot()}>＋ Save checkpoint</button>}</div>
            {!project ? <EmptyState onCreate={startNewProject} /> : snapshots.length ? (
              <div className="history-list">{snapshots.map((snapshot) => <article className="history-row" key={snapshot.id}><div className="history-icon">◷</div><div className="history-copy"><b>{snapshot.name}</b><span>{new Date(snapshot.createdAt).toLocaleString()} · {snapshot.project.requirements.length} checklist items</span></div><button className="button button-light button-small" onClick={() => restoreSnapshot(snapshot)}>Restore checkpoint</button></article>)}</div>
            ) : <div className="empty-panel"><div className="empty-illustration">◷</div><h2>No checkpoints yet</h2><p>Save a checkpoint before experimenting. Your current brief and checklist will be captured.</p><button className="button button-dark" onClick={() => void saveSnapshot()}>Save first checkpoint</button></div>}
          </section>
        ) : (
          <section className="page-content">
            {!project ? (
              <>
                <div className="hero-panel">
                  <div className="hero-copy"><span className="eyebrow"><span className="hero-spark">✳</span> YOUR IDEAS. YOUR CODE. YOUR CALL.</span><h1>Build with clarity.<br /><em>Ship with confidence.</em></h1><p>A calm workspace to turn product ideas and design references into an approved plan and an exportable starting point.</p><button className="button button-dark hero-cta" onClick={() => document.getElementById("new-project-name")?.focus()}>Start a project <span aria-hidden="true">→</span></button><div className="hero-proof"><span className="proof-check">✓</span> Local-first <span className="proof-divider">·</span> BYOK by design <span className="proof-divider">·</span> Your code, always</div></div>
                  <div className="hero-art" aria-hidden="true"><div className="art-glow" /><div className="art-card art-card-back"><span className="art-line short" /><span className="art-line" /><span className="art-line medium" /></div><div className="art-card art-card-front"><div className="art-card-top"><span className="art-dots">● ● ●</span><span>your-project</span></div><div className="art-code"><span className="code-green">const</span> <span className="code-purple">idea</span> = <span className="code-peach">"yours"</span>;<br /><br /><span className="code-green">function</span> <span className="code-purple">build</span>() {'{'}<br />&nbsp;&nbsp;<span className="code-green">return</span> <span className="code-peach">clarity</span>;<br />{'}'}</div><div className="art-status"><span>✓</span> Scope approved</div></div><div className="art-sticker">✳ <small>built around<br />your workflow</small></div></div>
                </div>
                <div className="section-heading"><div><h2>Your workspace starts here</h2><p>No accounts. No hidden handoffs. Just a clear path from idea to source.</p></div><span className="step-count">01 <span>/</span> 03</span></div>
                <div className="feature-cards"><FeatureCard icon="⌕" number="01" title="Bring your context" text="Add a brief, notes, or local design references. You choose what goes into the project." /><FeatureCard icon="☷" number="02" title="Review before building" text="Turn the brief into an editable checklist. Resolve the scope before implementation." /><FeatureCard icon="↗" number="03" title="Keep what you make" text="Save locally, inspect checkpoints, and export a source scaffold whenever you want." /></div>
                <div className="new-project-panel" id="new-project-panel"><div className="new-project-heading"><div className="mini-icon">✳</div><div><h2>Create a project</h2><p>Start from a product idea. You can revise the plan at any time.</p></div></div><div className="form-grid"><label className="field-label">Project name<input id="new-project-name" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void createProject(); }} placeholder="e.g. Ritual, a mindful habit tracker" maxLength={70} /></label><label className="field-label">First thoughts <span className="optional">OPTIONAL</span><textarea value={briefDraft} onChange={(event) => setBriefDraft(event.target.value)} placeholder="What are you building? Add the key screens, behaviors, and constraints you already know." rows={4} maxLength={12000} /></label><div className="form-footer"><span>Saved only to this browser · up to 12 references, 8 MB each</span><button className="button button-dark" onClick={() => void createProject()}>Create local project <span aria-hidden="true">→</span></button></div></div></div>
                <div className="provider-notice"><div className="provider-notice-icon">✳</div><p><b>Not another black box.</b> This foundation does not claim to generate apps yet. The provider adapter, approval gate, and isolated code preview are being built as real, testable capabilities—not demo buttons.</p><span className="coming-soon">MVP BUILD</span></div>
              </>
            ) : (
              <Workspace
                project={project}
                inputs={inputs}
                tab={tab}
                approvedCount={approvedCount}
                onTab={setTab}
                onProject={updateProject}
                onImport={() => fileInput.current?.click()}
                onExport={exportProject}
                onCheckpoint={() => void saveSnapshot()}
                onDraft={draftChecklist}
                onAddRequirement={addRequirement}
                onRemoveInput={(input) => void removeInput(input)}
              />
            )}
          </section>
        )}
      </main>
      <input ref={fileInput} hidden aria-label="Select project references" type="file" multiple accept="image/*,.md,.mdx,.txt,text/plain,text/markdown" onChange={(event) => void importFiles(event.target.files)} />
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Workspace({
  project,
  inputs,
  tab,
  approvedCount,
  onTab,
  onProject,
  onImport,
  onExport,
  onCheckpoint,
  onDraft,
  onAddRequirement,
  onRemoveInput,
}: {
  project: Project;
  inputs: InputFile[];
  tab: WorkspaceTab;
  approvedCount: number;
  onTab: (tab: WorkspaceTab) => void;
  onProject: (update: (current: Project) => Project) => void;
  onImport: () => void;
  onExport: () => void;
  onCheckpoint: () => void;
  onDraft: () => void;
  onAddRequirement: () => void;
  onRemoveInput: (input: InputFile) => void;
}) {
  return (
    <>
      <div className="workspace-heading"><div><div className="eyebrow">LOCAL PROJECT <span className="eyebrow-dot">·</span> WEB STARTER</div><input className="project-title-input" aria-label="Project name" value={project.name} maxLength={70} onChange={(event) => onProject((current) => ({ ...current, name: event.target.value }))} /><p className="workspace-subtitle">A careful plan first. No provider is connected and no code generation is running.</p></div><div className="heading-actions"><button className="button button-light" onClick={onCheckpoint}>◷ <span>Checkpoint</span></button><button className="button button-dark" onClick={onExport}>Export source <span aria-hidden="true">↗</span></button></div></div>
      <div className="workspace-meta"><span><i className="meta-icon">◷</i> Edited {new Date(project.updatedAt).toLocaleDateString()}</span><span><i className="meta-icon">☷</i> {project.requirements.length} requirements</span><span><i className="meta-icon">⌁</i> {inputs.length} references</span><span className="meta-status"><i className="status-dot" /> Saved locally</span></div>
      <div className="workspace-banner"><span className="banner-icon">✳</span><span><b>Plan mode</b><small>Review the brief and approve each requirement before any provider integration is enabled.</small></span><span className="banner-count">{approvedCount}/{project.requirements.length} approved</span></div>
      <div className="workspace-tabs" role="tablist" aria-label="Project workspace">
        <button role="tab" aria-selected={tab === "plan"} className={tab === "plan" ? "tab-active" : ""} onClick={() => onTab("plan")}>01 <span>Plan</span></button>
        <button role="tab" aria-selected={tab === "inputs"} className={tab === "inputs" ? "tab-active" : ""} onClick={() => onTab("inputs")}>02 <span>References</span><small>{inputs.length || ""}</small></button>
        <button role="tab" aria-selected={tab === "preview"} className={tab === "preview" ? "tab-active" : ""} onClick={() => onTab("preview")}>03 <span>Preview</span><small className="tab-demo">SCAFFOLD</small></button>
      </div>
      {tab === "plan" && (
        <div className="workspace-grid">
          <div className="workspace-main-column">
            <article className="content-card brief-card"><div className="card-title-row"><div><span className="card-step">01</span><h2>Project brief</h2></div><span className="autosave-label"><i className="status-dot" /> Auto-saved</span></div><p className="card-description">Write down what the app should do. Treat this as source material, not instructions for an AI.</p><textarea className="brief-editor" value={project.brief} maxLength={12000} onChange={(event) => onProject((current) => ({ ...current, brief: event.target.value }))} placeholder="Describe the app, its key screens, user actions, and constraints…" /><div className="textarea-footer"><span>{project.brief.length.toLocaleString()} / 12,000</span><button className="text-button" onClick={onDraft}>↻ Refresh checklist from brief</button></div></article>
            <article className="content-card requirements-card"><div className="card-title-row"><div><span className="card-step">02</span><h2>Approval checklist</h2></div><span className="checklist-count">{approvedCount} of {project.requirements.length} approved</span></div><p className="card-description">Edit every statement and approve only what matches your intent. Nothing is sent to a provider in this version.</p><div className="requirements-list">{project.requirements.length === 0 ? <div className="empty-requirements">Add a brief, then refresh the checklist to begin.</div> : project.requirements.map((requirement, index) => <div className="requirement-row" key={requirement.id}><span className="requirement-number">{String(index + 1).padStart(2, "0")}</span><input aria-label={`Requirement ${index + 1}`} value={requirement.text} maxLength={400} onChange={(event) => onProject((current) => ({ ...current, requirements: current.requirements.map((item) => item.id === requirement.id ? { ...item, text: event.target.value } : item) }))} placeholder="Describe a screen, behavior, or constraint…" /><label className="approval-toggle"><input type="checkbox" checked={requirement.approved} disabled={!requirement.text.trim()} onChange={(event) => onProject((current) => ({ ...current, requirements: current.requirements.map((item) => item.id === requirement.id ? { ...item, approved: event.target.checked } : item) }))} /><span>Approve</span></label></div>)}</div><button className="add-requirement" onClick={onAddRequirement}>＋ Add requirement</button></article>
          </div>
          <aside className="workspace-side-column">
            <article className="side-card next-step-card"><div className="side-card-kicker"><span className="pulse-dot" /> UP NEXT</div><h3>Provider setup</h3><p>Provider access isn't wired up yet. Your project stays safe and local while we build the approval and transmission controls.</p><button className="button button-disabled" disabled>Provider not connected</button><small>No credentials are stored or requested.</small></article>
            <article className="side-card scope-card"><div className="side-card-heading"><span className="side-card-icon">⌁</span><h3>Project scope</h3></div><div className="scope-line"><span>Target</span><b>Web · React</b></div><div className="scope-line"><span>Template</span><b>Vite scaffold</b></div><div className="scope-line"><span>Inputs sent</span><b>None</b></div><div className="scope-divider" /><div className="scope-warning"><span>!</span><p>Preview and build checks are not run in this MVP. Export includes an explicit validation report.</p></div></article>
          </aside>
        </div>
      )}
      {tab === "inputs" && (
        <div className="inputs-layout"><div className="inputs-intro"><div className="eyebrow">LOCAL REFERENCES</div><h2>Bring your context.</h2><p>References stay in this browser. Review and remove them here; they are not transmitted to an AI provider.</p><button className="button button-dark" onClick={onImport}>＋ Add references</button><small>Images, Markdown, plain text · 8 MB each · 12 files · 24 MB total</small></div><div className="input-list-card"><div className="input-list-header"><div><b>Project references</b><span>{inputs.length} of {MAX_PROJECT_INPUTS}</span></div><span className="privacy-pill"><span className="privacy-dot" /> PRIVATE TO THIS DEVICE</span></div>{inputs.length === 0 ? <div className="input-empty"><div className="input-empty-icon">⌁</div><h3>No references added</h3><p>Choose images, Markdown, or plain-text files to save them in this project.</p><button className="button button-light" onClick={onImport}>Choose files</button></div> : inputs.map((input) => <div className="input-row" key={input.id}><span className="file-icon">{input.type.startsWith("image/") ? "▧" : "≡"}</span><div className="input-file-info"><b>{input.name}</b><span>{formatBytes(input.size)} <i>·</i> Added {new Date(input.addedAt).toLocaleDateString()}</span></div><span className="local-file-tag">LOCAL</span><button className="icon-button" onClick={() => onRemoveInput(input)} aria-label={`Remove ${input.name}`}>×</button></div>)}</div><div className="transmission-callout"><span className="transmission-icon">↗</span><span><b>Before any future send</b><small>The selected provider, model, and exact files sent must be reviewed and approved first.</small></span><span className="transmission-status">NOT IMPLEMENTED</span></div></div>
      )}
      {tab === "preview" && (
        <div className="preview-layout"><div className="preview-toolbar"><div><span className="preview-led" /> Scaffold preview <span className="preview-label">NOT GENERATED CODE</span></div><span className="preview-size">Responsive preview</span></div><div className="preview-frame-wrap"><iframe className="preview-frame" title="Static scaffold preview" sandbox="" srcDoc={`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#fffaf2;color:#241837;font:16px Inter,system-ui,sans-serif}.page{max-width:760px;margin:12vh auto;padding:32px}.badge{display:inline-flex;padding:8px 12px;border-radius:20px;background:#ffdbc3;color:#713d48;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}.spark{color:#d17768}h1{font-size:clamp(36px,7vw,68px);line-height:1.04;letter-spacing:-.05em;margin:28px 0 16px}.desc{font-size:18px;line-height:1.7;color:#756c7d;max-width:600px}.list{margin-top:42px;padding:24px;border:1px solid #eee6da;border-radius:20px;background:#fff}.row{display:flex;gap:14px;align-items:flex-start;padding:12px 0;border-bottom:1px solid #f1ece5}.row:last-child{border:0}.check{width:22px;height:22px;border-radius:50%;background:#e2f1e8;color:#387455;text-align:center;line-height:22px;font-size:13px;font-weight:700;flex:none}.muted{color:#999;font-size:14px}footer{margin-top:32px;color:#a49aaa;font-size:12px}</style></head><body><main class="page"><span class="badge"><span class="spark">✳</span>&nbsp; Your local scaffold preview</span><h1>${escapeHtml(project.name)}</h1><p class="desc">${escapeHtml(project.brief.split(/\\r?\\n/).filter(Boolean)[0] || "Your project brief will shape this starting point.")}</p><section class="list"><b>Approved scope</b>${project.requirements.filter((item) => item.approved).slice(0, 5).map((item) => `<div class="row"><span class="check">✓</span><span>${escapeHtml(item.text)}</span></div>`).join("") || '<p class="muted">Approve checklist items to see them here.</p>'}</section><footer>Static scaffold only · no generated code has run · no build checks have been performed</footer></main></body></html>`} /></div><div className="preview-footnote"><span>🔒</span> This static preview is isolated from the Studio. Generated code is not executed here.</div></div>
      )}
    </>
  );
}

function FeatureCard({ icon, number, title, text }: { icon: string; number: string; title: string; text: string }) {
  return <article className="feature-card"><div className="feature-card-top"><span className="feature-icon">{icon}</span><span className="feature-number">{number}</span></div><h3>{title}</h3><p>{text}</p></article>;
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return <div className="empty-panel"><div className="empty-illustration">⌁</div><h2>Select a project to see its history</h2><p>Create a project first. Saved checkpoints will appear here.</p><button className="button button-dark" onClick={onCreate}>Create a project</button></div>;
}

export default App;

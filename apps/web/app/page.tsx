"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  Copy,
  FlaskConical,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Archive,
  Pencil,
  Rocket,
} from "lucide-react";
import { Agent, AgentConfig, api, blankAgent, configOf } from "@/lib/agents";
import { SpeechCheck } from "@/components/speech-check";
import { AgentEditor } from "@/components/agent-editor";
import { TemplateSection } from "@/components/template-section";
type View = "agents" | "templates" | "setup";

export default function Home() {
  const [view, setView] = useState<View>("agents");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [editor, setEditor] = useState<{
    config: AgentConfig;
    id?: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setAgents(await api<Agent[]>("/agents"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<Agent[]>("/agents", { signal: controller.signal })
      .then(setAgents)
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  function create(config = blankAgent) {
    setEditor({ config: structuredClone(config) });
  }
  async function action(
    agent: Agent,
    kind: "duplicate" | "published" | "archived",
  ) {
    setBusy(agent.id);
    setError("");
    try {
      if (kind === "duplicate") {
        const copy = await api<Agent>(`/agents/${agent.id}/duplicate`, {
          method: "POST",
        });
        setAgents((items) => [copy, ...items]);
        setEditor({ config: configOf(copy), id: copy.id });
        setNotice("A new draft is ready to edit.");
      } else {
        const updated = await api<Agent>(`/agents/${agent.id}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status: kind }),
        });
        setAgents((items) =>
          items.map((item) => (item.id === updated.id ? updated : item)),
        );
        setNotice(
          kind === "published"
            ? "Configuration published. Live interviews will be available in a future milestone."
            : "Agent archived.",
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const active = agents.filter((a) => a.status !== "archived");
  const visible = agents.filter(
    (a) =>
      (filter === "all" ? a.status !== "archived" : a.status === filter) &&
      `${a.name} ${a.role} ${a.tech_stack.join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand" aria-label="Vouch home">
          <span className="brand-symbol">
            <AudioLines size={25} />
          </span>
          vouch<span className="brand-dot">.</span>
        </Link>
        <div className="workspace">
          <span className="workspace-avatar">V</span>
          <div>
            <strong>My workspace</strong>
            <small>Local development</small>
          </div>
          <Settings2 size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          <Link href="/interview" className="nav-item">
            <AudioLines size={18} />
            Live interview<span className="nav-count">NEW</span>
          </Link>
          <button
            className={view === "agents" ? "nav-item selected" : "nav-item"}
            onClick={() => setView("agents")}
          >
            <AudioLines size={18} />
            Interviewer agents<span className="nav-count">{active.length}</span>
          </button>
          <button
            className={view === "templates" ? "nav-item selected" : "nav-item"}
            onClick={() => setView("templates")}
          >
            <LayoutGrid size={18} />
            Templates
          </button>
          <button
            className={view === "setup" ? "nav-item selected" : "nav-item"}
            onClick={() => setView("setup")}
          >
            <Settings2 size={18} />
            Project setup
          </button>
        </nav>
        <div className="sidebar-note">
          <span className="tiny-wave">
            <AudioLines size={22} />
          </span>
          <strong>
            Better conversations.
            <br />
            Clearer signals.
          </strong>
          <p>Build interviews that bring out what candidates can do.</p>
          <button onClick={() => setView("templates")}>
            Explore templates <ArrowRight size={14} />
          </button>
        </div>
        <div className="sidebar-bottom">
          <span className="user-avatar">Y</span>
          <div>
            <strong>Your workspace</strong>
            <small>Development preview</small>
          </div>
          <FlaskConical size={16} />
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            Workspace <ChevronRight size={14} />
            <span>
              {view === "agents"
                ? "Interviewer agents"
                : view === "templates"
                  ? "Templates"
                  : "Project setup"}
            </span>
          </div>
          <button className="help-button" onClick={() => setView("setup")}>
            <CircleHelp size={16} />
            Setup guide
          </button>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span /> THE INTERVIEW STARTS HERE
              </div>
              <h1>
                {view === "agents"
                  ? "Your next great interviewer."
                  : view === "templates"
                    ? "A thoughtful starting point."
                    : "Built for a real conversation."}
              </h1>
              <p>
                {view === "agents"
                  ? "Create agents that ask the right questions. Evaluate what matters to you."
                  : view === "templates"
                    ? "Start with a template, then make the interview your own."
                    : "The foundation is ready. Here’s what works and what comes next."}
              </p>
            </div>
            <button className="button primary" onClick={() => create()}>
              <Plus size={17} />
              Create agent
            </button>
          </div>
          {error && (
            <div className="alert error" role="alert">
              <span>{error}</span>
              <button onClick={() => void reload()}>Retry</button>
            </div>
          )}
          {notice && (
            <div className="alert success" role="status">
              <CheckCircle2 size={17} />
              {notice}
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {view === "agents" && (
            <>
              <section className="intro-banner">
                <div>
                  <span className="pill">
                    <Sparkles size={12} /> YOUR INTERVIEW, YOUR WAY
                  </span>
                  <h2>
                    A role. A voice.
                    <br />A better way to interview.
                  </h2>
                  <p>
                    Bring your own instructions, choose the skills that matter,
                    <br className="desktop-break" /> and give every candidate a
                    thoughtful conversation.
                  </p>
                  <button
                    className="text-link"
                    onClick={() => setView("templates")}
                  >
                    Find your starting point <ArrowRight size={16} />
                  </button>
                </div>
                <div className="voice-art" aria-hidden="true">
                  <div className="orbit orbit-one" />
                  <div className="orbit orbit-two" />
                  <span className="art-tag tag-top">
                    <Code2 size={14} />
                    Built for your role
                  </span>
                  <div className="wave-circle">
                    {[14, 27, 43, 65, 36, 76, 54, 29, 46, 20, 12].map(
                      (height, i) => (
                        <i key={i} style={{ height }} />
                      ),
                    )}
                  </div>
                  <span className="art-tag tag-bottom">
                    <ShieldCheck size={14} />
                    Evaluate with intention
                  </span>
                </div>
              </section>
              <section className="stats" aria-label="Agent statistics">
                <div>
                  <span className="stat-icon">
                    <AudioLines size={20} />
                  </span>
                  <div>
                    <small>Total agents</small>
                    <strong>{active.length}</strong>
                  </div>
                </div>
                <div>
                  <span className="stat-icon green">
                    <CheckCircle2 size={20} />
                  </span>
                  <div>
                    <small>Published configurations</small>
                    <strong>
                      {agents.filter((a) => a.status === "published").length}
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="stat-icon amber">
                    <Pencil size={20} />
                  </span>
                  <div>
                    <small>Drafts in progress</small>
                    <strong>
                      {agents.filter((a) => a.status === "draft").length}
                    </strong>
                  </div>
                </div>
              </section>
              <section className="agents-section">
                <div className="section-heading">
                  <h2>
                    Interviewer agents <span>{active.length}</span>
                  </h2>
                  <div className="list-controls">
                    <label className="search">
                      <Search size={15} />
                      <input
                        aria-label="Search agents"
                        placeholder="Search agents…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <label className="filter">
                      <select
                        aria-label="Filter by status"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        <option value="all">All active</option>
                        <option value="draft">Drafts</option>
                        <option value="published">Published</option>
                        <option value="archived">Archived</option>
                      </select>
                      <ArrowDown size={12} />
                    </label>
                  </div>
                </div>
                {loading ? (
                  <div className="empty-state">
                    <Loader2 className="spin" />
                    <h3>Loading your agents…</h3>
                  </div>
                ) : visible.length ? (
                  <div className="agent-grid">
                    {visible.map((agent) => (
                      <article className="agent-card" key={agent.id}>
                        <div className="card-top">
                          <span className="agent-avatar">
                            <AudioLines size={23} />
                          </span>
                          <span className={`status ${agent.status}`}>
                            <i />
                            {agent.status}
                          </span>
                        </div>
                        <h3>{agent.name}</h3>
                        <p className="card-description">
                          {agent.description ||
                            `${agent.level} ${agent.role} interview`}
                        </p>
                        <div className="tech-tags">
                          {agent.tech_stack.slice(0, 3).map((tech) => (
                            <span key={tech}>{tech}</span>
                          ))}
                          {agent.tech_stack.length > 3 && (
                            <span>+{agent.tech_stack.length - 3}</span>
                          )}
                        </div>
                        <div className="card-meta">
                          <span>
                            <Clock3 size={13} />
                            {agent.duration_minutes} min
                          </span>
                          <span>
                            <Users size={13} />
                            {agent.level}
                          </span>
                          <span>v{agent.version}</span>
                        </div>
                        <div className="card-footer">
                          <Link
                            className="practice-link"
                            href={`/interview?agent=${agent.id}`}
                          >
                            Practice <ArrowRight size={13} />
                          </Link>
                          <button
                            onClick={() =>
                              setEditor({
                                config: configOf(agent),
                                id: agent.id,
                              })
                            }
                          >
                            {agent.status === "draft"
                              ? "Configure agent"
                              : "View configuration"}
                            <ArrowRight size={14} />
                          </button>
                          <details className="card-menu">
                            <summary aria-label={`Actions for ${agent.name}`}>
                              <MoreHorizontal size={19} />
                            </summary>
                            <div>
                              <button
                                disabled={busy === agent.id}
                                onClick={() => void action(agent, "duplicate")}
                              >
                                <Copy size={14} />
                                Duplicate as draft
                              </button>
                              {agent.status === "draft" && (
                                <button
                                  disabled={busy === agent.id}
                                  onClick={() =>
                                    void action(agent, "published")
                                  }
                                >
                                  <Rocket size={14} />
                                  Publish configuration
                                </button>
                              )}
                              {agent.status !== "archived" && (
                                <button
                                  disabled={busy === agent.id}
                                  onClick={() => void action(agent, "archived")}
                                >
                                  <Archive size={14} />
                                  Archive
                                </button>
                              )}
                            </div>
                          </details>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <span className="empty-icon">
                      <AudioLines size={27} />
                    </span>
                    <h3>
                      {query || filter !== "all"
                        ? "No matching agents"
                        : "Meet your first interviewer."}
                    </h3>
                    <p>
                      {query || filter !== "all"
                        ? "Try another search or status filter."
                        : "Define a role, set your expectations, and make it yours."}
                    </p>
                    {!query && filter === "all" && (
                      <button
                        className="button secondary"
                        onClick={() => create()}
                      >
                        <Plus size={15} />
                        Create your first agent
                      </button>
                    )}
                  </div>
                )}
              </section>
              <TemplateSection onChoose={create} compact />
            </>
          )}
          {view === "templates" && <TemplateSection onChoose={create} />}
          {view === "setup" && (
            <section className="setup-panel">
              <span className="pill">
                <FlaskConical size={13} /> DEVELOPMENT FOUNDATION
              </span>
              <h2>A working agent builder. A clear next step.</h2>
              <p>
                This local workspace stores real agent configurations in the API
                database. No API keys are needed to build and save agents.
              </p>
              <div className="setup-grid">
                <div>
                  <h3>
                    <CheckCircle2 size={18} />
                    Available now
                  </h3>
                  <ul>
                    <li>Create and edit English interviewer drafts</li>
                    <li>Cohere Transcribe 2.0 speech endpoint integration</li>
                    <li>Live coding notepad, hints, and saved submissions</li>
                    <li>Configure evaluator prompts and weighted criteria</li>
                    <li>Set resume, recording, and proctoring requirements</li>
                    <li>Publish, archive, and duplicate configurations</li>
                    <li>Persistent storage and Docker configuration</li>
                  </ul>
                </div>
                <div>
                  <h3>
                    <Clock3 size={18} />
                    Next milestones
                  </h3>
                  <ul>
                    <li>Supabase sign-in and company workspace permissions</li>
                    <li>Assignments, resume uploads, and readiness checks</li>
                    <li>Attendee meetings and streaming voice</li>
                    <li>Isolated code execution with Judge0</li>
                    <li>Recording ingestion, proctoring, and evaluation</li>
                  </ul>
                </div>
              </div>
              <div className="setup-note">
                <ShieldCheck size={19} />
                <p>
                  Publishing saves a configuration; it does not start a live
                  agent. Monitoring and recording settings are stored
                  preferences until their integrations are implemented. Keep
                  this development instance local.
                </p>
              </div>
              <SpeechCheck />
              <a
                className="text-link"
                href="/api/openapi.json"
                target="_blank"
                rel="noreferrer"
              >
                Explore the API schema <ArrowRight size={16} />
              </a>
            </section>
          )}
          <footer className="page-footer">
            <span>
              <ShieldCheck size={13} />
              Thoughtful interviews. Evidence-led evaluation.
            </span>
            <span>Vouch · Development preview</span>
          </footer>
        </main>
      </div>
      {editor && (
        <AgentEditor
          initial={editor.config}
          id={editor.id}
          readOnly={
            !!editor.id &&
            agents.find((agent) => agent.id === editor.id)?.status !== "draft"
          }
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            setAgents((items) =>
              items.some((a) => a.id === saved.id)
                ? items.map((a) => (a.id === saved.id ? saved : a))
                : [saved, ...items],
            );
            setEditor(null);
            setView("agents");
            setNotice("Agent draft saved.");
          }}
        />
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Check,
  CheckCircle2,
  Code2,
  Clock3,
  History,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Volume2,
} from "lucide-react";
import { Agent, api } from "@/lib/agents";
import { CodingNotepad } from "@/components/coding-notepad";
import { CodingAction, CodingTask, NotepadHandle } from "@/lib/coding";
import { Microphone, openMicrophone } from "@/lib/microphone";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  notes?: string;
  assistance?: boolean;
};
type Evaluation = {
  summary: string;
  strengths: string[];
  improvements: string[];
  overall_score: number | null;
  criteria: {
    name: string;
    score: number | null;
    weight: number;
    evidence: string;
  }[];
};
type Interview = {
  id: string;
  status: "active" | "completed";
  agent: {
    name: string;
    role: string;
    level: string;
    duration_minutes: number;
    record_audio: boolean;
    allow_hints: boolean;
    activities?: string[];
  };
  tasks?: CodingTask[];
  messages: Message[];
  evaluation: Evaluation | null;
  created_at: string;
};
type Readiness = {
  ready: boolean;
  llm: { model: string; ready: boolean };
  stt: { model: string; ready: boolean };
  tts: { model: string; ready: boolean };
};
type Saved = {
  id: string;
  role: string;
  status: string;
  created_at: string;
  message_count: number;
  overall_score: number | null;
};
type Phase =
  | "idle"
  | "processing"
  | "coding"
  | "listening"
  | "speaking"
  | "paused"
  | "finishing"
  | "completed";
type Segment = {
  id: string;
  audio: Blob | null;
  final: boolean;
  turnId: string;
};

export function LiveInterview() {
  const searchParams = useSearchParams();
  const [ready, setReady] = useState<Readiness | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [selected, setSelected] = useState(searchParams.get("agent") ?? "");
  const [role, setRole] = useState("Software Engineer");
  const [allowHints, setAllowHints] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const notepadRef = useRef<NotepadHandle | null>(null);
  const [level, setLevel] = useState("Mid-level");
  const [interview, setInterview] = useState<Interview | null>(null);
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [partial, setPartial] = useState("");
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [audioReady, setAudioReady] = useState(false);
  const [recordings, setRecordings] = useState<
    { id: string; speaker: string; saved: boolean }[]
  >([]);
  const sessionRef = useRef<Interview | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const microphone = useRef<Microphone | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const objectUrl = useRef<string | null>(null);
  const queue = useRef<Segment[]>([]);
  const chunks = useRef<string[]>([]);
  const activeTurn = useRef("");
  const draining = useRef<Promise<void> | null>(null);
  const mutedRef = useRef(false);
  const ending = useRef(false);
  const alive = useRef(true);
  const retry = useRef<(() => Promise<void>) | null>(null);
  const tail = useRef<HTMLDivElement>(null);
  function changePhase(next: Phase) {
    phaseRef.current = next;
    if (alive.current) setPhaseState(next);
  }
  function updateSession(next: Interview) {
    const previousTask = sessionRef.current?.tasks?.find(
      (task) => task.status === "active",
    );
    const nextTask = next.tasks?.find((task) => task.status === "active");
    sessionRef.current = next;
    if (alive.current) {
      setInterview(next);
      if (nextTask && nextTask.id !== previousTask?.id)
        setSelectedTaskId(nextTask.id);
    }
  }
  async function refreshReadiness() {
    try {
      setReady(await api<Readiness>("/interviews/readiness"));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  useEffect(() => {
    alive.current = true;
    void api<Readiness>("/interviews/readiness")
      .then(setReady)
      .catch((err: Error) => setError(err.message));
    void api<Agent[]>("/agents")
      .then((items) =>
        setAgents(items.filter((agent) => agent.status !== "archived")),
      )
      .catch(() => {});
    void api<Saved[]>("/interviews")
      .then(setSaved)
      .catch(() => {});
    const params = new URLSearchParams(window.location.search);
    const session = params.get("session");
    if (session) {
      void api<Interview>(`/interviews/${encodeURIComponent(session)}`)
        .then((data) => {
          updateSession(data);
          changePhase(data.status === "completed" ? "completed" : "idle");
        })
        .catch((err: Error) => setError(err.message));
    }
    return () => {
      alive.current = false;
      microphone.current?.close();
      microphone.current = null;
      player.current?.pause();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);
  useEffect(() => {
    tail.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [interview?.messages.length, partial]);
  useEffect(() => {
    if (!interview || interview.status === "completed") return;
    const timer = setInterval(
      () =>
        setElapsed(
          Math.floor((Date.now() - Date.parse(interview.created_at)) / 1000),
        ),
      1000,
    );
    return () => clearInterval(timer);
  }, [interview]);
  useEffect(() => {
    if (interview?.status === "completed") {
      void api<{ id: string; speaker: string; saved: boolean }[]>(
        `/interviews/${interview.id}/recordings`,
      )
        .then(setRecordings)
        .catch(() => {});
    }
  }, [interview?.status, interview?.id]);

  function listeningPhase(): Phase {
    return sessionRef.current?.tasks?.some((task) => task.status === "active")
      ? "coding"
      : "listening";
  }

  async function speak(session: Interview) {
    const last = session.messages
      .filter((item) => item.role === "assistant")
      .at(-1);
    if (!last || ending.current || !alive.current) return;
    changePhase("processing");
    setAudioReady(false);
    const response = await fetch(
      `/api/interviews/${session.id}/speech/${last.id}`,
      { method: "POST" },
    );
    if (!response.ok) {
      let detail = "Voice playback failed. Retry the interviewer’s audio.";
      try {
        detail = (await response.json()).detail ?? detail;
      } catch {
        /* Proxy unavailable. */
      }
      throw new Error(detail);
    }
    const blob = await response.blob();
    if (
      ending.current ||
      !alive.current ||
      sessionRef.current?.id !== session.id
    )
      return;
    player.current?.pause();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl.current);
    player.current = audio;
    audio.onended = () => {
      if (!ending.current) changePhase(listeningPhase());
    };
    audio.onerror = () => {
      setError("Audio playback failed. Replay the question to continue.");
      changePhase("paused");
    };
    setAudioReady(true);
    try {
      await audio.play();
      changePhase("speaking");
    } catch {
      changePhase("paused");
      throw new Error(
        "Your browser paused audio. Click Replay question to hear the interviewer.",
      );
    }
  }

  async function drainQueue() {
    if (draining.current) return draining.current;
    const task = (async () => {
      try {
        while (queue.current.length && alive.current) {
          const segment = queue.current[0];
          const session = sessionRef.current;
          if (!session) break;
          if (segment.audio) {
            const result = await api<{ id: string; text: string }>(
              `/interviews/${session.id}/chunks/${segment.id}`,
              {
                method: "POST",
                headers: { "Content-Type": "audio/wav" },
                body: segment.audio,
              },
            );
            if (result.text.trim() && !chunks.current.includes(result.id)) {
              chunks.current.push(result.id);
              setPartial((text) => `${text} ${result.text}`.trim());
            }
          }
          if (segment.final && chunks.current.length) {
            await notepadRef.current?.flush();
            const next = await api<Interview>(
              `/interviews/${session.id}/turns`,
              {
                method: "POST",
                body: JSON.stringify({
                  turn_id: segment.turnId,
                  chunk_ids: chunks.current,
                }),
              },
            );
            updateSession(next);
            setPartial("");
            if (!ending.current) await speak(next);
            chunks.current = [];
            activeTurn.current = "";
          } else if (segment.final) {
            activeTurn.current = "";
            if (!ending.current) changePhase(listeningPhase());
          }
          queue.current.shift();
        }
      } catch (err) {
        setError((err as Error).message);
        changePhase("paused");
        retry.current = drainQueue;
      }
    })();
    draining.current = task;
    try {
      await task;
    } finally {
      draining.current = null;
    }
  }

  async function enableMicrophone() {
    if (microphone.current) return;
    microphone.current = await openMicrophone({
      enabled: () =>
        !mutedRef.current &&
        !ending.current &&
        (phaseRef.current === "listening" ||
          phaseRef.current === "coding" ||
          phaseRef.current === "speaking"),
      onLevel: (value) => {
        if (alive.current) setVolume(value);
      },
      onVoice: () => {
        if (phaseRef.current === "speaking") {
          player.current?.pause();
          changePhase(listeningPhase());
        }
      },
      onSegment: (audio, final) => {
        if (!activeTurn.current) activeTurn.current = crypto.randomUUID();
        queue.current.push({
          id: crypto.randomUUID(),
          audio,
          final,
          turnId: activeTurn.current,
        });
        if (final && !ending.current) changePhase("processing");
        void drainQueue();
      },
    });
  }

  async function start() {
    setError("");
    changePhase("processing");
    try {
      await enableMicrophone();
      let session = sessionRef.current;
      if (!session) {
        session = await api<Interview>("/interviews", {
          method: "POST",
          body: JSON.stringify(
            selected
              ? { agent_id: selected, allow_hints: allowHints }
              : { role, level, allow_hints: allowHints },
          ),
        });
        updateSession(session);
        window.history.replaceState(
          null,
          "",
          `/interview?session=${session.id}`,
        );
      }
      const begin = async () => {
        const next = await api<Interview>(`/interviews/${session.id}/reply`, {
          method: "POST",
        });
        updateSession(next);
        await speak(next);
      };
      retry.current = begin;
      await begin();
    } catch (err) {
      setError((err as Error).message);
      changePhase("paused");
    }
  }

  async function finish() {
    const session = sessionRef.current;
    if (!session) return;
    ending.current = true;
    player.current?.pause();
    microphone.current?.flush();
    changePhase("finishing");
    setError("");
    try {
      await notepadRef.current?.flush();
      await drainQueue();
      if (queue.current.length)
        throw new Error(
          "Your latest answer needs a retry before the interview can end.",
        );
      const next = await api<Interview>(`/interviews/${session.id}/finish`, {
        method: "POST",
      });
      updateSession(next);
      changePhase("completed");
      microphone.current?.close();
      microphone.current = null;
      setSaved(await api<Saved[]>("/interviews"));
    } catch (err) {
      setError((err as Error).message);
      changePhase("paused");
      retry.current = finish;
    } finally {
      ending.current = false;
    }
  }

  async function replay() {
    setError("");
    try {
      await enableMicrophone();
      if (player.current && audioReady) {
        player.current.currentTime = 0;
        await player.current.play();
        changePhase("speaking");
      } else if (sessionRef.current) await speak(sessionRef.current);
    } catch (err) {
      setError((err as Error).message);
      changePhase("paused");
    }
  }

  async function openCodingNotepad() {
    const current = sessionRef.current;
    if (!current) return;
    const activeTask = current.tasks?.find((task) => task.status === "active");
    if (activeTask) {
      setSelectedTaskId(activeTask.id);
      requestAnimationFrame(() => notepadRef.current?.show());
      return;
    }
    if (draining.current || queue.current.length) {
      setError(
        "Please finish or retry your spoken answer before opening the notepad.",
      );
      return;
    }
    const requestId = crypto.randomUUID();
    const perform = async () => {
      player.current?.pause();
      microphone.current?.reset();
      setError("");
      changePhase("processing");
      const next = await api<Interview>(
        `/interviews/${current.id}/coding/open`,
        {
          method: "POST",
          body: JSON.stringify({ request_id: requestId }),
        },
      );
      updateSession(next);
      const task = next.tasks?.find((item) => item.status === "active");
      if (task) setSelectedTaskId(task.id);
      if (microphone.current) await speak(next);
      else changePhase("idle");
      requestAnimationFrame(() => notepadRef.current?.show());
    };
    retry.current = async () => {
      try {
        await perform();
      } catch (err) {
        setError((err as Error).message);
        changePhase("paused");
      }
    };
    try {
      await perform();
    } catch (err) {
      setError((err as Error).message);
      changePhase("paused");
    }
  }

  async function codingAction(
    kind: CodingAction,
    question: string,
    task: CodingTask,
  ) {
    const session = sessionRef.current;
    if (!session || draining.current)
      throw new Error("Please wait for your spoken answer to finish.");
    const requestId = crypto.randomUUID();
    const perform = async () => {
      await enableMicrophone();
      player.current?.pause();
      microphone.current?.reset();
      changePhase("processing");
      setError("");
      const next = await api<Interview>(
        `/interviews/${session.id}/coding/${task.id}/actions`,
        {
          method: "POST",
          body: JSON.stringify({
            request_id: requestId,
            kind,
            question,
            revision: task.revision,
          }),
        },
      );
      updateSession(next);
      await speak(next);
    };
    retry.current = async () => {
      try {
        await perform();
      } catch (err) {
        setError((err as Error).message);
        changePhase("paused");
      }
    };
    try {
      await perform();
    } catch (err) {
      setError((err as Error).message);
      changePhase("paused");
      throw err;
    }
  }

  async function openSaved(id: string) {
    try {
      await notepadRef.current?.flush();
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    microphone.current?.close();
    microphone.current = null;
    player.current?.pause();
    queue.current = [];
    chunks.current = [];
    activeTurn.current = "";
    setPartial("");
    setError("");
    setAudioReady(false);
    try {
      const data = await api<Interview>(`/interviews/${id}`);
      updateSession(data);
      changePhase(data.status === "completed" ? "completed" : "idle");
      window.history.replaceState(null, "", `/interview?session=${data.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const active = interview?.status === "active";
  const tasks = interview?.tasks ?? [];
  const codingTask =
    tasks.find((task) => task.id === selectedTaskId) ??
    tasks.find((task) => task.status === "active") ??
    tasks.at(-1);
  const busy = phase === "processing" || phase === "finishing";
  const phaseText =
    muted && active
      ? "Microphone paused"
      : {
          idle: "Ready when you are",
          processing: "Thinking through your answer…",
          coding: "Your notepad is ready",
          listening: "I’m listening",
          speaking: "Your interviewer is speaking",
          paused: "Let’s reconnect",
          finishing: "Preparing your feedback…",
          completed: "A conversation worth learning from.",
        }[phase];
  return (
    <div className="live-page">
      <header className="live-header">
        <Link href="/" className="brand">
          <span className="brand-symbol">
            <AudioLines size={23} />
          </span>
          vouch<span className="brand-dot">.</span>
        </Link>
        <span className="live-breadcrumb">YOUR INTERVIEW ROOM</span>
        <Link href="/" className="text-link">
          <ArrowLeft size={14} />
          Back to workspace
        </Link>
      </header>
      <main className="live-main">
        <div className="live-title">
          <div>
            <div className="eyebrow">
              <span /> A REAL CONVERSATION
            </div>
            <h1>Let’s hear your story.</h1>
            <p>
              Talk naturally. Your interviewer listens, follows up, and helps
              you see where to grow.
            </p>
          </div>
          <span className="live-language">
            English · Private local practice
          </span>
        </div>
        {error && (
          <div className="alert error" role="alert">
            <span>{error}</span>
            <button
              onClick={() => {
                setError("");
                void (retry.current?.() ?? refreshReadiness());
              }}
            >
              <RotateCcw size={14} />
              Retry
            </button>
          </div>
        )}
        <div className="live-grid">
          <section className="conversation-panel">
            <div className="conversation-top">
              <span>
                <span
                  className={`live-dot ${phase === "listening" || phase === "coding" || phase === "speaking" ? "on" : ""}`}
                />
                {interview ? interview.agent.role : "Your voice interview"}
              </span>
              <span>
                <Clock3 size={13} />
                {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
                {String(elapsed % 60).padStart(2, "0")}
              </span>
            </div>
            <div className={`interviewer-stage ${phase}`}>
              <div className="voice-halo">
                <div className="voice-orb">
                  {[20, 34, 54, 75, 42, 62, 32, 47, 22].map((height, index) => (
                    <i
                      key={index}
                      style={{
                        height:
                          phase === "listening" ? 10 + volume * height : height,
                        animationDelay: `${index * 0.09}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <span className="stage-label">VOUCH INTERVIEWER</span>
              <h2>{phaseText}</h2>
              <p>
                {phase === "idle"
                  ? "One question at a time. Space to think. A voice on the other side."
                  : phase === "coding"
                    ? "Take your time coding. Ask for a hint aloud, or use the notepad’s help controls."
                    : phase === "listening"
                      ? "Take your time. A short pause sends your answer automatically."
                      : phase === "speaking"
                        ? "You can interrupt by speaking, or replay the question below."
                        : phase === "completed"
                          ? "Your transcript, feedback, and available audio are saved."
                          : "Your conversation is saved as you go."}
              </p>
            </div>
            <div
              className="transcript"
              aria-label="Interview conversation"
              aria-live="polite"
            >
              {interview?.messages.map((item) => (
                <div
                  key={item.id}
                  className={`conversation-message ${item.role}`}
                >
                  <span className="message-avatar">
                    {item.role === "assistant" ? <AudioLines size={15} /> : "Y"}
                  </span>
                  <div>
                    <strong>
                      {item.role === "assistant" ? "Interviewer" : "You"}
                    </strong>
                    <p>{item.text}</p>
                    {item.assistance && (
                      <span className="assistance-label">
                        Assistance recorded
                      </span>
                    )}
                    {item.notes && (
                      <pre className="interview-guidance">{item.notes}</pre>
                    )}
                  </div>
                </div>
              ))}
              {partial && (
                <div className="partial-transcript">
                  <Mic size={13} />
                  {partial}
                  <span>Still listening…</span>
                </div>
              )}
              {!interview?.messages.length && (
                <div className="conversation-placeholder">
                  <Mic size={19} />
                  <span>Your conversation will appear here as you speak.</span>
                </div>
              )}
              <div ref={tail} />
            </div>
            <div className="live-controls">
              {!interview || (active && phase === "idle") ? (
                <button
                  className="button primary start-interview"
                  disabled={!ready?.ready || busy}
                  onClick={() => void start()}
                >
                  <Mic size={17} />
                  {interview ? "Resume interview" : "Start voice interview"}
                  <ArrowRight size={16} />
                </button>
              ) : active ? (
                <>
                  <button
                    className={`round-control ${muted ? "muted" : ""}`}
                    aria-label={
                      muted ? "Unmute microphone" : "Pause microphone"
                    }
                    onClick={() => {
                      mutedRef.current = !mutedRef.current;
                      setMuted(mutedRef.current);
                      microphone.current?.reset();
                    }}
                  >
                    {muted ? <MicOff size={18} /> : <Mic size={18} />}
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !interview.messages.length}
                    onClick={() => void replay()}
                  >
                    <Volume2 size={15} />
                    Replay question
                  </button>
                  {(phase === "listening" || phase === "coding") && (
                    <button
                      className="button secondary"
                      onClick={() => microphone.current?.flush()}
                    >
                      <Check size={15} />
                      Done speaking
                    </button>
                  )}
                  {phase === "speaking" && (
                    <button
                      className="button secondary"
                      onClick={() => {
                        player.current?.pause();
                        changePhase(listeningPhase());
                      }}
                    >
                      <Pause size={15} />
                      Start answering
                    </button>
                  )}
                  <button
                    className="button end-interview"
                    disabled={phase === "finishing"}
                    onClick={() => void finish()}
                  >
                    {phase === "finishing" ? (
                      <Loader2 className="spin" size={15} />
                    ) : (
                      <Square size={13} />
                    )}
                    End & get feedback
                  </button>
                </>
              ) : (
                <button
                  className="button primary"
                  onClick={() => {
                    player.current?.pause();
                    microphone.current?.close();
                    microphone.current = null;
                    sessionRef.current = null;
                    setInterview(null);
                    setElapsed(0);
                    setError("");
                    setPartial("");
                    setRecordings([]);
                    queue.current = [];
                    chunks.current = [];
                    activeTurn.current = "";
                    setAudioReady(false);
                    changePhase("idle");
                    window.history.replaceState(null, "", "/interview");
                  }}
                >
                  Start another interview
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
            {active && interview.agent.activities?.includes("Coding") && (
              <div className="notepad-launcher">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void openCodingNotepad()}
                >
                  <Code2 size={16} />
                  {tasks.some((task) => task.status === "active")
                    ? "Show coding notepad"
                    : "Open coding notepad"}
                </button>
                <span>
                  {tasks.some((task) => task.status === "active")
                    ? "Your task and saved code are below."
                    : "Open the current coding problem here in Vouch."}
                </span>
              </div>
            )}
            <div className="live-save">
              <ShieldCheck size={13} />
              {interview?.agent.record_audio === false
                ? "Transcript saved automatically · Audio recording off"
                : "Transcript and speech audio saved automatically"}
              {active && (
                <span className="mic-level" aria-label="Microphone level">
                  <i style={{ width: `${Math.max(3, volume * 100)}%` }} />
                </span>
              )}
            </div>
          </section>
          <aside className="interview-sidebar">
            <section className="interview-config">
              <div className="eyebrow">MAKE IT YOURS</div>
              <h2>A little context first.</h2>
              <p>
                Choose an agent, or tell your interviewer the role you’re
                preparing for.
              </p>
              <fieldset disabled={!!interview}>
                <label>
                  Interviewer
                  <select
                    value={selected}
                    onChange={(event) => setSelected(event.target.value)}
                  >
                    <option value="">Quick practice interviewer</option>
                    {agents.map((agent) => (
                      <option value={agent.id} key={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="practice-hints">
                  <input
                    type="checkbox"
                    checked={interview?.agent.allow_hints ?? allowHints}
                    onChange={(event) => setAllowHints(event.target.checked)}
                  />
                  Allow hints and coding help
                </label>
                {!selected && (
                  <>
                    <label>
                      Your target role
                      <input
                        value={role}
                        maxLength={120}
                        onChange={(event) => setRole(event.target.value)}
                      />
                    </label>
                    <label>
                      Experience level
                      <select
                        value={level}
                        onChange={(event) => setLevel(event.target.value)}
                      >
                        {[
                          "Intern",
                          "Junior",
                          "Mid-level",
                          "Senior",
                          "Staff",
                        ].map((item) => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </fieldset>
              {interview && (
                <div className="session-context">
                  <strong>{interview.agent.role}</strong>
                  <span>{interview.agent.level} · Voice practice</span>
                </div>
              )}
            </section>
            <section className="model-readiness">
              <div className="section-heading">
                <h3>Your local interview team</h3>
                <button
                  className="icon-button"
                  aria-label="Refresh model readiness"
                  onClick={() => void refreshReadiness()}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
              {[
                [
                  ready?.llm.model ?? "Ollama LFM3",
                  "INTERVIEWER",
                  ready?.llm.ready,
                ],
                ["Cohere Nano", "LISTENING", ready?.stt.ready],
                [
                  ready?.tts.model ?? "Chatterbox Nano",
                  "SPEAKING",
                  ready?.tts.ready,
                ],
              ].map(([name, label, ok]) => (
                <div className="model-row" key={String(label)}>
                  <span>
                    {ok ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <span className="model-offline" />
                    )}
                  </span>
                  <div>
                    <small>{label}</small>
                    <strong>{name}</strong>
                  </div>
                  <span className={ok ? "model-online" : "model-pending"}>
                    {ok ? "Ready" : ready ? "Offline" : "Checking"}
                  </span>
                </div>
              ))}
              {ready && !ready.ready && (
                <p className="field-help">
                  Start the missing local services, then refresh. The interview
                  needs all three to listen, think, and speak.
                </p>
              )}
            </section>
            <section className="live-tips">
              <span>
                <Mic size={18} />
              </span>
              <h3>Your space to think.</h3>
              <p>
                Use headphones for clearer turn-taking. Pause your microphone
                while thinking, or click Done speaking when your answer is
                complete.
              </p>
              <small>
                Coding tasks open in your Vouch notepad. Camera proctoring is
                not active in this room.
              </small>
            </section>
          </aside>
        </div>
        {codingTask && interview && (
          <>
            {tasks.length > 1 && (
              <div className="coding-task-tabs" aria-label="Coding tasks">
                {tasks.map((task, index) => (
                  <button
                    key={task.id}
                    className={task.id === codingTask.id ? "selected" : ""}
                    onClick={() => {
                      void (async () => {
                        try {
                          await notepadRef.current?.flush();
                          setSelectedTaskId(task.id);
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      })();
                    }}
                  >
                    {index + 1}. {task.title}
                  </button>
                ))}
              </div>
            )}
            <CodingNotepad
              key={`${interview.id}-${codingTask.id}`}
              ref={notepadRef}
              interviewId={interview.id}
              task={codingTask}
              hintsAllowed={interview.agent.allow_hints}
              readOnly={
                interview.status !== "active" || codingTask.status !== "active"
              }
              busy={busy}
              onAction={codingAction}
              onSaved={(task) => {
                const current = sessionRef.current;
                if (current?.id !== interview.id) return;
                updateSession({
                  ...current,
                  tasks: (current.tasks ?? []).map((item) =>
                    item.id === task.id ? task : item,
                  ),
                });
              }}
            />
          </>
        )}
        {interview?.evaluation && (
          <section className="evaluation-panel">
            <div className="evaluation-heading">
              <div>
                <div className="eyebrow">YOUR NEXT STEP FORWARD</div>
                <h2>Feedback with something behind it.</h2>
                <p>{interview.evaluation.summary}</p>
              </div>
              <div className="overall-score">
                <strong>{interview.evaluation.overall_score ?? "—"}</strong>
                <span>
                  {interview.evaluation.overall_score == null
                    ? "Not enough evidence"
                    : "out of 100"}
                </span>
              </div>
            </div>
            <div className="rating-grid">
              {interview.evaluation.criteria.map((criterion) => (
                <article key={criterion.name}>
                  <span>{criterion.weight}% WEIGHT</span>
                  <h3>
                    {criterion.name}
                    <strong>
                      {criterion.score == null ? "—" : `${criterion.score}/10`}
                    </strong>
                  </h3>
                  <p>{criterion.evidence}</p>
                </article>
              ))}
            </div>
            <div className="feedback-columns">
              <div>
                <h3>Keep building on</h3>
                <ul>
                  {interview.evaluation.strengths.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>Practice next</h3>
                <ul>
                  {interview.evaluation.improvements.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
            {recordings.some((item) => item.saved) && (
              <details className="saved-audio">
                <summary>Saved interview audio</summary>
                {recordings
                  .filter((item) => item.saved)
                  .map((item, index) => (
                    <label key={item.id}>
                      {item.speaker === "user" ? "Your answer" : "Interviewer"}{" "}
                      · clip {index + 1}
                      <audio
                        controls
                        preload="none"
                        src={`/api/interviews/${interview.id}/recordings/${item.id}`}
                      />
                    </label>
                  ))}
              </details>
            )}
          </section>
        )}
        <section className="interview-history">
          <div className="section-heading">
            <h2>
              <History size={18} />
              Your saved conversations
            </h2>
            <span className="muted-label">SAVED AUTOMATICALLY</span>
          </div>
          {saved.length ? (
            <div className="history-list">
              {saved.map((item) => (
                <button
                  key={item.id}
                  disabled={active && phase !== "idle"}
                  onClick={() => void openSaved(item.id)}
                >
                  <span className="history-icon">
                    <AudioLines size={19} />
                  </span>
                  <div>
                    <strong>{item.role}</strong>
                    <small>
                      {new Date(item.created_at).toLocaleString()} ·{" "}
                      {item.message_count} messages
                    </small>
                  </div>
                  <span
                    className={`status ${item.status === "completed" ? "published" : "draft"}`}
                  >
                    {item.status}
                  </span>
                  {item.overall_score != null && (
                    <strong>{item.overall_score}/100</strong>
                  )}
                  <Play size={14} />
                </button>
              ))}
            </div>
          ) : (
            <p className="field-help">
              Your first conversation starts above. You can return to its
              transcript and feedback here.
            </p>
          )}
        </section>
      </main>
    </div>
  );
}

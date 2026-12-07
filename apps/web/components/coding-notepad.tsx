"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Check,
  Code2,
  Lightbulb,
  Loader2,
  MessageCircle,
  Send,
} from "lucide-react";
import { api } from "@/lib/agents";
import { CodingAction, CodingTask, NotepadHandle } from "@/lib/coding";

export const CodingNotepad = forwardRef<
  NotepadHandle,
  {
    interviewId: string;
    task: CodingTask;
    hintsAllowed: boolean;
    readOnly: boolean;
    busy: boolean;
    onSaved: (task: CodingTask) => void;
    onAction: (
      kind: CodingAction,
      question: string,
      task: CodingTask,
    ) => Promise<void>;
  }
>(function CodingNotepad(
  { interviewId, task, hintsAllowed, readOnly, busy, onSaved, onAction },
  ref,
) {
  const [code, setCode] = useState(task.code);
  const [language, setLanguage] = useState(task.language);
  const [question, setQuestion] = useState("");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">(
    "saved",
  );
  const [error, setError] = useState("");
  const [acting, setActing] = useState(false);
  const latest = useRef({ code: task.code, language: task.language });
  const saved = useRef(task);
  const pending = useRef<Promise<CodingTask> | null>(null);
  const onSavedRef = useRef(onSaved);
  const readOnlyRef = useRef(readOnly);
  const section = useRef<HTMLElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    onSavedRef.current = onSaved;
    readOnlyRef.current = readOnly;
  }, [onSaved, readOnly]);
  const flush = useCallback(async (): Promise<CodingTask> => {
    if (pending.current) return pending.current;
    if (readOnlyRef.current) return saved.current;
    const operation = (async () => {
      try {
        while (
          saved.current.code !== latest.current.code ||
          saved.current.language !== latest.current.language
        ) {
          if (alive.current) {
            setSaveState("saving");
            setError("");
          }
          const next = await api<CodingTask>(
            `/interviews/${interviewId}/coding/${task.id}/draft`,
            {
              method: "PUT",
              body: JSON.stringify({
                ...latest.current,
                revision: saved.current.revision,
              }),
            },
          );
          saved.current = next;
          if (alive.current) onSavedRef.current(next);
        }
        if (alive.current) setSaveState("saved");
        return saved.current;
      } catch (err) {
        if (alive.current) {
          setSaveState("error");
          setError((err as Error).message);
        }
        throw err;
      }
    })();
    pending.current = operation;
    try {
      return await operation;
    } finally {
      pending.current = null;
    }
  }, [interviewId, task.id]);
  useEffect(() => {
    alive.current = true;
    // Run after the parent conversation scroll effect so the new notepad stays visible.
    const scroll = requestAnimationFrame(() => {
      section.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (
        !readOnlyRef.current &&
        (saved.current.code !== latest.current.code ||
          saved.current.language !== latest.current.language)
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => {
      alive.current = false;
      cancelAnimationFrame(scroll);
      window.removeEventListener("beforeunload", warnIfUnsaved);
      void flush().catch(() => {});
    };
  }, [flush]);
  useImperativeHandle(
    ref,
    () => ({
      flush,
      show: () => {
        section.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      },
    }),
    [flush],
  );
  useEffect(() => {
    if (readOnly) return;
    const timer = setTimeout(() => {
      void flush().catch(() => {});
    }, 650);
    return () => clearTimeout(timer);
  }, [code, language, flush, readOnly]);
  async function request(kind: CodingAction) {
    setActing(true);
    setError("");
    try {
      const current = await flush();
      await onAction(kind, question, current);
      if (kind === "help") setQuestion("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActing(false);
    }
  }
  const locked = readOnly || task.status !== "active";
  const controlsDisabled = locked || busy || acting;
  return (
    <section
      className="coding-notepad"
      ref={section}
      aria-labelledby={`coding-${task.id}`}
    >
      <header className="notepad-header">
        <div>
          <span className="notepad-icon">
            <Code2 size={21} />
          </span>
          <div>
            <div className="eyebrow">YOUR CODING NOTEPAD</div>
            <h2 id={`coding-${task.id}`}>{task.title}</h2>
          </div>
        </div>
        <span className={`draft-state ${saveState}`} role="status">
          {locked ? (
            <>
              <Check size={13} />
              Read-only
            </>
          ) : saveState === "saving" ? (
            <>
              <Loader2 size={13} className="spin" />
              Saving…
            </>
          ) : saveState === "error" ? (
            "Draft not saved"
          ) : (
            <>
              <Check size={13} />
              Draft saved
            </>
          )}
        </span>
      </header>
      <div className="notepad-body">
        <div className="coding-problem">
          <h3>The task</h3>
          <p>{task.prompt}</p>
          <div className="coding-guidance">
            <Lightbulb size={17} />
            <p>
              You can ask for hints aloud, or use the help controls below. Your
              interviewer can see your saved draft.
            </p>
          </div>
          <small>
            Code is reviewed by the interviewer. It is not executed in this
            notepad.
          </small>
        </div>
        <div className="code-workspace">
          <div className="code-toolbar">
            <label>
              Language
              <select
                aria-label="Code language"
                value={language}
                disabled={locked || acting || busy}
                onChange={(event) => {
                  setLanguage(event.target.value);
                  latest.current.language = event.target.value;
                  setSaveState("saving");
                }}
              >
                {[
                  "python",
                  "javascript",
                  "typescript",
                  "java",
                  "cpp",
                  "csharp",
                  "go",
                  "rust",
                  "sql",
                  "plaintext",
                ].map((name) => (
                  <option value={name} key={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {code.split("\n").length} lines · {code.length.toLocaleString()}{" "}
              characters
            </span>
          </div>
          <textarea
            aria-label="Coding notepad"
            className="code-input"
            value={code}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            maxLength={50000}
            readOnly={locked || acting || busy}
            onChange={(event) => {
              latest.current.code = event.target.value;
              setCode(event.target.value);
              setSaveState("saving");
            }}
            onKeyDown={(event) => {
              if (event.key === "Tab" && !locked && !acting && !busy) {
                event.preventDefault();
                const input = event.currentTarget;
                const start = input.selectionStart,
                  end = input.selectionEnd;
                const spaces = language === "python" ? "    " : "  ";
                const value = code.slice(0, start) + spaces + code.slice(end);
                if (value.length > 50000) return;
                latest.current.code = value;
                setCode(value);
                setSaveState("saving");
                requestAnimationFrame(() =>
                  input.setSelectionRange(
                    start + spaces.length,
                    start + spaces.length,
                  ),
                );
              }
              if ((event.ctrlKey || event.metaKey) && event.key === "s") {
                event.preventDefault();
                void flush().catch(() => {});
              }
            }}
          />
          <div className="notepad-actions">
            <span>
              {task.status === "submitted"
                ? "Submitted solution saved"
                : "Autosaves as you type"}
            </span>
            {!locked && (
              <button
                className="button primary"
                disabled={controlsDisabled || !code.trim()}
                onClick={() => void request("submit")}
              >
                {acting ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Send size={14} />
                )}
                Submit code
              </button>
            )}
          </div>
        </div>
      </div>
      {error && (
        <div className="alert error" role="alert">
          <span>{error} Your code is still in the notepad.</span>
          <button
            disabled={acting}
            onClick={() => void flush().catch(() => {})}
          >
            Retry save
          </button>
        </div>
      )}
      {!locked && (
        <div className="coding-help">
          <button
            className="button secondary"
            disabled={controlsDisabled || !hintsAllowed}
            onClick={() => void request("hint")}
          >
            <Lightbulb size={15} />
            Give me a hint
          </button>
          <label className="sr-only" htmlFor={`help-${task.id}`}>
            Ask the interviewer for coding help
          </label>
          <input
            id={`help-${task.id}`}
            value={question}
            maxLength={2000}
            disabled={!hintsAllowed || controlsDisabled}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about an approach, error, or part of your code…"
            onKeyDown={(event) => {
              if (event.key === "Enter" && question.trim() && !controlsDisabled)
                void request("help");
            }}
          />
          <button
            className="button secondary"
            disabled={controlsDisabled || !hintsAllowed || !question.trim()}
            onClick={() => void request("help")}
          >
            <MessageCircle size={15} />
            Ask for help
          </button>
          {!hintsAllowed && (
            <p>Hints and solution help are disabled for this interview.</p>
          )}
        </div>
      )}
    </section>
  );
});

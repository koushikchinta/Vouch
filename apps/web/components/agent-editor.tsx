"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import { Agent, AgentConfig, api } from "@/lib/agents";

type ToggleKey =
  | "resume_required"
  | "personalize_from_resume"
  | "camera_required"
  | "microphone_required"
  | "proctor_audio"
  | "proctor_video"
  | "track_workspace_activity"
  | "record_audio"
  | "record_video"
  | "allow_hints";
const tabs = ["Role & scope", "Interviewer", "Evaluation", "Requirements"];

export function AgentEditor({
  initial,
  id,
  readOnly,
  onClose,
  onSaved,
}: {
  initial: AgentConfig;
  id?: string;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (agent: Agent) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [config, setConfig] = useState<AgentConfig>(() =>
    structuredClone(initial),
  );
  const [tab, setTab] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function update<K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) {
    setConfig((current) => ({ ...current, [key]: value }));
  }
  function toggle(key: ToggleKey, value: boolean) {
    setConfig((current) => ({
      ...current,
      [key]: value,
      ...(key === "camera_required" && !value ? { proctor_video: false } : {}),
      ...(key === "microphone_required" && !value
        ? { proctor_audio: false }
        : {}),
      ...(key === "proctor_video" && value ? { camera_required: true } : {}),
      ...(key === "proctor_audio" && value
        ? { microphone_required: true }
        : {}),
    }));
  }
  const weight = config.criteria.reduce(
    (total, criterion) => total + criterion.weight,
    0,
  );
  async function save() {
    if (
      config.name.trim().length < 2 ||
      config.role.trim().length < 2 ||
      !config.activities.length
    ) {
      setTab(0);
      setError(
        "Enter an agent name and role (at least 2 characters), and select an activity.",
      );
      return;
    }
    if (config.interviewer_prompt.trim().length < 20) {
      setTab(1);
      setError("Give the interviewer at least 20 characters of instructions.");
      return;
    }
    if (
      weight !== 100 ||
      !config.criteria.length ||
      config.criteria.some((c) => c.name.trim().length < 2) ||
      config.evaluator_prompt.trim().length < 20
    ) {
      setTab(2);
      setError(
        "Add named evaluation criteria totaling 100% and at least 20 characters of evaluator instructions.",
      );
      return;
    }
    setSaving(true);
    setError("");
    try {
      onSaved(
        await api<Agent>(id ? `/agents/${id}` : "/agents", {
          method: id ? "PUT" : "POST",
          body: JSON.stringify(config),
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const switches: { key: ToggleKey; title: string; detail: string }[] = [
    {
      key: "resume_required",
      title: "Require a resume",
      detail: "Candidates must upload one if HR has not supplied it.",
    },
    {
      key: "personalize_from_resume",
      title: "Personalize from the resume",
      detail: "Use experience and projects to guide follow-up questions.",
    },
    {
      key: "camera_required",
      title: "Require camera",
      detail: "Include camera access in the pre-interview readiness check.",
    },
    {
      key: "microphone_required",
      title: "Require microphone",
      detail: "Include microphone access in the readiness check.",
    },
    {
      key: "proctor_audio",
      title: "Audio proctoring",
      detail: "Request timestamped audio observations for human review.",
    },
    {
      key: "proctor_video",
      title: "Video proctoring",
      detail: "Request timestamped video observations for human review.",
    },
    {
      key: "track_workspace_activity",
      title: "Workspace activity observations",
      detail: "Track activity within the candidate’s Vouch workspace.",
    },
    {
      key: "record_audio",
      title: "Save audio recording",
      detail: "Enabled by default. Disclose recording before the interview.",
    },
    {
      key: "record_video",
      title: "Save video recording",
      detail: "Enabled by default, subject to platform availability.",
    },
    {
      key: "allow_hints",
      title: "Allow hints",
      detail: "Offer assistance and include it in the interview evidence.",
    },
  ];
  return (
    <dialog
      ref={dialog}
      className="editor-dialog"
      onCancel={(event) => {
        if (saving) event.preventDefault();
        else onClose();
      }}
    >
      <div className="editor-header">
        <div>
          <div className="eyebrow">INTERVIEWER STUDIO</div>
          <h2>
            {readOnly
              ? "Agent configuration"
              : id
                ? "Configure your agent"
                : "Meet your new interviewer."}
          </h2>
          <p>
            {readOnly
              ? "This configuration is locked. Duplicate it to make changes."
              : "Shape the conversation. Define what a great answer looks like."}
          </p>
        </div>
        <button
          className="icon-button"
          aria-label="Close editor"
          disabled={saving}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </div>
      <div
        className="editor-tabs"
        role="tablist"
        aria-label="Agent configuration sections"
      >
        {tabs.map((name, index) => (
          <button
            key={name}
            id={`tab-${index}`}
            role="tab"
            aria-selected={tab === index}
            aria-controls="editor-panel"
            className={tab === index ? "active" : ""}
            onClick={() => setTab(index)}
          >
            <span>{index + 1}</span>
            {name}
          </button>
        ))}
      </div>
      <div
        id="editor-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className="editor-body"
      >
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <fieldset disabled={readOnly || saving}>
          {tab === 0 && (
            <>
              <div className="form-row">
                <label>
                  Agent name
                  <input
                    maxLength={100}
                    value={config.name}
                    onChange={(e) => update("name", e.target.value)}
                    placeholder="e.g. Backend engineering interviewer"
                  />
                </label>
                <label>
                  Target role
                  <input
                    maxLength={120}
                    value={config.role}
                    onChange={(e) => update("role", e.target.value)}
                    placeholder="e.g. Backend Engineer"
                  />
                </label>
              </div>
              <label>
                Interview language
                <select value={config.language} disabled>
                  <option value="en">English</option>
                </select>
                <span className="field-help">
                  English interviews are supported in this release.
                </span>
              </label>
              <label>
                Short description
                <textarea
                  rows={2}
                  maxLength={500}
                  value={config.description}
                  onChange={(e) => update("description", e.target.value)}
                  placeholder="What should this interview help you understand?"
                />
              </label>
              <div className="form-row">
                <label>
                  Candidate level
                  <select
                    value={config.level}
                    onChange={(e) =>
                      update("level", e.target.value as AgentConfig["level"])
                    }
                  >
                    {["Intern", "Junior", "Mid-level", "Senior", "Staff"].map(
                      (level) => (
                        <option key={level}>{level}</option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Duration (minutes)
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={config.duration_minutes}
                    onChange={(e) =>
                      update("duration_minutes", Number(e.target.value))
                    }
                  />
                </label>
              </div>
              <label>
                Tech stack{" "}
                <span className="label-note">Separate with commas</span>
                <input
                  value={config.tech_stack.join(",")}
                  onChange={(e) =>
                    update("tech_stack", e.target.value.split(","))
                  }
                  placeholder="Python, PostgreSQL, Docker"
                />
              </label>
              <label>Interview activities</label>
              <div className="activity-options">
                {["Technical", "Coding", "Behavioral", "Puzzles"].map(
                  (activity) => (
                    <button
                      key={activity}
                      type="button"
                      aria-pressed={config.activities.includes(activity)}
                      className={
                        config.activities.includes(activity)
                          ? "activity active"
                          : "activity"
                      }
                      onClick={() =>
                        update(
                          "activities",
                          config.activities.includes(activity)
                            ? config.activities.filter(
                                (item) => item !== activity,
                              )
                            : [...config.activities, activity],
                        )
                      }
                    >
                      {config.activities.includes(activity) && (
                        <Check size={14} />
                      )}
                      {activity}
                    </button>
                  ),
                )}
              </div>
            </>
          )}
          {tab === 1 && (
            <>
              <div className="field-intro">
                <AudioLines size={23} />
                <h3>Give your interviewer direction.</h3>
                <p>
                  Describe topics, follow-up behavior, pacing, and how to handle
                  coding time. The role and other structured settings will
                  accompany these instructions.
                </p>
              </div>
              <label>
                Interviewer instructions
                <textarea
                  className="prompt-input"
                  rows={10}
                  maxLength={20000}
                  value={config.interviewer_prompt}
                  onChange={(e) => update("interviewer_prompt", e.target.value)}
                />
              </label>
              <div className="inline-note">
                <Video size={17} />
                External meeting conversations stay in Teams, Meet, or Zoom.
                Coding and written inputs belong in Vouch.
              </div>
            </>
          )}
          {tab === 2 && (
            <>
              <label>
                Evaluator instructions
                <textarea
                  rows={5}
                  maxLength={20000}
                  value={config.evaluator_prompt}
                  onChange={(e) => update("evaluator_prompt", e.target.value)}
                />
              </label>
              <div className="rubric-heading">
                <h3>What matters to you?</h3>
                <span
                  className={weight === 100 ? "weight valid" : "weight invalid"}
                >
                  {weight}% / 100%
                </span>
              </div>
              <p className="field-help">
                Weights must total 100%. Describe the evidence behind each
                quality.
              </p>
              {config.criteria.map((criterion, index) => (
                <div className="criterion" key={index}>
                  <div className="criterion-row">
                    <label>
                      Quality
                      <input
                        maxLength={80}
                        value={criterion.name}
                        onChange={(e) =>
                          update(
                            "criteria",
                            config.criteria.map((item, i) =>
                              i === index
                                ? { ...item, name: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="weight-input">
                      Weight %
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={criterion.weight}
                        onChange={(e) =>
                          update(
                            "criteria",
                            config.criteria.map((item, i) =>
                              i === index
                                ? { ...item, weight: Number(e.target.value) }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <button
                      className="icon-button"
                      aria-label={`Remove criterion ${index + 1}`}
                      onClick={() =>
                        update(
                          "criteria",
                          config.criteria.filter((_, i) => i !== index),
                        )
                      }
                    >
                      <X size={17} />
                    </button>
                  </div>
                  <label className="sr-only" htmlFor={`guidance-${index}`}>
                    Rating guidance for criterion {index + 1}
                  </label>
                  <input
                    id={`guidance-${index}`}
                    value={criterion.guidance}
                    maxLength={2000}
                    placeholder="What should the evaluator look for?"
                    onChange={(e) =>
                      update(
                        "criteria",
                        config.criteria.map((item, i) =>
                          i === index
                            ? { ...item, guidance: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </div>
              ))}
              <button
                className="text-link"
                disabled={config.criteria.length >= 15}
                onClick={() =>
                  update("criteria", [
                    ...config.criteria,
                    { name: "", weight: 10, guidance: "" },
                  ])
                }
              >
                <Plus size={15} />
                Add quality
              </button>
            </>
          )}
          {tab === 3 && (
            <>
              <div className="inline-note">
                <ShieldCheck size={18} />
                These preferences are saved now. Resume collection, recording,
                and monitoring will activate with their integrations.
              </div>
              {switches.map((item) => (
                <label className="toggle-row" key={item.key}>
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.detail}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={config[item.key]}
                    onChange={(e) => toggle(item.key, e.target.checked)}
                  />
                  <span className="toggle" aria-hidden="true" />
                </label>
              ))}
              <p className="field-help">
                Every interview will retain a session record, including when
                recordings are disabled or unavailable. Proctoring observations
                remain separate from skill ratings.
              </p>
            </>
          )}
        </fieldset>
      </div>
      <div className="editor-footer">
        <span>
          <FileText size={14} />
          {readOnly ? "Published configuration" : "Saved as a draft"}
        </span>
        <div>
          <button
            className="button secondary"
            disabled={saving}
            onClick={onClose}
          >
            {readOnly ? "Close" : "Cancel"}
          </button>
          {tab < 3 && (
            <button
              className="button secondary"
              onClick={() => setTab(tab + 1)}
            >
              Next
              <ArrowRight size={14} />
            </button>
          )}
          {!readOnly && (
            <button
              className="button primary"
              disabled={saving}
              onClick={() => void save()}
            >
              {saving ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <Check size={15} />
              )}
              Save agent
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

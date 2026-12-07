"use client";
import { ArrowRight, Clock3, Code2, Sparkles } from "lucide-react";
import { AgentConfig, templates } from "@/lib/agents";

export function TemplateSection({
  onChoose,
  compact = false,
}: {
  onChoose: (config: AgentConfig) => void;
  compact?: boolean;
}) {
  return (
    <section className="templates-section">
      <div className="section-heading">
        <div>
          <h2>
            {compact ? "A little inspiration" : "Choose your starting point"}
          </h2>
          <p>Ready-to-customize configurations. Always yours to change.</p>
        </div>
        <span className="muted-label">{templates.length} TEMPLATES</span>
      </div>
      <div className="template-grid">
        {templates.map((template, i) => (
          <button
            className="template-card"
            key={template.title}
            onClick={() => onChoose(template.config)}
          >
            <span className={`template-icon color-${i}`}>
              {i === 2 ? <Sparkles size={22} /> : <Code2 size={22} />}
            </span>
            <small>{template.label}</small>
            <h3>
              {template.title}
              <ArrowRight size={16} />
            </h3>
            <p>{template.description}</p>
            <span className="template-duration">
              <Clock3 size={12} />
              {template.config.duration_minutes} min<span>·</span>
              {template.config.activities.join(" + ")}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

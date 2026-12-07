"use client";

import { useEffect, useState } from "react";
import { AudioLines, Loader2 } from "lucide-react";
import { api } from "@/lib/agents";

type SpeechStatus = {
  provider: string;
  model: string;
  language: "en";
  configured: boolean;
  native_streaming: boolean;
};
type Transcript = { text: string; language: "en"; duration_seconds: number };

export function SpeechCheck() {
  const [status, setStatus] = useState<SpeechStatus | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<SpeechStatus>("/speech/status", { signal: controller.signal })
      .then(setStatus)
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, []);
  async function transcribe() {
    if (!file) return;
    setError("");
    setTranscript(null);
    if (file.size > 2 * 1024 * 1024) {
      setError("Choose a WAV file smaller than 2 MiB.");
      return;
    }
    setBusy(true);
    try {
      setTranscript(
        await api<Transcript>("/speech/transcriptions?language=en", {
          method: "POST",
          headers: { "Content-Type": "audio/wav" },
          body: file,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="speech-check" aria-labelledby="speech-heading">
      <div className="section-heading">
        <h3 id="speech-heading">
          <AudioLines size={19} />
          English speech check
        </h3>
        <span className="pill">COHERE TRANSCRIBE 2.0 NANO</span>
      </div>
      <p>
        Check an English speech clip before connecting live interviews. Use a
        mono, 16 kHz, 16-bit PCM WAV file, up to 60 seconds and 2 MiB.
      </p>
      <p className="speech-status" role="status">
        {status
          ? status.configured
            ? "Endpoint configured. Availability is checked when you transcribe."
            : "Speech service not configured. Enable the optional Cohere Docker service or configure an existing endpoint."
          : "Checking speech configuration…"}
      </p>
      <label className="speech-file">
        English audio clip
        <input
          type="file"
          accept=".wav,audio/wav"
          disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setTranscript(null);
            setError("");
          }}
        />
      </label>
      <button
        className="button primary"
        disabled={!file || !status?.configured || busy}
        onClick={() => void transcribe()}
      >
        {busy ? (
          <Loader2 size={16} className="spin" />
        ) : (
          <AudioLines size={16} />
        )}
        {busy ? "Transcribing…" : "Transcribe English clip"}
      </button>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {transcript && (
        <div className="transcript-result" role="status">
          <strong>
            Transcript · English · {transcript.duration_seconds.toFixed(1)}s
          </strong>
          <p>{transcript.text || "No speech was transcribed."}</p>
        </div>
      )}
      <p className="field-help">
        Clips are sent to the configured speech service for processing. This
        check does not save audio or transcripts in Vouch. Live turn detection
        and text-to-speech are not connected yet.
      </p>
    </section>
  );
}

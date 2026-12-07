"""Offline English Chatterbox Nano speech for the live interviewer."""

import io
import os
import re
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response
from pydantic import BaseModel, ConfigDict, Field

voice_lock = threading.Lock()
MODEL_NAME = "Chatterbox Nano"
MODEL_FILES = (
    "t3_nano_v1.safetensors",
    "s3gen_meanflow.safetensors",
    "ve.safetensors",
    "conds.pt",
    "added_tokens.json",
    "merges.txt",
    "special_tokens_map.json",
    "tokenizer_config.json",
    "vocab.json",
)


def load_voice():
    directory = Path(os.getenv("CHATTERBOX_MODEL_DIR", ".models/chatterbox-nano"))
    missing = [name for name in MODEL_FILES if not (directory / name).is_file()]
    if missing:
        raise RuntimeError("Chatterbox Nano files missing; run scripts/prepare-voice.py first")
    import torch
    from chatterbox.tts_turbo import ChatterboxTurboTTS

    torch.set_num_threads(int(os.getenv("CHATTERBOX_THREADS", "4")))
    torch.set_num_interop_threads(1)
    return ChatterboxTurboTTS.from_local(directory, device="cpu", nano=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.voice = load_voice()
    yield
    del app.state.voice


app = FastAPI(title="Vouch local Chatterbox Nano voice", lifespan=lifespan)


class SpeakRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=1600)


def speech_segments(text: str, limit: int = 240) -> list[str]:
    """Keep long replies within Nano's generation budget and tags intact."""
    segments = []
    for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
        current = ""
        for word in re.findall(r"\[[^\]]+\]|\S+", sentence):
            if current and len(current) + len(word) + 1 > limit:
                segments.append(current)
                current = ""
            current = f"{current} {word}".strip()
        if current:
            segments.append(current)
    return segments


def synthesize_audio(voice, text: str) -> bytes:
    import numpy as np
    import soundfile as sf
    import torch

    output = io.BytesIO()
    with (
        torch.inference_mode(),
        sf.SoundFile(
            output, mode="w", samplerate=voice.sr, channels=1, format="WAV", subtype="PCM_16"
        ) as stream,
    ):
        segments = speech_segments(text)
        for index, segment in enumerate(segments):
            samples = voice.generate(segment).squeeze().cpu().numpy()
            if not samples.size or not np.isfinite(samples).all():
                raise RuntimeError("Chatterbox Nano produced invalid speech")
            stream.write(samples)
            if index < len(segments) - 1:
                stream.write(np.zeros(int(voice.sr * 0.12), dtype=np.float32))
    return output.getvalue()


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME, "voice": "builtin", "offline": True}


@app.post("/synthesize")
def synthesize(body: SpeakRequest):
    with voice_lock:
        audio = synthesize_audio(app.state.voice, body.text)
    return Response(audio, media_type="audio/wav")

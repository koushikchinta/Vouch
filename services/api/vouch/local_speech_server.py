"""Optional local-only Nano model server; requires requirements-offline.txt."""

import io
import os
import threading
import wave
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile

from vouch.offline_transcribe import DEFAULT_MODEL_DIR, OfflineTranscriber
from vouch.speech import MAX_AUDIO_BYTES, validate_wav

inference_lock = threading.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    transcriber = OfflineTranscriber(
        Path(os.getenv("COHERE_MODEL_DIR", str(DEFAULT_MODEL_DIR))),
        device=os.getenv("COHERE_DEVICE", "cpu"),
    )
    transcriber.load()
    app.state.transcriber = transcriber
    yield


app = FastAPI(title="Vouch offline Nano speech", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok", "language": "en", "offline": True}


@app.post("/v1/audio/transcriptions")
def transcribe(
    file: Annotated[UploadFile, File()],
    model: Annotated[Literal["cohere"], Form()] = "cohere",
    language: Annotated[Literal["en"], Form()] = "en",
    response_format: Annotated[Literal["json"], Form()] = "json",
):
    audio = file.file.read(MAX_AUDIO_BYTES + 1)
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Audio exceeds the 2 MiB upload limit")
    validate_wav(audio)
    import numpy as np

    with wave.open(io.BytesIO(audio), "rb") as recording:
        samples = np.frombuffer(recording.readframes(recording.getnframes()), dtype="<i2")
    samples = samples.astype(np.float32) / 32768.0
    # One loaded model per process; avoid overlapping inference and CPU oversubscription.
    with inference_lock:
        text = app.state.transcriber.transcribe_samples(samples)
    return {"text": text}

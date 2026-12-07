"""Offline neural English speech output for the live interviewer (Python 3.12)."""

import io
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response
from pydantic import BaseModel, ConfigDict, Field

voice_lock = threading.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    from kokoro_onnx import Kokoro

    directory = Path(os.getenv("KOKORO_MODEL_DIR", str(Path.cwd() / ".models" / "kokoro")))
    model = directory / "kokoro-v1.0.onnx"
    voices = directory / "voices-v1.0.bin"
    if not model.is_file() or not voices.is_file():
        raise RuntimeError(
            "Kokoro voice files are missing. Prepare the local voice before startup."
        )
    app.state.voice = Kokoro(str(model), str(voices))
    yield


app = FastAPI(title="Vouch local neural voice", lifespan=lifespan)


class SpeakRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=1600)


@app.get("/health")
def health():
    return {"status": "ok", "model": "Kokoro-82M", "voice": "af_heart", "offline": True}


@app.post("/synthesize")
def synthesize(body: SpeakRequest):
    import soundfile as sf

    with voice_lock:
        samples, sample_rate = app.state.voice.create(
            body.text, voice="af_heart", speed=1.0, lang="en-us"
        )
    output = io.BytesIO()
    sf.write(output, samples, sample_rate, format="WAV", subtype="PCM_16")
    return Response(output.getvalue(), media_type="audio/wav")

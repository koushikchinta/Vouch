"""English utterance transcription through Cohere Nano's local/OpenAI-compatible endpoint.

The model is not a native streaming recognizer. Call this adapter with completed
utterances from a future VAD/turn controller, rather than individual audio packets.
"""

import io
import os
import wave
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

router = APIRouter(prefix="/speech", tags=["speech"])
MAX_AUDIO_BYTES = 2 * 1024 * 1024
MAX_AUDIO_SECONDS = 60
DEFAULT_MODEL = "CohereLabs/cohere-transcribe-2.0-nano"


class Transcript(BaseModel):
    text: str
    language: Literal["en"] = "en"
    provider: Literal["cohere-transcribe"] = "cohere-transcribe"
    model: str
    duration_seconds: float


class SpeechStatus(BaseModel):
    provider: Literal["cohere-transcribe"] = "cohere-transcribe"
    model: str
    language: Literal["en"] = "en"
    configured: bool
    native_streaming: bool = False


def validate_wav(audio: bytes) -> float:
    try:
        with wave.open(io.BytesIO(audio), "rb") as recording:
            if (
                recording.getnchannels() != 1
                or recording.getframerate() != 16000
                or recording.getsampwidth() != 2
                or recording.getcomptype() != "NONE"
            ):
                raise HTTPException(422, "Use an uncompressed mono 16 kHz, 16-bit PCM WAV file")
            frames = recording.getnframes()
            duration = frames / 16000
            if not 0 < duration <= MAX_AUDIO_SECONDS:
                raise HTTPException(422, "Audio must contain between 0 and 60 seconds of speech")
            if len(recording.readframes(frames)) != frames * 2:
                raise HTTPException(422, "The WAV file is incomplete")
            return duration
    except (wave.Error, EOFError) as exc:
        raise HTTPException(422, "The upload is not a readable PCM WAV file") from exc


class CohereTranscriber:
    def __init__(
        self,
        base_url: str,
        model: str = DEFAULT_MODEL,
        api_key: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.transport = transport

    async def transcribe(self, audio: bytes, duration: float) -> Transcript:
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(90, connect=5), transport=self.transport
            ) as client:
                response = await client.post(
                    f"{self.base_url}/audio/transcriptions",
                    headers=headers,
                    data={"model": "cohere", "language": "en", "response_format": "json"},
                    files={"file": ("utterance.wav", audio, "audio/wav")},
                )
                response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise HTTPException(504, "Transcription timed out; please try again") from exc
        except httpx.HTTPError as exc:
            # Do not expose provider response bodies or credentials to the browser.
            raise HTTPException(502, "Cohere transcription service is unavailable") from exc
        try:
            body = response.json()
            if not isinstance(body, dict) or not isinstance(body.get("text"), str):
                raise ValueError("Missing transcript")
        except (ValueError, TypeError) as exc:
            raise HTTPException(502, "Cohere returned an invalid transcription response") from exc
        return Transcript(text=body["text"], model=self.model, duration_seconds=duration)


def get_transcriber() -> CohereTranscriber:
    base_url = os.getenv("STT_BASE_URL", "").strip()
    if not base_url:
        raise HTTPException(503, "Cohere speech service is not configured; set STT_BASE_URL")
    if not base_url.startswith(("http://", "https://")):
        raise HTTPException(503, "STT_BASE_URL must be an HTTP(S) URL")
    return CohereTranscriber(
        base_url=base_url,
        model=os.getenv("COHERE_STT_MODEL", DEFAULT_MODEL),
        api_key=os.getenv("STT_API_KEY"),
    )


@router.get("/status", response_model=SpeechStatus)
def speech_status():
    return SpeechStatus(
        model=os.getenv("COHERE_STT_MODEL", DEFAULT_MODEL),
        configured=bool(os.getenv("STT_BASE_URL", "").strip()),
    )


@router.post("/transcriptions", response_model=Transcript)
async def transcribe_utterance(
    request: Request,
    transcriber: Annotated[CohereTranscriber, Depends(get_transcriber)],
    language: Literal["en"] = "en",
):
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "audio/wav":
        raise HTTPException(415, "Send a WAV file as the request body with Content-Type: audio/wav")
    audio = bytearray()
    async for chunk in request.stream():
        if len(audio) + len(chunk) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "Audio exceeds the 2 MiB upload limit")
        audio.extend(chunk)
    payload = bytes(audio)
    duration = validate_wav(payload)
    return await transcriber.transcribe(payload, duration)

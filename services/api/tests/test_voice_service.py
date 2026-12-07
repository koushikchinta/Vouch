import io
import wave

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from vouch import local_voice_server as voice
from vouch import main
from vouch.database import Interview
from vouch.interviews import message


def wav_audio():
    output = io.BytesIO()
    with wave.open(output, "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(24000)
        stream.writeframes(b"\x00\x01" * 240)
    return output.getvalue()


def test_missing_nano_weights_fail_without_downloading(tmp_path, monkeypatch):
    monkeypatch.setenv("CHATTERBOX_MODEL_DIR", str(tmp_path))
    with pytest.raises(RuntimeError, match="prepare-voice.py"):
        voice.load_voice()


def test_long_replies_preserve_all_words_and_sound_tags():
    text = "Hmm... " + "word " * 200 + "[clear throat] Okay. [chuckle] Nice catch!"
    parts = voice.speech_segments(text)
    assert " ".join(parts).split() == text.split()
    assert all(len(part) <= 240 for part in parts)
    assert any("[clear throat]" in part for part in parts)
    assert any("[chuckle]" in part for part in parts)


def test_voice_service_preserves_fillers_and_returns_wav(monkeypatch):
    model = object()
    calls = []
    audio = wav_audio()
    monkeypatch.setattr(voice, "load_voice", lambda: model)

    def render(actual_model, text):
        assert actual_model is model
        calls.append(text)
        return audio

    monkeypatch.setattr(voice, "synthesize_audio", render)
    with TestClient(voice.app) as client:
        assert client.get("/health").json()["model"] == "Chatterbox Nano"
        response = client.post("/synthesize", json={"text": "Um, [chuckle] good catch."})
        assert response.status_code == 200
        assert response.headers["content-type"] == "audio/wav"
        assert response.content == audio
        assert client.post("/synthesize", json={"text": " "}).status_code == 422
        assert client.post("/synthesize", json={"text": "x" * 1601}).status_code == 422
    assert calls == ["Um, [chuckle] good catch."]


def test_readiness_reports_actual_voice_provider(client, monkeypatch):
    original_client = httpx.AsyncClient
    monkeypatch.setenv("STT_BASE_URL", "http://speech.test/v1")

    def handler(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": "lfm3:latest"}]})
        return httpx.Response(200, json={"status": "ok", "model": "Chatterbox Nano"})

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: original_client(**kwargs, transport=httpx.MockTransport(handler)),
    )
    data = client.get("/interviews/readiness").json()
    assert data["ready"]
    assert data["tts"] == {"model": "Chatterbox Nano", "ready": True}


def test_interview_speech_uses_cpu_timeout_and_replays_saved_audio(client, monkeypatch):
    session_id = client.post("/interviews", json={}).json()["id"]
    reply = message("assistant", "Hmm, let me check your code.")
    with Session(main.engine) as db:
        interview = db.get(Interview, session_id)
        interview.messages = [reply]
        db.commit()
    original_client = httpx.AsyncClient
    calls = []
    audio = wav_audio()
    monkeypatch.delenv("TTS_TIMEOUT_SECONDS", raising=False)

    def handler(request):
        assert request.extensions["timeout"]["read"] == 600
        assert request.extensions["timeout"]["connect"] == 5
        assert b"Hmm, let me check your code." in request.content
        calls.append(request.url.path)
        return httpx.Response(200, content=audio)

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: original_client(**kwargs, transport=httpx.MockTransport(handler)),
    )
    url = f"/interviews/{session_id}/speech/{reply['id']}"
    assert client.post(url).content == audio
    assert client.post(url).content == audio
    assert calls == ["/synthesize"]

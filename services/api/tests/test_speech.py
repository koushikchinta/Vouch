import io
import wave

import httpx
import pytest

from vouch.main import app
from vouch.speech import DEFAULT_MODEL, MAX_AUDIO_BYTES, CohereTranscriber, get_transcriber


def wav_bytes(seconds=1, *, channels=1, rate=16000, width=2):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as recording:
        recording.setnchannels(channels)
        recording.setframerate(rate)
        recording.setsampwidth(width)
        recording.writeframes(b"\x00" * int(seconds * rate) * channels * width)
    return buffer.getvalue()


def use_provider(handler):
    # Actual HTTP serialization/response handling; only the external service is mocked.
    provider = CohereTranscriber(
        "https://speech.example/v1", api_key="test-secret", transport=httpx.MockTransport(handler)
    )
    app.dependency_overrides[get_transcriber] = lambda: provider


def test_cohere_transcription_sends_english_and_preserves_verbatim_text(client):
    audio = wav_bytes()

    def handler(request):
        assert str(request.url) == "https://speech.example/v1/audio/transcriptions"
        assert request.headers["authorization"] == "Bearer test-secret"
        body = request.read()
        assert b'name="language"\r\n\r\nen\r\n' in body
        assert b'name="model"\r\n\r\ncohere\r\n' in body
        assert audio in body
        return httpx.Response(200, json={"text": "I, uh, would use PostgreSQL."})

    use_provider(handler)
    response = client.post(
        "/speech/transcriptions?language=en", content=audio, headers={"Content-Type": "audio/wav"}
    )
    assert response.status_code == 200
    assert response.json() == {
        "text": "I, uh, would use PostgreSQL.",
        "language": "en",
        "model": DEFAULT_MODEL,
        "provider": "cohere-transcribe",
        "duration_seconds": 1.0,
    }
    assert client.get("/agents").json() == []


def test_unconfigured_service_is_explicit(client, monkeypatch):
    monkeypatch.delenv("STT_BASE_URL", raising=False)
    assert client.get("/speech/status").json() == {
        "provider": "cohere-transcribe",
        "language": "en",
        "model": DEFAULT_MODEL,
        "configured": False,
        "native_streaming": False,
    }
    response = client.post("/speech/transcriptions", content=wav_bytes())
    assert response.status_code == 503
    assert "not configured" in response.json()["detail"]


@pytest.mark.parametrize("language", ["hi", "fr", "auto"])
def test_speech_rejects_other_language_settings(client, language):
    def handler(request):
        pytest.fail("Unsupported language must not reach the provider")

    use_provider(handler)
    assert (
        client.post(
            f"/speech/transcriptions?language={language}",
            content=wav_bytes(),
            headers={"Content-Type": "audio/wav"},
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "audio",
    [
        b"",
        b"not audio",
        wav_bytes(0),
        wav_bytes(rate=8000),
        wav_bytes(channels=2),
        wav_bytes(width=1),
        wav_bytes(61),
        wav_bytes()[:-20],
    ],
)
def test_invalid_audio_is_not_forwarded(client, audio):
    def handler(request):
        pytest.fail("Invalid WAV must not reach the provider")

    use_provider(handler)
    assert (
        client.post(
            "/speech/transcriptions", content=audio, headers={"Content-Type": "audio/wav"}
        ).status_code
        == 422
    )


def test_request_limits_and_content_type(client):
    use_provider(lambda request: pytest.fail("Invalid request reached the provider"))
    assert (
        client.post(
            "/speech/transcriptions",
            content=b"x" * (MAX_AUDIO_BYTES + 1),
            headers={"Content-Type": "audio/wav"},
        ).status_code
        == 413
    )
    assert (
        client.post(
            "/speech/transcriptions", content=wav_bytes(), headers={"Content-Type": "audio/mpeg"}
        ).status_code
        == 415
    )


@pytest.mark.parametrize("code", [401, 429, 500])
def test_provider_failures_do_not_leak_details(client, code):
    use_provider(lambda request: httpx.Response(code, text="sensitive upstream details"))
    response = client.post(
        "/speech/transcriptions", content=wav_bytes(), headers={"Content-Type": "audio/wav"}
    )
    assert response.status_code == 502
    assert "sensitive" not in response.text
    assert "test-secret" not in response.text


@pytest.mark.parametrize("body", [{}, {"text": 1}, ["unexpected"]])
def test_malformed_transcript_is_reported(client, body):
    use_provider(lambda request: httpx.Response(200, json=body))
    assert (
        client.post(
            "/speech/transcriptions", content=wav_bytes(), headers={"Content-Type": "audio/wav"}
        ).status_code
        == 502
    )


def test_speech_timeout_is_reported(client):
    def handler(request):
        raise httpx.ReadTimeout("test timeout", request=request)

    use_provider(handler)
    assert (
        client.post(
            "/speech/transcriptions", content=wav_bytes(), headers={"Content-Type": "audio/wav"}
        ).status_code
        == 504
    )


def test_endpoint_configuration(client, monkeypatch):
    monkeypatch.setenv("STT_BASE_URL", "https://speech.example/v1")
    monkeypatch.setenv("STT_API_KEY", "private-key")
    assert get_transcriber().api_key == "private-key"
    status = client.get("/speech/status").json()
    assert status["configured"]
    assert "private-key" not in str(status)
    monkeypatch.setenv("STT_BASE_URL", "file:///private")
    with pytest.raises(Exception) as caught:
        get_transcriber()
    assert caught.value.status_code == 503

import io
import wave

import pytest
from fastapi.testclient import TestClient

pytest.importorskip(
    "multipart", reason="Install requirements-offline.txt to test the optional server"
)
np = pytest.importorskip("numpy")


@pytest.fixture
def local_client(monkeypatch):
    import vouch.local_speech_server as server

    class FakeTranscriber:
        def __init__(self, model_dir, device):
            assert device == "cpu"

        def load(self):
            pass

        def transcribe_samples(self, samples):
            assert samples.dtype == np.float32
            assert samples.shape == (16000,)
            return "A local English transcript."

    monkeypatch.setattr(server, "OfflineTranscriber", FakeTranscriber)
    monkeypatch.setenv("COHERE_DEVICE", "cpu")
    with TestClient(server.app) as client:
        yield client


@pytest.fixture
def audio():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(16000)
        output.writeframes(b"\x00\x00" * 16000)
    return buffer.getvalue()


def test_local_server_decodes_waveform_and_reports_readiness(local_client, audio):
    assert local_client.get("/health").json()["offline"] is True
    response = local_client.post(
        "/v1/audio/transcriptions",
        files={"file": ("sample.wav", audio, "audio/wav")},
        data={"language": "en", "model": "cohere", "response_format": "json"},
    )
    assert response.status_code == 200
    assert response.json() == {"text": "A local English transcript."}


@pytest.mark.parametrize(
    "change", [{"language": "hi"}, {"model": "other"}, {"response_format": "text"}]
)
def test_local_server_rejects_unsupported_parameters(local_client, audio, change):
    assert (
        local_client.post(
            "/v1/audio/transcriptions",
            files={"file": ("sample.wav", audio)},
            data=change,
        ).status_code
        == 422
    )


def test_local_server_rejects_invalid_audio(local_client):
    assert (
        local_client.post(
            "/v1/audio/transcriptions",
            files={"file": ("sample.wav", b"not a wav")},
        ).status_code
        == 422
    )

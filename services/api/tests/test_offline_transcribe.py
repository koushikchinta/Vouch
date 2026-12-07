import os
import sys
from contextlib import nullcontext
from types import SimpleNamespace

import pytest

from vouch.offline_transcribe import MODEL_ID, MODEL_REVISION, OfflineTranscriber, download_model


def test_offline_inference_never_requests_remote_model_code(tmp_path, monkeypatch):
    (tmp_path / "config.json").write_text("{}")
    audio = tmp_path / "sample.wav"
    audio.write_bytes(b"audio is decoded by the mocked processor")
    calls = {}

    class Inputs(dict):
        def to(self, device, dtype):
            calls["input_device"] = device
            return self

    class Processor:
        def apply_transcription_request(self, source, **kwargs):
            assert source == str(audio)
            assert kwargs == {"language": "en", "transcript_mode": "verbatim"}
            return Inputs(audio_chunk_index=[0], input_features="fixture")

        def decode(self, outputs, **kwargs):
            assert kwargs == {"skip_special_tokens": True, "audio_chunk_index": [0]}
            return ["I, uh, would use PostgreSQL."]

    class Model:
        device = "cpu"
        dtype = "float32"

        def to(self, device):
            assert device == "cpu"
            return self

        def eval(self):
            return self

        def generate(self, **kwargs):
            return [1, 2]

    def load_processor(path, **kwargs):
        assert path == str(tmp_path)
        assert kwargs == {"local_files_only": True, "trust_remote_code": False}
        calls["processor"] = True
        return Processor()

    def load_model(path, **kwargs):
        assert path == str(tmp_path)
        assert kwargs["local_files_only"] is True
        assert kwargs["trust_remote_code"] is False
        calls["model"] = True
        return Model()

    for key in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY"):
        monkeypatch.setenv(key, "0")
    monkeypatch.setitem(
        sys.modules,
        "transformers",
        SimpleNamespace(
            AutoProcessor=SimpleNamespace(from_pretrained=load_processor),
            AutoModelForSpeechSeq2Seq=SimpleNamespace(from_pretrained=load_model),
        ),
    )
    monkeypatch.setitem(
        sys.modules,
        "torch",
        SimpleNamespace(
            inference_mode=nullcontext,
            float32="float32",
        ),
    )
    transcriber = OfflineTranscriber(tmp_path)
    assert transcriber.transcribe(audio) == "I, uh, would use PostgreSQL."
    assert calls == {"model": True, "processor": True, "input_device": "cpu"}
    assert os.environ["HF_HUB_OFFLINE"] == "1"
    assert os.environ["TRANSFORMERS_OFFLINE"] == "1"
    assert os.environ["HF_HUB_DISABLE_TELEMETRY"] == "1"


def test_missing_weights_do_not_trigger_downloads(tmp_path):
    with pytest.raises(FileNotFoundError, match="--download"):
        OfflineTranscriber(tmp_path).load()


def test_audio_must_be_a_local_file(tmp_path):
    with pytest.raises(FileNotFoundError, match="local audio"):
        OfflineTranscriber(tmp_path).transcribe(tmp_path / "missing.wav")


def test_explicit_download_pins_the_nano_checkpoint(tmp_path, monkeypatch):
    calls = {}
    monkeypatch.setitem(
        sys.modules,
        "huggingface_hub",
        SimpleNamespace(
            snapshot_download=lambda **kwargs: calls.update(kwargs),
        ),
    )
    download_model(tmp_path)
    assert calls["repo_id"] == MODEL_ID == "CohereLabs/cohere-transcribe-2.0-nano"
    assert calls["revision"] == MODEL_REVISION
    assert calls["local_dir"] == str(tmp_path)
    assert "model.safetensors" in calls["allow_patterns"]
    assert "tests/*" in calls["ignore_patterns"]

"""Local English-only transcription with Cohere Transcribe 2 Nano.

Model downloads are an explicit preparation step. Normal inference uses only
local checkpoint files and disables Hugging Face network access.
"""

import argparse
import os
from pathlib import Path

MODEL_ID = "CohereLabs/cohere-transcribe-2.0-nano"
MODEL_REVISION = "5c711e69110b7a9759876fe2e1ad4d831ab7bdc8"
DEFAULT_MODEL_DIR = Path(
    os.getenv("COHERE_MODEL_DIR", str(Path.cwd() / ".models" / "cohere-transcribe-2.0-nano"))
)


def download_model(model_dir: Path) -> None:
    from huggingface_hub import snapshot_download

    snapshot_download(
        repo_id=MODEL_ID,
        revision=MODEL_REVISION,
        local_dir=str(model_dir),
        allow_patterns=[
            "*.json",
            "*.jinja",
            "model.safetensors",
            "alignment_tokenizer/*",
        ],
        ignore_patterns=["tests/*", "assets/*"],
    )


class OfflineTranscriber:
    def __init__(self, model_dir: Path = DEFAULT_MODEL_DIR, device: str = "cpu"):
        self.model_dir = model_dir
        self.device = device
        self.processor = None
        self.model = None

    def load(self) -> None:
        if self.model is not None:
            return
        if not (self.model_dir / "config.json").is_file():
            raise FileNotFoundError(
                "Local model is missing. Run with --download while online first."
            )
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        self.processor = AutoProcessor.from_pretrained(
            str(self.model_dir), local_files_only=True, trust_remote_code=False
        )
        self.model = (
            AutoModelForSpeechSeq2Seq.from_pretrained(
                str(self.model_dir),
                local_files_only=True,
                trust_remote_code=False,
                dtype=torch.float32 if self.device == "cpu" else "auto",
            )
            .to(self.device)
            .eval()
        )

    def transcribe(self, audio_path: Path) -> str:
        if not audio_path.is_file():
            raise FileNotFoundError("Supply a local audio file; URLs are not accepted")
        return self._transcribe(str(audio_path))

    def transcribe_samples(self, samples) -> str:
        """Accept a local, mono 16 kHz waveform (validated by the HTTP boundary)."""
        return self._transcribe(samples)

    def _transcribe(self, source) -> str:
        self.load()
        import torch

        inputs = self.processor.apply_transcription_request(
            source, language="en", transcript_mode="verbatim"
        ).to(self.model.device, dtype=self.model.dtype)
        with torch.inference_mode():
            outputs = self.model.generate(**inputs)
        return self.processor.decode(
            outputs, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"]
        )[0]


def main() -> None:
    parser = argparse.ArgumentParser(description="Offline English transcription with Cohere Nano")
    parser.add_argument("audio", nargs="?", type=Path, help="Local audio file to transcribe")
    parser.add_argument("--model-dir", type=Path, default=DEFAULT_MODEL_DIR)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    parser.add_argument(
        "--download", action="store_true", help="Download the pinned model while online"
    )
    arguments = parser.parse_args()
    if not arguments.download and arguments.audio is None:
        parser.error("Supply a local audio file or use --download")
    try:
        if arguments.download:
            download_model(arguments.model_dir)
            print(f"Downloaded {MODEL_ID} to {arguments.model_dir}")
        if arguments.audio is not None:
            print(
                OfflineTranscriber(arguments.model_dir, arguments.device).transcribe(
                    arguments.audio
                )
            )
    except (ImportError, FileNotFoundError, OSError, RuntimeError) as exc:
        parser.exit(1, f"Offline transcription failed: {exc}\n")


if __name__ == "__main__":
    main()

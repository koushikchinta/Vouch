"""Download a pinned Chatterbox Nano checkpoint once for offline runtime use."""

import os
from pathlib import Path

from huggingface_hub import snapshot_download

revision = "71ccd1d0081b430592cea481f4307e764e07bc64"
root = Path(
    os.getenv(
        "CHATTERBOX_MODEL_DIR",
        str(Path(__file__).resolve().parents[1] / ".models" / "chatterbox-nano"),
    )
)
files = [
    "t3_nano_v1.safetensors",
    "s3gen_meanflow.safetensors",
    "ve.safetensors",
    "conds.pt",
    "added_tokens.json",
    "merges.txt",
    "special_tokens_map.json",
    "tokenizer_config.json",
    "vocab.json",
]
snapshot_download(
    "ResembleAI/chatterbox-nano",
    revision=revision,
    local_dir=root,
    allow_patterns=files,
    max_workers=2,
)
print(f"Chatterbox Nano ready: {root}")

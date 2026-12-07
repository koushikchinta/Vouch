"""Download verified Kokoro voice files once; runtime inference stays local."""

import hashlib
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1] / ".models" / "kokoro"
root.mkdir(parents=True, exist_ok=True)
files = {
    "kokoro-v1.0.onnx": "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
for name, expected in files.items():
    destination = root / name
    if (
        destination.is_file()
        and hashlib.file_digest(destination.open("rb"), "sha256").hexdigest()
        == expected
    ):
        print(f"Ready: {name}")
        continue
    temporary = destination.with_suffix(destination.suffix + ".partial")
    digest = hashlib.sha256()
    url = f"https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/{name}"
    with urlopen(url, timeout=120) as source, temporary.open("wb") as output:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
            output.write(chunk)
    if digest.hexdigest() != expected:
        temporary.unlink()
        raise RuntimeError(f"Voice file checksum mismatch: {name}")
    temporary.replace(destination)
    print(f"Ready: {name}")

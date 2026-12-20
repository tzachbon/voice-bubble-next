"""Verify the exact local voice files, including existing installs of the right size."""

import hashlib
import json
from pathlib import Path

from freefall.audio.local_speech import MODELS, model_dir


def verify():
    manifest = json.loads(
        (Path(__file__).resolve().parents[1] / "models.json").read_text()
    )
    directory = model_dir("whisper:small")
    files = {
        directory / name: digest
        for name, (_, _, digest) in MODELS["whisper:small"].files.items()
    }
    files.update(
        {
            directory.parent / name: digest
            for name, digest in manifest["artifacts"][2]["files"].items()
        }
    )
    for path, sha in files.items():
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != sha:
                raise ValueError("Voice model hash mismatch: " + path.name)


if __name__ == "__main__":
    verify()

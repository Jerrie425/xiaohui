"""Small, data-only voice profiles. No dynamic imports from the user data tree."""

import hashlib
import json
from pathlib import Path
import re
import wave

ENGINE = Path.home() / "Library/Application Support/XiaohuiOpen/voice/1"
SPEAKERS = ENGINE / "voices"
ID = re.compile(r"v_[0-9a-f]{32}")
RATE = 24000


def digest(file):
    with file.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def voice_dir(speaker, parent=None):
    parent = SPEAKERS if parent is None else parent
    if not isinstance(speaker, str) or not ID.fullmatch(speaker):
        raise ValueError("speaker")
    folder = parent / speaker
    if parent.is_symlink() or folder.is_symlink():
        raise ValueError("voice directory")
    return folder


def check_file(path, size):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= size:
        raise ValueError("profile file")


def read_profile(speaker, parent=None):
    folder = voice_dir(speaker, parent)
    manifest = folder / "manifest.json"
    check_file(manifest, 8192)
    data = json.loads(manifest.read_text())
    if (
        not isinstance(data, dict)
        or data.get("version") != 1
        or data.get("id") != speaker
        or data.get("consent") is not True
        or data.get("mode") not in ("quick", "tune")
    ):
        raise ValueError("profile")
    ref = folder / "reference.wav"
    check_file(ref, 900_000)
    if digest(ref) != data.get("referenceHash"):
        raise ValueError("reference digest")
    with wave.open(str(ref), "rb") as w:
        if (
            w.getnchannels() != 1
            or w.getframerate() != RATE
            or w.getsampwidth() != 2
            or not 2 * RATE <= w.getnframes() <= 14 * RATE
        ):
            raise ValueError("reference wave format")
    weights = None
    if data["mode"] == "tune":
        weights = folder / "adapter.safetensors"
        check_file(weights, 4_000_000)
        if digest(weights) != data.get("adapterHash"):
            raise ValueError("adapter digest")
    return ref, weights

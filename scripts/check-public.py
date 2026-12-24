"""Check the Git index before publication. No network, no matched text in errors."""

import hashlib
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = {
    "qingyu-ask.wav": "34df0e03828596527ff6cc67ab36507f6097e3a9e4bc82aef9618ce7cdfcd6fe",
    "qingyu-bright.wav": "21206ae7d4e370e596a19a8211223253287179323268d77989df449ea77739de",
    "qingyu-calm.wav": "348a811dbd37e6ed68f15e584b84f65ece3b15e4df17ef8df7fb29895167bd76",
    "qingyu-reflect.wav": "90d872209b357394ada2a39ab5f5cb105ecc883bd5f9091d8fc2746120d3deb6",
    "qingyu.wav": "029fac0dbefa89b0282d7252ec4f60abd15dceac530e523b872aa5f615f7f9c0",
}
PATTERNS = {
    "home path": rb"(?:/(?:Users|home)/|[a-z]:\\Users\\)[^/\s\\]+[/\\]",
    "WeChat identifier": rb"\bwxid_[a-zA-Z0-9_-]{6,}",
    "API key": rb"(?<![\w-])(?:sk-[\w-]{18,}|gh[pousr]_[\w-]{24,}|github_pat_[\w-]{32,}|AIza[\w-]{32,})",
    "authorization": rb"Bearer\s+[\w.~+-]{24,}",
    "private key": rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----",
    "credential in URL": rb"https?://[^/\s:@]+:[^/\s]+@",
}
FORBIDDEN = re.compile(
    r"(?:^|/)(?:\.env(?:\..*)?|\.DS_Store|voices|datasets|recordings|checkpoints|\.venv|node_modules|target)(?:/|$)"
    r"|\.(?:db(?:-wal|-shm)?|sqlite\d*|log|p12|pem|key|wca|zip|dmg|gguf|safetensors|pt|pth|m4a|caf|mp3|aiff?|flac|np[yz])$",
    re.IGNORECASE,
)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def examine(path, raw):
    p = PurePosixPath(path)
    if FORBIDDEN.search(path):
        yield "local data or generated file"
    if len(raw) > 5 * 1024**2:
        yield "oversized file"
    if p.suffix.lower() == ".wav":
        if str(p.parent) != "scripts/voice" or hashlib.sha256(
            raw
        ).hexdigest() != REFERENCE.get(p.name):
            yield "unreviewed audio"
        return
    for label, pattern in PATTERNS.items():
        if re.search(pattern, raw, flags=re.IGNORECASE):
            yield label
    if b"\0" in raw:
        if not (
            path
            in {
                "assets/readme/demo.gif",
                "assets/readme/demo.png",
                "assets/readme/welcome.png",
                "assets/readme/chats.png",
                "assets/readme/memory.png",
                "assets/readme/chats.en.png",
            }
            or (
                str(p.parent) == "src-tauri/icons"
                and p.suffix in {".png", ".ico", ".icns"}
            )
        ):
            yield "unexpected binary"
        return
    try:
        raw.decode("utf-8")
    except UnicodeError:
        yield "non-UTF-8 text"


def main():
    errors = []
    entries = [e for e in git("ls-files", "--stage", "-z").split(b"\0") if e]
    if not entries:
        raise SystemExit(
            "Nothing staged or tracked. Review and stage the intended files first."
        )
    for entry in entries:
        meta, encoded = entry.split(b"\t", 1)
        mode, obj, stage = meta.decode().split()
        path = encoded.decode()
        if mode not in {"100644", "100755"} or stage != "0":
            errors.append((path, "symlink, submodule or unresolved conflict"))
            continue
        for reason in examine(path, git("cat-file", "blob", obj)):
            errors.append((path, reason))
    if errors:
        for path, reason in errors:
            print(f"Review {path!r} ({reason})", file=sys.stderr)
        return 1
    print(
        f"Checked {len(entries)} files in the Git index. Review all text and media before publishing."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Transcribe at most one minute of a manually selected clip offline.

Reads mono float32 PCM on stdin, returns JSON only. No arbitrary paths.
"""

import json
import os
from pathlib import Path
import sys


def transcript(audio, rate, recognizer, *, timestamps=False):
    import numpy as np

    if (
        not 8000 <= rate <= 192000
        or not 0 < len(audio) <= rate * 60
        or not np.isfinite(audio).all()
    ):
        raise ValueError("invalid input")
    parts = []
    start = 0
    while start < len(audio):
        end = min(len(audio), start + rate * 16)
        if end < len(audio):
            hop = rate // 40
            lo = end - rate * 3
            window = audio[lo:end]
            frames = window[: (len(window) // hop) * hop].reshape(-1, hop)
            levels = np.mean(frames**2, axis=1)
            end = (
                lo
                + int(np.argmin(np.convolve(levels, np.ones(5), mode="valid")) + 2)
                * hop
            )
        chunk = audio[start:end]
        if len(chunk) > rate // 5 and np.max(np.abs(chunk)) > 0.004:
            text = recognizer(chunk, rate, language=None).strip()
            if text:
                stamp = f"[{start/rate:.1f}–{end/rate:.1f}s] " if timestamps else ""
                parts.append(stamp + text)
        start = end
    return "\n".join(parts)[:3900]


if __name__ == "__main__":
    rate = int(sys.argv[1])
    if not 8000 <= rate <= 192000:
        raise ValueError("rate")
    buf = sys.stdin.buffer.read(4 * 60 * rate + 1)
    if not buf or len(buf) > 4 * 60 * rate or len(buf) % 4:
        raise ValueError("input")
    with os.fdopen(os.dup(1), "wb") as dest:
        os.dup2(2, 1)
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from render import recognize
        import numpy as np

        text = transcript(
            np.frombuffer(buf, dtype="<f4"),
            rate,
            recognize,
            timestamps=sys.argv[2:] == ["--timestamps"],
        )
        dest.write(json.dumps({"text": text}, ensure_ascii=False).encode("utf8"))

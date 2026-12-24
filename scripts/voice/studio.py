"""Import authorized local recordings. Run from the app through a private pipe."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import wave

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ.update(
    HF_HUB_OFFLINE="1",
    TRANSFORMERS_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    TOKENIZERS_PARALLELISM="false",
)
from profiles import ENGINE, RATE, SPEAKERS, digest, voice_dir
import numpy as np

MAX_LENGTH = 720
MAX_FILES = 24
MAX_BYTES = 350 * 1024 * 1024
FRAME = RATE // 50
FORMATS = {".wav", ".m4a", ".mp3", ".aiff", ".aif", ".flac", ".caf"}


class InputError(Exception):
    """A public error message. Do not put source names, samples or text here."""


def emit(**event):
    print(json.dumps(event, ensure_ascii=False, allow_nan=False), flush=True)


def progress(stage, done, total):
    emit(stage=stage, done=done, total=total)


def validate(request):
    if not isinstance(request, dict) or request.get("consent") is not True:
        raise InputError("请先确认你有权合成和使用这段声音。")
    name = request.get("name")
    if (
        not isinstance(name, str)
        or not 1 <= len(name.strip()) <= 32
        or re.search(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", name)
    ):
        raise InputError("请填写 1 到 32 个字的音色名称。")
    if request.get("mode") not in ("quick", "tune"):
        raise InputError("请选择快速体验或本机微调。")
    try:
        target = voice_dir(request.get("id"), SPEAKERS)
    except ValueError:
        raise InputError("音色编号无效，请重新创建。") from None
    if target.exists():
        raise InputError("音色已经存在，请重新创建。")
    files = request.get("files")
    if not isinstance(files, list) or not 1 <= len(files) <= MAX_FILES:
        raise InputError("请选择 1 至 24 个音频文件。")
    paths = []
    size = 0
    for item in files:
        if not isinstance(item, str) or "\x00" in item:
            raise InputError("录音路径无效，请重新选择。")
        path = Path(item)
        if (
            not path.is_absolute()
            or path.suffix.lower() not in FORMATS
            or path.is_symlink()
            or not path.is_file()
        ):
            raise InputError("请重新选择本机的 WAV、M4A、MP3、AIFF、FLAC 或 CAF 文件。")
        size += path.stat().st_size
        if size > MAX_BYTES:
            raise InputError("录音总大小请控制在 350 MB 以内。")
        paths.append(path)
    return target, name.strip(), paths


def convert(source, output, seconds_left):
    # The native picker checks the decoded duration before authorizing import.
    try:
        subprocess.run(
            [
                "/usr/bin/afconvert",
                "-f",
                "WAVE",
                "-d",
                f"LEI16@{RATE}",
                "-c",
                "1",
                str(source),
                str(output),
            ],
            check=True,
            timeout=80,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(str(output), "rb") as w:
            if (
                w.getsampwidth() != 2
                or w.getframerate() != RATE
                or w.getnchannels() != 1
                or w.getnframes() < FRAME
            ):
                raise InputError("请换用常规的 PCM WAV 或 M4A 录音。")
            if w.getnframes() > int((seconds_left + 0.05) * RATE):
                raise InputError("录音总时长请控制在 12 分钟以内。")
            samples = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
        return samples.astype(np.float32) / 32768
    except (wave.Error, EOFError, OSError, subprocess.SubprocessError):
        raise InputError("无法解码录音，请检查格式或导出为 WAV 后重试。") from None
    finally:
        output.unlink(missing_ok=True)


def segments(x):
    """Cut near short pauses, trim edges and reject silent or clipped segments."""
    x = x[: x.size // FRAME * FRAME]
    if x.size < RATE * 2:
        return
    x = x - x.mean()
    rms = np.sqrt(np.mean(np.square(x.reshape(-1, FRAME)), axis=1))
    foreground = float(np.percentile(rms, 95))
    if not np.isfinite(foreground) or foreground < 0.003:
        return
    active = rms > max(0.001, foreground * 0.07)
    if active.sum() < 60:
        return
    a = max(0, np.argmax(active) - 5)
    stop = min(len(active), len(active) - np.argmax(active[::-1]) + 7)
    while a < stop:
        if stop - a <= 560:
            b = stop
        else:
            lo, hi = a + 220, min(a + 500, stop - 130)
            distance = np.abs(np.arange(lo, hi) - (a + 360)) / 200
            pauses = np.convolve(rms[lo:hi], np.ones(5) / 5, mode="same")
            b = lo + int(np.argmin(pauses + distance * foreground * 0.04))
        voiced = np.flatnonzero(active[a:b])
        if voiced.size >= 65:
            start, end = max(a, a + voiced[0] - 4), min(b, a + voiced[-1] + 7)
            y = x[start * FRAME : end * FRAME].copy()
            if (
                y.size >= RATE * 2
                and voiced.size / (end - start) >= 0.28
                and np.mean(np.abs(y) >= 0.997) < 0.018
            ):
                y *= min(0.86 / np.max(np.abs(y)), 20)
                edge = np.linspace(0, 1, 240, dtype=np.float32)
                y[:240] *= edge
                y[-240:] *= edge[::-1]
                yield y, abs(y.size / RATE - 6) + 3 * (1 - voiced.size / (end - start))
        a = b


def save(path, x):
    with wave.open(str(path), "wb") as w:
        w.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        w.writeframes((x * 32767).astype("<i2").tobytes())


@contextmanager
def workspace():
    if SPEAKERS.is_symlink():
        raise InputError("音色目录不可用。")
    SPEAKERS.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (SPEAKERS / ".import.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise InputError("已有训练任务正在进行。") from None
        for stale in SPEAKERS.glob(".import-*"):
            if stale.is_dir() and not stale.is_symlink():
                shutil.rmtree(stale)
        with tempfile.TemporaryDirectory(dir=SPEAKERS, prefix=".import-") as parent:
            yield Path(parent)


def transcribe(candidates, folder, tune):
    import render
    import mlx.core as mx

    accepted = []
    seconds = 0.0
    try:
        for i, (samples, _) in enumerate(candidates):
            progress("transcribing", i, len(candidates))
            text = render.recognize(samples, RATE, language=None).strip()
            if (
                len(re.sub(r"[\W_]+", "", text)) < 2
                or len(text) > 140
                or re.search(r"(..{0,7})\1{5,}", text)
            ):
                continue
            path = folder / f"clip-{i}.wav"
            save(path, samples)
            seconds += len(samples) / RATE
            accepted.append((path, text))
            if not tune:
                break
    finally:
        render.checker.cache_clear()
        mx.clear_cache()
    if not accepted:
        raise InputError("没能听清人声，请选一段清楚、无配乐的单人说话录音。")
    if tune and (len(accepted) < 4 or seconds < 30):
        raise InputError(
            "可用语音不足 30 秒或 4 段。请增加几段不同内容的单人录音，建议 1 至 5 分钟。"
        )
    return accepted, seconds


def create(request):
    os.umask(0o077)
    target, name, paths = validate(request)
    tune = request["mode"] == "tune"
    with workspace() as work:
        stage = work / "output"
        stage.mkdir(mode=0o700)
        seen, candidates = set(), []
        elapsed = 0.0
        for i, path in enumerate(paths):
            progress("preparing", i, len(paths))
            samples = convert(path, work / "decoded.wav", MAX_LENGTH - elapsed)
            elapsed += len(samples) / RATE
            for part, score in segments(samples):
                key = hashlib.sha256(part.tobytes()).digest()
                if key not in seen and (tune or len(part) >= 2.8 * RATE):
                    candidates.append((part, score))
                    seen.add(key)
        candidates.sort(key=lambda item: item[1])
        if not candidates:
            raise InputError(
                "没有找到清晰的连续人声，请换一段 5 秒以上、无配乐的录音。"
            )
        if tune and sum(len(y) for y, _ in candidates) < 30 * RATE:
            raise InputError("去重和去静音后不足 30 秒，请增加不同内容的录音。")
        clips, seconds = transcribe(candidates if tune else candidates[:4], work, tune)
        ref = stage / "reference.wav"
        shutil.copyfile(clips[0][0], ref)
        data = {
            "version": 1,
            "id": target.name,
            "name": name,
            "mode": request["mode"],
            "consent": True,
            "created": int(time.time()),
            "seconds": round(seconds, 1),
            "clips": len(clips),
            "referenceHash": digest(ref),
        }
        if tune:
            from mlx_audio.tts.utils import load_model
            import adapt
            import render

            if cadence := render.learn_cadence(clips):
                data["cadence"] = cadence
            progress("encoding", 0, len(clips))
            weights = stage / "adapter.safetensors"
            model = load_model(str(ENGINE / "qingyu"))
            data["metrics"] = adapt.fit(model, clips, ref, weights, progress)
            data["adapterHash"] = digest(weights)
        progress("saving", 0, 1)
        (stage / "manifest.json").write_text(
            json.dumps(data, ensure_ascii=False, allow_nan=False)
        )
        if target.exists():
            raise InputError("音色已存在。")
        stage.rename(target)
    emit(stage="complete", done=1, total=1, id=target.name)


def interrupted(*_):
    raise KeyboardInterrupt


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupted)
    try:
        create(json.loads(sys.stdin.buffer.readline(128 * 1024)))
    except InputError as err:
        emit(error=str(err))
        sys.exit(2)
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception:
        emit(error="本机处理失败，请检查语音包和剩余空间，或换一段录音。")
        sys.exit(1)

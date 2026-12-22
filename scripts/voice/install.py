"""Verify or resume a pinned download. Run with bootstrap.sh on Apple silicon."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

FOLDER = Path(__file__).resolve().parent
ROOT = Path.home() / "Library/Application Support/XiaohuiOpen/voice/1"
MODELS = {
    "qingyu": (
        "mlx-community/VoxCPM2-4bit",
        "dc9e5c187858da5f4a13dc4c247e297339216381",
    ),
    "proofread": (
        "mlx-community/Qwen3-ASR-0.6B-4bit",
        "313d850181767edf09f00a9c289becca70e58cd0",
    ),
}


def progress(**event):
    print(json.dumps(event), flush=True)


def valid(path, expected):
    if not path.is_file() or path.is_symlink():
        return False
    with path.open("rb") as fp:
        return hashlib.file_digest(fp, "sha256").hexdigest() == expected


def fetch(url, target, digest):
    if valid(target, digest):
        return
    temp = target.with_suffix(target.suffix + ".partial")
    if temp.is_symlink():
        raise ValueError("invalid download path")
    if not valid(temp, digest):
        for attempt in range(2):
            result = subprocess.run(
                [
                    "/usr/bin/curl",
                    "-q",
                    "--fail",
                    "--silent",
                    "--location",
                    "--proto",
                    "=https",
                    "--proto-redir",
                    "=https",
                    "--connect-timeout",
                    "25",
                    "--speed-limit",
                    "512",
                    "--speed-time",
                    "90",
                    "--retry",
                    "3",
                    "--continue-at",
                    "-",
                    "--output",
                    temp,
                    url,
                ],
                check=False,
            )
            if valid(temp, digest):
                break
            if result.returncode not in (0, 33):
                raise OSError("network")
            temp.unlink(missing_ok=True)
        else:
            raise ValueError("digest")
    temp.replace(target)


def install(base):
    os.umask(0o077)
    base.mkdir(exist_ok=True, parents=True, mode=0o700)
    ready = base / "ready-v1"
    ready.unlink(missing_ok=True)
    for name, (repo, revision) in MODELS.items():
        folder = base / name
        if folder.is_symlink():
            raise ValueError("unexpected directory")
        folder.mkdir(exist_ok=True, mode=0o700)
        hashes = json.loads((FOLDER / f"{name}.json").read_text())
        for done, (file, digest) in enumerate(hashes.items()):
            progress(stage=name, done=done, total=len(hashes))
            fetch(
                f"https://huggingface.co/{repo}/resolve/{revision}/{file}",
                folder / file,
                digest,
            )
        progress(stage=name, done=len(hashes), total=len(hashes))
    # Check native extensions before advertising a usable installation.
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    from mlx_audio.tts.utils import load_model as tts
    from mlx_audio.stt.utils import load_model as stt
    import mlx.core as mx
    import scipy.signal

    if not tts or not stt or not mx.metal.is_available():
        raise RuntimeError("no MLX")
    ready.write_text("1\n")
    progress(stage="complete", done=1, total=1)


if __name__ == "__main__":
    try:
        install(ROOT)
    except OSError:
        progress(error="下载未完成，请检查网络和剩余磁盘空间，再点安装可接着下载。")
        sys.exit(1)
    except ValueError:
        progress(error="模型校验失败，请重试或检查语音目录。")
        sys.exit(1)
    except Exception:
        progress(error="本机语音组件未能加载，请检查 macOS 版本和芯片。")
        sys.exit(1)

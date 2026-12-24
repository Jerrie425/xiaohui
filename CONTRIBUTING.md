# 参与贡献 · Contributing

欢迎提交能复现的问题、文档改进和小范围改动。请使用虚构的联系人、消息和样例。请勿提交个人录音、音色目录、微信截图、API 密钥、聊天数据库、真实日志或模型权重。涉及误发或隐私泄露的情况，请看[安全说明](SECURITY.md)。

We welcome focused fixes, reproducible reports and documentation improvements. Use fictional data only. Keep credentials, real chats, private recordings, generated speaker profiles and downloaded checkpoints out of Git. For privacy or delivery incidents, read the [reporting guide](SECURITY.md).

## Structure

| Path | Purpose |
| --- | --- |
| `src/` | React UI, per-chat controls, scheduling, reply splitting and delivery state |
| `src-tauri/` | Tauri window lifecycle, local process bridge, macOS Accessibility and Voice Studio |
| `backend/` | FastAPI sidecar, SQLite, model clients, local context retrieval and optional search |
| `scripts/voice/` | Pinned installer, audio preparation, local LoRA training, synthesis and tests |
| `docs/prompts/` | Editable templates included in the app at build time |
| `scripts/demo/` | Offline recording harness for the README |

## Local checks

Use an Apple silicon Mac with the [build prerequisites](README.en.md#build-from-source) and Google Chrome. The UI tests use a fake native bridge and a temporary database. They never send a WeChat message or make a paid model request.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-mac.txt
pnpm install --frozen-lockfile
pnpm build
python -B scripts/verify-isolation.py
for test in scripts/*.test.mjs; do node "$test" || exit 1; done
```

To check WebKit separately, use the same environment.

```bash
python -m playwright install webkit
XIAOHUI_TEST_BROWSER=webkit python -B scripts/verify-isolation.py
```

Compile the native message and window geometry fixtures without attaching to WeChat.

```bash
checks=$(mktemp -d)
xcrun swiftc -target arm64-apple-macosx15.0 \
  src-tauri/WeChat.swift src-tauri/VoiceStudio.swift src-tauri/Media.swift src-tauri/QuickVoice.swift scripts/geometry/main.swift \
  -o "$checks/geometry"
"$checks/geometry"
xcrun swiftc -target arm64-apple-macosx15.0 \
  src-tauri/WeChat.swift src-tauri/VoiceStudio.swift src-tauri/Media.swift src-tauri/QuickVoice.swift scripts/quick/main.swift \
  -o "$checks/quick"
"$checks/quick"
xcrun swiftc -target arm64-apple-macosx15.0 \
  src-tauri/WeChat.swift src-tauri/VoiceStudio.swift src-tauri/Media.swift src-tauri/QuickVoice.swift scripts/material/main.swift \
  -o "$checks/material"
"$checks/material"
```

After installing the voice pack in Voice Studio, run the speech checks from the project root. This uses the installed runtime read-only and temporary profiles. Pass a second argument to the last command only if you have permission to use that recording for local training.

```bash
engine="$HOME/Library/Application Support/XiaohuiOpen/voice/1"
"$engine/python/bin/python3" -B -m unittest discover -s scripts/voice -p 'test_*.py'
checks=$(mktemp -d)
xcrun swiftc -target arm64-apple-macosx15.0 \
  src-tauri/VoiceStudio.swift scripts/studio/main.swift -o "$checks/studio"
"$checks/studio" "$engine"
```

To exercise the voice worker without sending anything, use the same temporary folder and engine. The first invocation checks the pipe with synthetic fixtures. The second checks the installed model and reports synthesis time. Neither contacts WeChat.

```bash
xcrun swiftc -target arm64-apple-macosx15.0 \
  src-tauri/WeChat.swift src-tauri/VoiceStudio.swift src-tauri/Media.swift src-tauri/QuickVoice.swift scripts/voice-worker/main.swift \
  -o "$checks/voice-worker"
"$checks/voice-worker" "$engine/python/bin/python3"
"$checks/voice-worker" "$engine/python/bin/python3" "$HOME"
```

## Packaging and documentation

```bash
bash scripts/build-mac.sh
.venv/bin/python -B scripts/smoke.py \
  src-tauri/target/release/bundle/macos/Xiaohui.app/Contents/MacOS/assistant-api
```

The build signs the app locally with an ad hoc signature. It does not submit it to Apple for notarization. The smoke test uses a new temporary home, an empty data directory and a keyless preview. Avoid pointing test runs at a real profile.

For synthetic screenshots, set `XIAOHUI_UI_PREVIEW` to an empty temporary directory when running `scripts/verify-isolation.py`. Inspect the generated screenshots. Use `welcome.png`, `chats.png`, `memory.png` and `active.png` (saved as `chats.en.png`) in `assets/readme/`. The test fixtures use a mock model and a simulated WeChat bridge.

To update the silent demo, build the UI, install Pillow and imageio-ffmpeg in the development environment, then run `python scripts/demo/record.py`. The harness uses Chrome, the actual compiled UI and offline synthetic data. Inspect both the GIF and still image before committing. Keep the [Chinese](README.md) and [English](README.en.md) guides consistent.

## Before submitting

1. Include OS, app version, a minimal reproduction and the checks you ran. For UI changes, include light and dark previews with fictional data.
2. Check cancellation, missing permissions and failure paths when touching model or delivery code. Confirm the selected conversation, speaker and API destination stay bound during the operation. Never automatically repeat an uncertain delivery.
3. Review the exact index with `git diff --cached` and `python scripts/check-public.py`. The scanner is a quick filter. Read the content and inspect media yourself.
4. Keep third-party attribution accurate and do not bundle unlicensed data. Contributions are accepted under the project’s [Apache-2.0 license](LICENSE).

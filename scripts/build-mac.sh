#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo "Xiaohui needs an Apple silicon Mac. Run the build in a native arm64 terminal." >&2
  exit 1
fi
export MACOSX_DEPLOYMENT_TARGET=15.0
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
if [[ "${PREPARED:-0}" != 1 ]]; then
 python3.12 -m venv .venv
 source .venv/bin/activate
 python -m pip install -r backend/requirements-mac.txt
 pnpm install --frozen-lockfile
 python scripts/package.py
fi
pnpm exec tauri build -b app -- --locked
app="src-tauri/target/release/bundle/macos/Xiaohui.app"
codesign --force --sign - "$app/Contents/MacOS/assistant-api"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Xiaohui.app"
ln -s /Applications "$stage/Applications"
version=$(/usr/bin/plutil -extract version raw -o - src-tauri/tauri.conf.json)
dmg="src-tauri/target/release/Xiaohui-${version}-$(uname -m).dmg"
hdiutil create -ov -format UDZO -volname 'Xiaohui' -srcfolder "$stage" "$dmg"
hdiutil verify "$dmg"

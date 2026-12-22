#!/bin/bash
# Only download programs and weights. This installer never opens user recordings.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
[[ $(uname -m) == arm64 && $(uname -s) == Darwin ]] || {
  echo '{"error":"需要使用 Apple 芯片的 Mac"}'
  exit 1
}
base="$HOME/Library/Application Support/XiaohuiOpen/voice/1"
here="$(cd "$(dirname "$0")" && pwd -P)"
mkdir -p "$base"
cd "$base"
temp="$(mktemp -d "$base/.install-XXXXXX")"
trap 'rm -rf "$temp"' EXIT
trap 'exit 130' INT TERM
echo '{"stage":"runtime","done":0,"total":3}'
digest=9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1
archive="$base/uv-0.14.0-arm64.tar.gz"
valid() { [[ -f "$archive" ]] && [[ "$(shasum -a 256 "$archive" | cut -d ' ' -f 1)" == "$digest" ]]; }
if ! valid; then
  curl -q --fail --silent --show-error --location --retry 3 --connect-timeout 20 --max-time 600 \
    --proto '=https' --proto-redir '=https' \
    https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz \
    -o "$temp/archive"
  mv "$temp/archive" "$archive"
fi
valid || { echo '{"error":"运行工具校验失败，请重新安装"}'; exit 1; }
tar -xzf "$archive" -C "$temp" uv-aarch64-apple-darwin/uv
uv="$temp/uv-aarch64-apple-darwin/uv"
export UV_PYTHON_INSTALL_DIR="$base/managed" UV_CACHE_DIR="$base/cache" UV_SYSTEM_CERTS=true
export UV_PYTHON_BIN_DIR="$base/bin" UV_NO_PROGRESS=1
echo '{"stage":"runtime","done":1,"total":3}'
if ! "$base/python/bin/python3" -IB -c "import sys; assert sys.version_info[:3]==(3,12,16)" 2>/dev/null; then
  "$uv" --no-config venv --managed-python --python 3.12.16 --clear "$base/python" >&2
fi
echo '{"stage":"runtime","done":2,"total":3}'
"$uv" --no-config pip sync --python "$base/python/bin/python3" --require-hashes \
  --only-binary :all: "$here/requirements.lock.txt" >&2
echo '{"stage":"runtime","done":3,"total":3}'
"$base/python/bin/python3" -IB "$here/install.py"

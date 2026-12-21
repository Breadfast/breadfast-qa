#!/bin/bash
# One-time setup of the offline voice-over (Kokoro, ONNX) for automation/demo-video.
# Creates ~/.local/share/demo-tts/{venv,model}. Needs a Python 3.10–3.13 (onnxruntime has no wheels for newer ones yet).
set -euo pipefail
HOME_DIR="${DEMO_TTS_HOME:-$HOME/.local/share/demo-tts}"
PY="${DEMO_TTS_PYTHON:-}"
if [ -z "$PY" ]; then
  for c in python3.13 python3.12 python3.11 python3.10; do
    if command -v "$c" >/dev/null 2>&1; then PY="$(command -v "$c")"; break; fi
    if [ -x "/opt/homebrew/bin/$c" ]; then PY="/opt/homebrew/bin/$c"; break; fi
  done
fi
[ -n "$PY" ] || { echo "Need Python 3.10–3.13 (e.g. brew install python@3.13), or set DEMO_TTS_PYTHON" >&2; exit 1; }
mkdir -p "$HOME_DIR/model"
[ -x "$HOME_DIR/venv/bin/python" ] || "$PY" -m venv "$HOME_DIR/venv"
"$HOME_DIR/venv/bin/pip" install -q --upgrade pip
"$HOME_DIR/venv/bin/pip" install -q kokoro-onnx soundfile
REL=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  [ -s "$HOME_DIR/model/$f" ] || curl -fsSL -o "$HOME_DIR/model/$f" "$REL/$f"
done
"$HOME_DIR/venv/bin/python" -c "import kokoro_onnx, onnxruntime; print('Kokoro ready, onnxruntime', onnxruntime.__version__)"

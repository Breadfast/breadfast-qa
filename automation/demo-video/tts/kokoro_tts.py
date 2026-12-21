"""Offline neural voice-over for the demo videos (Kokoro, ONNX).

Usage (venv: ~/.local/share/demo-tts/venv, model: ~/.local/share/demo-tts/model):
    python kokoro_tts.py --voice af_heart --speed 1.0 --out line.wav "Text to speak"
    python kokoro_tts.py --batch lines.json     # [{"text": ..., "out": ..., "voice"?: ..., "speed"?: ...}]
Prints the duration in seconds of every file it writes (one line each: <out>\t<seconds>).
"""
import argparse
import json
import os
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

MODEL_DIR = os.path.expanduser(os.environ.get('DEMO_TTS_MODEL', '~/.local/share/demo-tts/model'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('text', nargs='?')
    ap.add_argument('--voice', default='af_heart')
    ap.add_argument('--speed', type=float, default=1.0)
    ap.add_argument('--out')
    ap.add_argument('--batch')
    a = ap.parse_args()
    k = Kokoro(os.path.join(MODEL_DIR, 'kokoro-v1.0.onnx'), os.path.join(MODEL_DIR, 'voices-v1.0.bin'))
    jobs = json.load(open(a.batch)) if a.batch else [{'text': a.text, 'out': a.out}]
    for j in jobs:
        samples, rate = k.create(j['text'], voice=j.get('voice', a.voice), speed=j.get('speed', a.speed), lang='en-us')
        sf.write(j['out'], samples, rate)
        print(f"{j['out']}\t{len(samples) / rate:.3f}", flush=True)


if __name__ == '__main__':
    sys.exit(main())

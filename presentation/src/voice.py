"""Speak story.json with Kokoro, an open-source voice model (Apache 2.0), into src/voice/.

    uv venv kokoro && uv pip install --python kokoro/bin/python kokoro-onnx soundfile
    # kokoro-v1.0.onnx and voices-v1.0.bin: github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0
    kokoro/bin/python presentation/src/voice.py <folder with the two files>
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import soundfile
from kokoro_onnx import Kokoro

HERE, MODEL = Path(__file__).resolve().parent, Path(sys.argv[1])
OUT = HERE / "voice"
OUT.mkdir(exist_ok=True)
kokoro = Kokoro(str(MODEL / "kokoro-v1.0.onnx"), str(MODEL / "voices-v1.0.bin"))
for scene in json.loads((HERE / "story.json").read_text()):
    samples, rate = kokoro.create(scene["say"], voice="af_heart", speed=1.0, lang="en-us")
    with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
        soundfile.write(wav.name, samples, rate)
        # even loudness across lines, at a level usual for web video
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", wav.name, "-af", "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "48000", "-ac", "1", "-c:a", "aac", "-b:a", "128k", str(OUT / f"{scene['id']}.m4a")], check=True)
    print(f"{scene['id']:12} {len(samples) / rate:5.1f}s")

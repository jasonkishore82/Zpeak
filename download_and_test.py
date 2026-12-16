"""Download the 3 chosen TTS models into Voice Lab/models and make one sample clip with each.

Run:  .venv\\Scripts\\python download_and_test.py
"""
import os, sys, time
from pathlib import Path

LAB = Path(__file__).resolve().parent
MODELS = LAB / "models"
SAMPLES = LAB / "samples"
MODELS.mkdir(exist_ok=True)
SAMPLES.mkdir(exist_ok=True)
os.environ.setdefault("HF_HOME", str(MODELS / "huggingface"))  # keep every download on D:

import numpy as np
import soundfile as sf

TEXT = "Delegated my whole project to an AI agent. It delegated a little too well."


def out(name):
    """New file name each run, never overwrite."""
    p = SAMPLES / f"{name}.wav"
    n = 2
    while p.exists():
        p = SAMPLES / f"{name}-{n}.wav"
        n += 1
    return p


def run(label, fn):
    t0 = time.time()
    try:
        path, secs = fn()
        took = time.time() - t0
        print(f"OK   {label}: {path.name}  ({secs:.1f}s of audio, took {took:.1f}s incl. download/load)")
    except Exception as e:
        print(f"FAIL {label}: {type(e).__name__}: {e}")


def kokoro():
    from kokoro import KPipeline
    pipe = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
    audio = np.concatenate([a for _, _, a in pipe(TEXT, voice="af_heart")])
    p = out("kokoro-af_heart")
    sf.write(p, audio, 24000)
    return p, len(audio) / 24000


def supertonic():
    from supertonic import TTS
    tts = TTS(model_dir=MODELS / "supertonic-3", auto_download=True)
    style = tts.get_voice_style("M1")
    wav, *_ = tts.synthesize(TEXT, voice_style=style)
    wav = np.asarray(wav).squeeze()
    p = out("supertonic3-M1")
    sr = getattr(tts, "sample_rate", 44100)
    sf.write(p, wav, sr)
    return p, len(wav) / sr


def pocket():
    from pocket_tts import TTSModel
    model = TTSModel.load_model()
    state = model.get_state_for_audio_prompt("alba")
    audio = model.generate_audio(state, TEXT).numpy().squeeze()
    p = out("pocket-tts-alba")
    sf.write(p, audio, model.sample_rate)
    return p, len(audio) / model.sample_rate


if __name__ == "__main__":
    which = sys.argv[1:] or ["kokoro", "supertonic", "pocket"]
    for w in which:
        run(w, globals()[w])

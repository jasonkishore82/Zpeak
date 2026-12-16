# Voice Lab

These are the three local text-to-speech (TTS) models that suit this laptop best. It runs on the CPU only, with 16 GB of RAM and no NVIDIA GPU (see [system-spec.md](system-spec.md)).

| # | Model | Why it's here | Voices | Output |
|---|---|---|---|---|
| 1 | **Kokoro-82M** | Most natural voice quality on a CPU | 50+ preset voices (e.g. `af_heart`, `am_michael`, `bf_emma`) | 24 kHz |
| 2 | **Supertonic 3** | Very fast, 31 languages, highest audio quality (44.1 kHz) | Presets: `M1`–`M5` (male), `F1`–`F5` (female) | 44.1 kHz |
| 3 | **Pocket TTS** (Kyutai) | Can **clone a voice** from a short clip, and is real-time on a CPU | Presets (e.g. `alba`), or your own `.wav` sample | 24 kHz |

### Not chosen

| Model | Why not |
|---|---|
| NeuTTS Air | Uses about 6 GB of RAM and is the slowest on a CPU. Pocket TTS also clones voices and is much lighter. |
| KittenTTS | Tiny and fast, but the voice quality is clearly lower |
| Piper | The fastest, but it sounds more robotic than Kokoro or Supertonic |

## What's in this folder

- `.venv/`: the Python environment with CPU PyTorch, `kokoro`, `supertonic` and `pocket-tts`
- `models/`: the downloaded model files, about 0.9 GB, all on the D: drive
- `samples/`: one test clip from each model, all reading the same line, so you can compare them
- `requirements.txt`: the exact package versions; rebuild with `python -m venv .venv` then `.venv\Scripts\python -m pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu`
- `download_and_test.py`: downloads the models (if missing) and makes a new sample with each. It never overwrites an existing sample.

## Run it

```
cd "D:\Live Portfolio\VoiceLab"
.venv\Scripts\python download_and_test.py            # all three
.venv\Scripts\python download_and_test.py kokoro     # just one: kokoro, supertonic or pocket
```

## Notes

- **The first run is slow** (about 1–3 minutes per model) because it downloads and loads the models. Later runs are much faster.
- **Pocket TTS voice cloning** needs your own clip: `model.get_state_for_audio_prompt("my-voice.wav")`. Use a clean recording of 5–10 seconds. If Hugging Face asks for access, accept the terms on the `kyutai/pocket-tts` model page and run `hf auth login`.
- **Windows symlink warning:** the downloads print a warning about symlinks. It's harmless; it only means the files are copied instead of linked.

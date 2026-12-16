# System spec

Checked on 16 December 2026.

## Hardware

| Part | Spec |
|---|---|
| Machine | Lenovo laptop, model 21KH |
| CPU | 13th Gen Intel Core i5-1335U: 10 cores (2 performance, 8 efficiency), 12 threads |
| RAM | 16 GB DDR5-5600 (2 × 8 GB SK Hynix); about 15.5 GB usable |
| GPU | Intel Iris Xe Graphics (integrated, shares system RAM); driver 32.0.101.7088 |
| NVIDIA GPU / CUDA | None |
| Display | 1920 × 1200 |
| Storage | Samsung 512 GB NVMe SSD (MZVL2512HDJD) |
| C: drive | 237 GB, 43 GB free |
| D: drive | 238 GB, 133 GB free |

## Audio

| Device | Name |
|---|---|
| Microphone | Built-in microphone array (Intel Smart Sound Technology, digital mics) |
| Speakers | Realtek(R) Audio |
| Also present | Intel Smart Sound Technology for USB audio and Bluetooth audio, so USB and Bluetooth mics and headsets work |

## Software

| Tool | Version |
|---|---|
| OS | Windows 11 Pro, 64-bit, version 10.0.26200 (build 26200) |
| Python | 3.12.10. pip isn't on PATH, so use `python -m pip` |
| PyTorch | 2.6.0+cpu, with no CUDA |
| Node.js | 24.18.1 |
| ffmpeg | 9.0.1 (full build, from WinGet) |
| Git | 2.55.0 |

## What this means for Voice Lab

This is a **CPU-only laptop with 16 GB RAM**. It has no NVIDIA GPU, so tools that need CUDA won't run here.

| Task | Runs well locally | Slow or not practical locally |
|---|---|---|
| Speech to text | whisper.cpp or faster-whisper (int8) with the tiny, base or small models. The medium model works but is slow. | large-v3 Whisper in real time |
| Text to speech | Piper (very fast on CPU), Kokoro-82M (good quality, fine on CPU), Windows built-in voices | XTTS-v2, F5-TTS and other voice-cloning models (minutes per clip on CPU) |
| Voice cloning or changing | Use a cloud API instead (for example ElevenLabs) | RVC or so-vits training |
| Audio editing and mixing | ffmpeg (installed), Audacity | — |

Tips:
- Keep models and large files on **D:**. That drive has 133 GB free; C: has only 43 GB.
- For the best mic quality, use a USB or headset mic rather than the built-in array.

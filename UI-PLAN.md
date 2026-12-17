# Zpeak: UI plan

The app is called **Zpeak**. "Voice Lab" is only the project folder name. Logo: the "zpeak" word shaped into a speaker with sound waves (`web/assets/zpeak-logo-*.png`; original in `design/logos/`).

The order we agreed: **build and finalise the UI first, then discuss how the models run** in the browser.

## Goal

A static web app that can be deployed to GitHub Pages. Each visitor runs the text-to-speech models on their own laptop or phone, inside the browser. There is no server.

## Design rules

- **No AI slop.** No purple gradients, glowing blobs, emoji icons or filler marketing copy.
- Keep it calm and neutral: a white and soft-grey surface, near-black text, and small uppercase monospace labels. The reference image shows this tone.
- Show only controls that a model really supports. A model that has no "emphasis" setting gets no emphasis slider.
- If a feature isn't wired up yet, the UI says so plainly.

## Reference image (the "Melody" screenshot)

What we take from it:

| Area | Reference | Zpeak version |
|---|---|---|
| Top bar | Logo, HOME / ABOUT / HOW IT WORKS / COMPARE, credits ring, New project | Logo, Studio / Compare / About, "Runs on this device" status (WebGPU or CPU) |
| Left sidebar | Workspace, Home, product list, personalisation list | Text to Speech, Voice Cloning, Compare Models, History; About at the bottom |
| Centre | Large grey script text, the current word highlighted in a dark pill | The same: the script is editable, and the spoken word is highlighted during playback |
| Composer | "Type something here", emotion chips, Enhance script, Send | Expression tags (only for models that support them), character count, Clear, Generate |
| Right: selected voice | Avatar card, name, one-line description, refresh/delete | Voice card with preview, Change voice and Clone (if supported) |
| Right: tips | Tip card with carousel dots | Tips for the selected model |
| Right: tone properties | Speed, Vocal, Emphasis, Intonation sliders | Only real settings: Speed, Quality steps, Temperature, Language |
| Right: AI model | "Melody Evo V.2" dropdown | Model picker: Kokoro-82M, Supertonic 3, Pocket TTS |

## Pages

1. **Landing:** the logo (to be designed later), a microphone SVG, and an **Enter Studio** button.
2. **Studio:** the text-to-speech playground, built from the reference.

## What each model shows in the UI

| Control | Kokoro-82M | Supertonic 3 | Pocket TTS |
|---|---|---|---|
| Voices | 50+ presets (af_heart, am_michael, bf_emma, …) | M1–M5, F1–F5 | Presets (alba, marius, …) and cloned voices |
| Language | Comes from the voice | 31 languages | English |
| Speed | 0.5–2.0 | 0.7–2.0 | — |
| Quality steps | — | 2–16 (default 5) | — |
| Temperature | — | — | 0.1–1.5 (default 0.7) |
| Expression tags | — | `<laugh>` `<breath>` `<sigh>` | — |
| **Voice cloning** | — | — | **Yes:** record or upload 5–10 s, with a consent check |
| Output | 24 kHz | 44.1 kHz | 24 kHz |

Check these ranges against each library when we wire up the engines.

## Status

- [x] Landing page: logo left, text and Enter Studio right
- [x] Studio UI (TTS, Clone, Compare, History)
- [x] Name: Zpeak
- [x] Logo: user-supplied "zpeak" speaker wordmark (a vector SVG version is still to do)
- [ ] Finalise the UI with the user
- [x] Kokoro-82M runs in the browser (kokoro-js 1.2.1, q8, WASM, in a Web Worker; 28 English voices)
- [x] Pocket TTS runs in the browser (INT8 ONNX export of Kyutai Pocket TTS, ONNX Runtime Web, in a Web Worker; 8 English voices plus voice cloning)
- [x] Multi-threaded WASM through a cross-origin-isolation service worker (coi-sw.js): about 1.5x faster
- [ ] Optional: WebGPU for Kokoro (fp32, ~326 MB download)
- [x] Supertonic 3 runs in the browser (onnxruntime-web 1.31.1, WASM, fp32 ONNX from Hugging Face, ~380 MB; text processing ported from the Python SDK)
- [ ] Pocket TTS (needs converting) and voice cloning
- [x] Deploy to GitHub Pages (Actions workflow on the `deploy` branch)
- [ ] MMS-TTS (listed, greyed out)

## new-ui redesign (branch `new-ui`)

A cleaner, friendlier take on the same Studio. Every control, id and model wiring is unchanged.

- **Landing:** headline and one primary action (Open the Studio), the logo in a card, three "how it works" steps and the model list.
- **Studio:** the left sidebar is gone. Sections are tabs in the top bar (Speak, Clone, Compare, History, About), which become a bottom tab bar on phones.
- **Speak:** the editor is one card with the player and Generate underneath. The right panel follows the order you work in: 1 Model, 2 Voice, 3 Settings, then tips. The model picker moved to the top because it decides which voices and settings appear.
- **Look:** Geist type, a warm off-white surface, near-black ink and one orange accent for "what is happening now" (the spoken word, the played part of the waveform, download progress). Dark mode follows the system.
- **Small additions:** Ctrl+Enter (Cmd+Enter on a Mac) generates; the History count shows only once there is something in it; larger tap targets and readable contrast throughout.

## Run it locally

```
cd "D:\Live Portfolio\VoiceLab\web"
..\.venv\Scripts\python -m http.server 8080
```

Then open http://localhost:8080. Opening the file directly also works, but the waveforms need a server.

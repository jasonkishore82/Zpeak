/* Runs Kokoro-82M in a background thread so the page stays responsive.
   The first run downloads the model (~92 MB, q8) from Hugging Face; the browser caches it. */
import { KokoroTTS, TextSplitterStream } from "./vendor/kokoro-js/kokoro.web.js";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
let loading = null;

/** True when the model file is already in the browser's cache (transformers.js keeps it in
    "transformers-cache"), so loading it is not a download. */
async function isCached() {
  try {
    if (!(await caches.has("transformers-cache"))) return false;
    const keys = await (await caches.open("transformers-cache")).keys();
    return keys.some(r => r.url.includes(MODEL_ID) && /\/onnx\/model[^/]*\.onnx$/.test(r.url));
  } catch { return false; }
}

function load() {
  if (!loading) {
    const files = {};
    let cached = false;
    loading = isCached().then(c => { cached = c; }).then(() => KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: p => {
        if (p.status !== "progress" || !p.total) return;
        files[p.file] = [p.loaded, p.total];
        let loaded = 0, total = 0;
        for (const [l, t] of Object.values(files)) { loaded += l; total += t; }
        postMessage({ type: "progress", loaded, total, cached });
      },
    })).then(tts => { postMessage({ type: "ready" }); return tts; })
      .catch(err => { loading = null; throw err; });
  }
  return loading;
}

onmessage = async ({ data }) => {
  const { id, text, voice, speed } = data;
  try {
    const tts = await load();
    if (data.type === "load") return postMessage({ type: "loaded", id });
    const chunks = [];
    let rate = 24000;
    const totalChars = text.replace(/\s+/g, "").length || 1;
    let doneChars = 0;
    // kokoro-js never closes its splitter for a plain string, so the last sentence would hang.
    // Split ourselves and close the stream so every sentence is spoken.
    const splitter = new TextSplitterStream();
    splitter.push(text);
    splitter.close();
    for await (const part of tts.stream(splitter, { voice, speed })) {
      rate = part.audio.sampling_rate;
      chunks.push({ text: part.text, audio: part.audio.audio });
      doneChars += part.text.replace(/\s+/g, "").length;
      postMessage({ type: "chunk", id, count: chunks.length, progress: Math.min(1, doneChars / totalChars) });
    }
    postMessage({ type: "done", id, rate, chunks });
  } catch (err) {
    postMessage({ type: "error", id, message: String(err?.message || err) });
  }
};

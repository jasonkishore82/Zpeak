/* MMS-TTS (Meta, Massively Multilingual Speech) in the browser. Each language is its own small
   VITS model; this runs the 8-bit ONNX exports from Xenova/mms-tts-<lang> on ONNX Runtime Web.
   Files come from Hugging Face at a pinned revision per language and are kept in the Cache API
   ("zpeak-mms"), so each language downloads once. Weights by Meta, CC BY-NC 4.0. */
import * as ort from "./vendor/onnxruntime-web/ort.wasm.min.mjs";

ort.env.wasm.wasmPaths = new URL("./vendor/onnxruntime-web/", import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;

// Languages whose tokenizer works on plain text (Korean needs romanisation first, so it's left out).
const REVS = {
  eng: "3f8955a2adbd6487ce57420620d4916de22b9dac", ara: "e9dd80f91dcc6fb96b590806bb15421ec6d381c4",
  deu: "b95ad64a0715453237dc47ed873235a0024b4275", fra: "c7aa283bf5b599d3c804e4accab07f6394a2b4ae",
  hin: "3fc18cc9d5ce10023fb0d22e8339e318fdcae9d9", por: "0b60fe3ec9126a6b6158afac517198d756e55b87",
  ron: "a7a1fedb0fa386e8e7a8067fd9081c19bb04dcfb", rus: "4eae20fc9e3442ec4ad1254d7f703a8cbbbab692",
  spa: "03f05a694412894ff930e9418fa05f52d66d6ad3", vie: "7f40ca63bb6072ac57026210f2fea55242511214",
  yor: "f6e0fa5aa1e68fb3537e1e2cd2dc5a34b64717a8",
};
const MODEL_BYTES = 38362000; // every language's 8-bit model is about this size (for the progress bar)
const RATE = 16000;
const GAP_SEC = 0.2;          // silence between sentences
const CHUNK_CHARS = 250;      // VITS reads a whole chunk at once; long input costs memory
const CACHE = "zpeak-mms";

const base = lang => `https://huggingface.co/Xenova/mms-tts-${lang}/resolve/${REVS[lang]}/`;

/* ---------- download with progress, kept in the Cache API ---------- */
async function fetchCached(url, onBytes) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) {
    const buf = await hit.arrayBuffer();
    onBytes(buf.byteLength, true);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onBytes(got, false);
  }
  const buf = new Uint8Array(got);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.length; }
  await cache.put(url, new Response(buf, { headers: { "content-length": String(got) } }));
  return buf.buffer;
}

/* ---------- one model per language, loaded on first use ---------- */
const langs = new Map(); // lang -> Promise<{ session, vocab, keys }>
function load(lang) {
  if (!REVS[lang]) return Promise.reject(new Error(`MMS-TTS has no model for "${lang}" here.`));
  if (!langs.has(lang)) {
    const p = (async () => {
      const vocab = JSON.parse(new TextDecoder().decode(await fetchCached(base(lang) + "vocab.json", () => {})));
      const model = await fetchCached(base(lang) + "onnx/model_quantized.onnx", (n, cached) =>
        postMessage({ type: "progress", loaded: n, total: Math.max(n, MODEL_BYTES), cached }));
      const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      postMessage({ type: "ready" });
      return { session, vocab, keys: Object.keys(vocab).sort((a, b) => b.length - a.length) };
    })();
    p.catch(() => langs.delete(lang));
    langs.set(lang, p);
  }
  return langs.get(lang);
}

/* ---------- tokenizer: the Python VitsTokenizer (normalize, keep known characters, add blanks) ---------- */
function tokenize(text, { vocab, keys }, lang) {
  let s = "";
  for (let i = 0; i < text.length;) {
    const k = keys.find(w => text.startsWith(w, i));
    if (k) { s += k; i += k.length; } else { s += text[i].toLowerCase(); i += 1; }
  }
  if (lang === "ron") s = s.replaceAll("ț", "ţ");
  s = [...s].filter(c => c in vocab).join("").trim();
  const ids = new Array(2 * [...s].length + 1).fill(0); // id 0 is the blank between characters
  [...s].forEach((c, i) => { ids[2 * i + 1] = vocab[c]; });
  return ids;
}

/* ---------- split long text into sentences, grouped up to CHUNK_CHARS ---------- */
function chunkText(text) {
  const out = [];
  for (const para of text.split(/\n\s*\n+/).map(p => p.trim()).filter(Boolean)) {
    let cur = "";
    for (const s of para.split(/(?<=[.!?;।؟。])\s+/).map(s => s.trim()).filter(Boolean)) {
      if (cur && (cur + " " + s).length > CHUNK_CHARS) { out.push(cur); cur = s; }
      else cur = cur ? cur + " " + s : s;
    }
    if (cur) out.push(cur);
  }
  return out;
}

self.onmessage = async ({ data }) => {
  const { id, text, lang = "eng" } = data;
  try {
    const m = await load(lang);
    const parts = chunkText(text);
    const chunks = [];
    for (let i = 0; i < parts.length; i++) {
      const ids = tokenize(parts[i], m, lang);
      if (ids.length < 3) continue; // nothing this language can read
      const t = new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]);
      const mask = new ort.Tensor("int64", new BigInt64Array(ids.length).fill(1n), [1, ids.length]);
      const out = await m.session.run({ input_ids: t, attention_mask: mask });
      const wav = out.waveform.data;
      const audio = new Float32Array(wav.length + (i < parts.length - 1 ? Math.round(GAP_SEC * RATE) : 0));
      audio.set(wav);
      chunks.push({ text: parts[i], audio });
      postMessage({ type: "chunk", id, count: chunks.length, progress: (i + 1) / parts.length });
    }
    if (!chunks.length) throw new Error("None of this text is in the chosen language's alphabet.");
    postMessage({ type: "done", id, rate: RATE, chunks }, chunks.map(c => c.audio.buffer));
  } catch (err) {
    postMessage({ type: "error", id, message: err && err.message ? err.message : String(err) });
  }
};

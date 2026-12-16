/* Supertonic 3 in the browser. A port of the Python SDK (supertonic 1.x: core.py,
   utils.py, pipeline.py) to ONNX Runtime Web. Model files come from Hugging Face at a
   pinned revision and are kept in the Cache API ("zpeak-supertonic") for next time. */
import * as ort from "./vendor/onnxruntime-web/ort.wasm.min.mjs";

ort.env.wasm.wasmPaths = new URL("./vendor/onnxruntime-web/", import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;

const REV = "724fb5abbf5502583fb520898d45929e62f02c0b";
const BASE = `https://huggingface.co/Supertone/supertonic-3/resolve/${REV}/`;
const CACHE = "zpeak-supertonic";
const FILES = {
  config: ["onnx/tts.json", 8253],
  indexer: ["onnx/unicode_indexer.json", 277676],
  dp: ["onnx/duration_predictor.onnx", 3700147],
  enc: ["onnx/text_encoder.onnx", 36416150],
  est: ["onnx/vector_estimator.onnx", 256534781],
  voc: ["onnx/vocoder.onnx", 101424195],
};

/* ---------- download with progress, kept in the Cache API ---------- */
let allCached = true; // true while every file so far came from the browser's saved copy

async function fetchCached(path, onBytes) {
  const url = BASE + path;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) {
    const buf = await hit.arrayBuffer();
    onBytes(buf.byteLength);
    return buf;
  }
  allCached = false;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${path}`);
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onBytes(got);
  }
  const buf = new Uint8Array(got);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.length; }
  await cache.put(url, new Response(buf, { headers: { "content-length": String(got) } }));
  return buf.buffer;
}

/* ---------- text processing (core.py UnicodeProcessor, utils.py chunk_text) ---------- */
const EMOJI = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}☀-⛿✀-➿\u{1F1E6}-\u{1F1FF}]+/gu;
const SYMBOLS = [
  ["–", "-"], ["‑", "-"], ["—", "-"], ["¯", " "], ["_", " "],
  ["“", '"'], ["”", '"'], ["‘", "'"], ["’", "'"], ["´", "'"], ["`", "'"],
  ["[", " "], ["]", " "], ["|", " "], ["/", " "], ["#", " "], ["→", " "], ["←", " "],
];
const ABBREV = [["@", " at "], ["e.g.,", "for example, "], ["i.e.,", "that is, "]];
const ENDING = /[.!?;:,'"')\]}…。」』】〉》›»]$/;

function preprocess(text, lang) {
  text = text.normalize("NFKD").replace(EMOJI, "");
  for (const [a, b] of SYMBOLS) text = text.replaceAll(a, b);
  text = text.replace(/[♥☆♡©\\]/g, "");
  for (const [a, b] of ABBREV) text = text.replaceAll(a, b);
  for (const p of [",", ".", "!", "?", ";", ":", "'"]) text = text.replaceAll(" " + p, p);
  text = text.replace(/(["'`])\1+/g, "$1").replace(/\s+/g, " ").trim();
  if (!ENDING.test(text)) text += ".";
  return `<${lang}>${text}</${lang}>`;
}

const SENTENCE_SPLIT = /(?<!Mr\.)(?<!Mrs\.)(?<!Ms\.)(?<!Dr\.)(?<!Prof\.)(?<!Sr\.)(?<!Jr\.)(?<!Ph\.D\.)(?<!etc\.)(?<!e\.g\.)(?<!i\.e\.)(?<!vs\.)(?<!Inc\.)(?<!Ltd\.)(?<!Co\.)(?<!Corp\.)(?<!St\.)(?<!Ave\.)(?<!Blvd\.)(?<!\b[A-Z]\.)(?<=[.!?])\s+/;

function chunkText(text, maxLen) {
  const chunks = [];
  for (const para of text.trim().split(/\n\s*\n+/).map(p => p.trim()).filter(Boolean)) {
    let cur = "";
    for (const s of para.split(SENTENCE_SPLIT).map(s => s.trim()).filter(Boolean)) {
      if (cur.length + s.length + 1 <= maxLen) cur += (cur ? " " : "") + s;
      else { if (cur) chunks.push(cur.trim()); cur = s; }
    }
    if (cur.trim()) chunks.push(cur.trim());
  }
  return chunks;
}

/* ---------- model ---------- */
let loading = null;
const styles = new Map();

function load() {
  if (loading) return loading;
  loading = (async () => {
    allCached = true;
    const total = Object.values(FILES).reduce((a, [, n]) => a + n, 0);
    const got = {};
    const bytes = key => n => {
      got[key] = n;
      postMessage({ type: "progress", loaded: Object.values(got).reduce((a, b) => a + b, 0), total, cached: allCached });
    };
    const json = async key => JSON.parse(new TextDecoder().decode(await fetchCached(FILES[key][0], bytes(key))));
    const cfg = await json("config");
    const indexer = await json("indexer");
    const opts = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    const session = async key => {
      const buf = await fetchCached(FILES[key][0], bytes(key));
      return ort.InferenceSession.create(new Uint8Array(buf), opts);
    };
    // Download everything first (progress), then build the sessions.
    const dp = await session("dp");
    const enc = await session("enc");
    const est = await session("est");
    const voc = await session("voc");
    postMessage({ type: "ready" });
    return {
      indexer, dp, enc, est, voc,
      rate: cfg.ae.sample_rate,
      chunk: cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor,
      latentDim: cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor,
    };
  })().catch(err => { loading = null; throw err; });
  return loading;
}

async function getStyle(name) {
  if (styles.has(name)) return styles.get(name);
  const raw = JSON.parse(new TextDecoder().decode(await fetchCached(`voice_styles/${name}.json`, () => {})));
  const t = s => new ort.Tensor("float32", Float32Array.from(s.data.flat(Infinity)), s.dims);
  const st = { ttl: t(raw.style_ttl), dp: t(raw.style_dp) };
  styles.set(name, st);
  return st;
}

function randn(n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = 1 - Math.random(), v = Math.random();
    const r = Math.sqrt(-2 * Math.log(u));
    out[i] = r * Math.cos(2 * Math.PI * v);
    if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * v);
  }
  return out;
}

const first = out => out[Object.keys(out)[0]];

/** One chunk of text → Float32Array of audio. Mirrors core.py Supertonic.__call__ with batch size 1. */
async function synthChunk(M, text, style, { lang, speed, steps }, onStep) {
  const ids = [];
  for (const ch of preprocess(text, lang)) {
    const idx = M.indexer[ch.codePointAt(0) & 0xffff];
    if (idx !== undefined && idx !== -1) ids.push(BigInt(idx)); // drop characters the model can't read
  }
  const L = ids.length;
  const textIds = new ort.Tensor("int64", BigInt64Array.from(ids), [1, L]);
  const textMask = new ort.Tensor("float32", new Float32Array(L).fill(1), [1, 1, L]);

  const dur = first(await M.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask })).data[0] / speed;
  const textEmb = first(await M.enc.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask }));

  const wavLen = Math.trunc(dur * M.rate);
  const latLen = Math.max(1, Math.trunc((dur * M.rate + M.chunk - 1) / M.chunk));
  const filled = Math.floor((wavLen + M.chunk - 1) / M.chunk);
  const mask = new Float32Array(latLen);
  for (let t = 0; t < latLen; t++) mask[t] = t < filled ? 1 : 0;
  const noise = randn(M.latentDim * latLen);
  for (let c = 0; c < M.latentDim; c++) for (let t = 0; t < latLen; t++) noise[c * latLen + t] *= mask[t];

  let xt = new ort.Tensor("float32", noise, [1, M.latentDim, latLen]);
  const latentMask = new ort.Tensor("float32", mask, [1, 1, latLen]);
  const total = new ort.Tensor("float32", new Float32Array([steps]), [1]);
  for (let s = 0; s < steps; s++) {
    xt = first(await M.est.run({
      noisy_latent: xt, text_emb: textEmb, style_ttl: style.ttl, text_mask: textMask,
      latent_mask: latentMask, current_step: new ort.Tensor("float32", new Float32Array([s]), [1]), total_step: total,
    }));
    onStep((s + 1) / (steps + 1));
  }
  const wav = first(await M.voc.run({ latent: xt })).data;
  return wav.slice(0, Math.min(wav.length, wavLen || wav.length));
}

onmessage = async ({ data }) => {
  const { id, text, voice, speed, lang = "en", steps = 8, pause = 0.3 } = data;
  try {
    const M = await load();
    const style = await getStyle(voice);
    const parts = chunkText(text, lang === "ko" ? 120 : 300);
    if (!parts.length) throw new Error("There is no text to read");
    const totalChars = parts.reduce((a, p) => a + p.length, 0);
    const silence = new Float32Array(Math.round(pause * M.rate));
    const chunks = [];
    let before = 0;
    for (let i = 0; i < parts.length; i++) {
      const report = f => postMessage({ type: "chunk", id, count: chunks.length, progress: Math.min(1, (before + parts[i].length * f) / totalChars) });
      let audio = await synthChunk(M, parts[i], style, { lang, speed, steps: Math.round(steps) }, report);
      if (i < parts.length - 1 && silence.length) {
        const joined = new Float32Array(audio.length + silence.length);
        joined.set(audio);
        audio = joined; // trailing zeros are the pause between chunks
      }
      chunks.push({ text: parts[i], audio });
      before += parts[i].length;
      report(1);
    }
    postMessage({ type: "done", id, rate: M.rate, chunks }, chunks.map(c => c.audio.buffer));
  } catch (err) {
    postMessage({ type: "error", id, message: String(err?.message || err) });
  }
};

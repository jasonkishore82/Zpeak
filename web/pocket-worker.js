/* Pocket TTS (Kyutai) in the browser, with voice cloning. The inference loop is adapted from
   pocket-tts-js 0.1.0 (MIT, vlapky; see vendor/pocket-tts-js/VERSION.txt) and runs on the
   same ONNX Runtime Web build as Supertonic. Model files are the INT8 ONNX export at
   huggingface.co/vlapky/pocket-tts-onnx (weights by Kyutai, CC BY 4.0), pinned to one
   revision and kept in the Cache API ("zpeak-pocket") for next time. */
import * as ort from "./vendor/onnxruntime-web/ort.wasm.min.mjs";
import { SentencePieceTokenizer } from "./vendor/pocket-tts-js/tokenizer.js";
import { parseNpyFloat32, parseVoiceStatesBin } from "./vendor/pocket-tts-js/binary.js";

ort.env.wasm.wasmPaths = new URL("./vendor/onnxruntime-web/", import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;

const REV = "c469236dbc5f68287fa2fbf175b66de3b80123af";
const BASE = `https://huggingface.co/vlapky/pocket-tts-onnx/resolve/${REV}/onnx/english_2026-04/`;
const CACHE = "zpeak-pocket";
// [file, approximate size in bytes] — the sizes only drive the progress bar.
const FILES = {
  bundle: ["bundle.json", 24400],
  tokenizer: ["tokenizer.model", 59300],
  bos: ["bos_before_voice.npy", 4220],
  text: ["text_conditioner_int8.onnx", 16400000],
  main: ["flow_lm_main_int8.onnx", 76300000],
  flow: ["flow_lm_flow_int8.onnx", 9960000],
  dec: ["mimi_decoder_int8.onnx", 22700000],
  enc: ["mimi_encoder_int8.onnx", 20800000],
  voices: ["voices.bin", 52400000],
};

const MAX_FRAMES = 500;      // about 40 s of audio per text chunk
const EOS_THRESHOLD = -4.0;
const CHUNK_GAP_SEC = 0.25;  // silence between text chunks

/* ---------- download with progress, kept in the Cache API ---------- */
let allCached = true;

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

/* ---------- model ---------- */
let loading = null;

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
    const file = key => fetchCached(FILES[key][0], bytes(key));
    const meta = JSON.parse(new TextDecoder().decode(await file("bundle")));
    const tokenizer = SentencePieceTokenizer.fromBytes(new Uint8Array(await file("tokenizer")));
    const bos = meta.insert_bos_before_voice ? parseNpyFloat32(await file("bos")) : null;
    const opts = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    const session = async key => ort.InferenceSession.create(new Uint8Array(await file(key)), opts);
    const text = await session("text");
    const main = await session("main");
    const flow = await session("flow");
    const dec = await session("dec");
    const enc = await session("enc");
    const voices = parseVoiceStatesBin(await file("voices"));
    postMessage({ type: "ready" });
    return {
      meta, tokenizer, bos, text, main, flow, dec, enc, voices,
      rate: Number(meta.sample_rate),
      latentDim: Number(meta.latent_dim),
      condDim: Number(meta.conditioning_dim),
      maxTokens: Number(meta.max_token_per_chunk || 50),
    };
  })().catch(err => { loading = null; throw err; });
  return loading;
}

/* ---------- model state (ported from pocket-tts-js) ---------- */
const T = (type, data, dims) => new ort.Tensor(type, data, dims);

function filled(shape, dtype, fill) {
  const size = shape.reduce((a, b) => a * b, 1);
  if (dtype === "int64") return new BigInt64Array(size);
  if (dtype === "bool") return new Uint8Array(size);
  const data = new Float32Array(size);
  if (fill === "nan") data.fill(NaN);
  else if (fill === "ones") data.fill(1);
  return data;
}

function initState(manifest) {
  const s = {};
  for (const e of manifest) s[e.input_name] = T(e.dtype, filled(e.shape, e.dtype, e.fill), e.shape);
  return s;
}

function updateState(state, result, manifest) {
  for (const e of manifest) state[e.input_name] = result[e.output_name];
}

function castTo(src, e) {
  if (e.dtype === "int64") return new BigInt64Array(src);
  if (e.dtype === "bool") return new Uint8Array(src);
  return new Float32Array(src);
}

/** Copies a saved tensor into the shape the model expects (padding or cropping each axis). */
function adapt(source, e) {
  const shape = e.shape, size = shape.reduce((a, b) => a * b, 1);
  if (source.data.length === size) return castTo(source.data, e);
  const target = filled(shape, e.dtype, e.fill);
  if (source.shape.length !== shape.length) return target;
  const strides = [];
  for (let i = source.shape.length - 1, st = 1; i >= 0; i--) { strides[i] = st; st *= source.shape[i]; }
  const max = source.shape.map((d, i) => Math.min(d, shape[i]));
  if (max.some(d => d === 0)) return target;
  const idx = new Array(shape.length).fill(0);
  for (;;) {
    let si = 0, ti = 0;
    for (let i = 0; i < idx.length; i++) si += idx[i] * strides[i];
    for (let i = shape.length - 1, st = 1; i >= 0; i--) { ti += idx[i] * st; st *= shape[i]; }
    target[ti] = source.data[si];
    let d = idx.length - 1;
    for (; d >= 0; d--) { if (++idx[d] < max[d]) break; idx[d] = 0; }
    if (d < 0) return target;
  }
}

function deriveStep(m) {
  const one = n => ({ data: BigInt64Array.from([BigInt(n)]), shape: [1], dtype: "int64" });
  if (m.step) return one(m.step.data[0]);
  if (m.offset && !m.end_offset) return one(m.offset.data[0]);
  if (m.current_end) return one(m.current_end.shape[0]);
  return one(0);
}

/** A built-in voice: its saved model state from voices.bin. */
function builtinState(M, name) {
  const record = M.voices[name];
  if (!record) throw new Error(`Unknown Pocket TTS voice: ${name}`);
  const grouped = {};
  for (const [key, val] of Object.entries(record)) {
    const i = key.indexOf("/");
    if (i < 0) continue;
    (grouped[key.slice(0, i)] ||= {})[key.slice(i + 1)] = val;
  }
  const manifest = M.meta.flow_lm_state_manifest;
  const state = initState(manifest);
  for (const e of manifest) {
    const mod = grouped[e.module] || {};
    let src = mod[e.key];
    if (!src && e.key === "step") src = deriveStep(mod);
    if (src) state[e.input_name] = T(e.dtype, adapt(src, e), e.shape);
  }
  return state;
}

/** A cloned voice: encode the clip (mono, model rate, up to 10 s) and prime the model with it. */
async function clonedState(M, pcm) {
  const out = await M.enc.run({ audio: T("float32", pcm, [1, 1, pcm.length]) });
  const emb = out[M.enc.outputNames[0]];
  let dims = emb.dims.slice();
  let data = new Float32Array(emb.data);
  while (dims.length > 3 && dims[0] === 1) dims = dims.slice(1);
  if (dims.length < 3) dims = [1, dims[0], dims[1]];
  if (M.bos) {
    const joined = new Float32Array(M.bos.data.length + data.length);
    joined.set(M.bos.data);
    joined.set(data, M.bos.data.length);
    data = joined;
    dims = [1, dims[1] + M.bos.shape[1], dims[2]];
  }
  const manifest = M.meta.flow_lm_state_manifest;
  const state = initState(manifest);
  const res = await M.main.run({
    sequence: T("float32", new Float32Array(0), [1, 0, M.latentDim]),
    text_embeddings: T("float32", data, dims),
    ...state,
  });
  updateState(state, res, manifest);
  return state;
}

const voiceStates = new Map(); // voice id -> primed model state

async function getVoice(M, voice, clip) {
  if (voiceStates.has(voice)) return voiceStates.get(voice);
  const st = clip ? await clonedState(M, clip) : builtinState(M, voice);
  voiceStates.set(voice, st);
  return st;
}

/* ---------- text (ported from pocket-tts-js) ---------- */
function prepareText(M, text) {
  let p = text.replace(/<\w+>/g, " ").replace(/\s+/g, " ").trim();
  if (!p) return { text: "", afterEos: 1 };
  if (M.meta.remove_semicolons) p = p.replace(/;/g, ",");
  const words = p.split(" ").length;
  let afterEos = words <= 4 ? 3 : 1;
  if (M.meta.model_recommended_frames_after_eos != null) afterEos = Number(M.meta.model_recommended_frames_after_eos);
  if (!/[A-ZÀ-Þ]/.test(p[0])) p = p[0].toUpperCase() + p.slice(1);
  if (/[0-9A-Za-zÀ-ÿ]$/.test(p)) p += ".";
  if (M.meta.pad_with_spaces_for_short_inputs && words < 5) p = "        " + p;
  return { text: p, afterEos };
}

function chunkText(M, text) {
  const tok = M.tokenizer, max = M.maxTokens, chunks = [];
  const sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).map(s => s.trim()).filter(Boolean);
  let cur = "";
  for (const s of sentences) {
    const ids = tok.encodeIds(s);
    if (ids.length > max) {
      if (cur) { chunks.push(cur); cur = ""; }
      for (let i = 0; i < ids.length; i += max) {
        const part = tok.decodeIds(ids.slice(i, i + max)).trim();
        if (part) chunks.push(part);
      }
      continue;
    }
    const joined = cur ? `${cur} ${s}` : s;
    if (cur && tok.encodeIds(joined).length > max) { chunks.push(cur); cur = s; }
    else cur = joined;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/* ---------- synthesis ---------- */
/** One chunk of text → Float32Array of audio, starting from the voice's primed state. */
async function synthChunk(M, text, voiceState, afterEos, temp) {
  const manifest = M.meta.flow_lm_state_manifest, mimiManifest = M.meta.mimi_state_manifest;
  const state = { ...voiceState };
  const mimi = initState(mimiManifest);
  const ids = M.tokenizer.encodeIds(text);
  let emb = (await M.text.run({ token_ids: T("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]) }))[M.text.outputNames[0]];
  if (emb.dims.length === 2) emb = T("float32", new Float32Array(emb.data), [1, emb.dims[0], emb.dims[1]]);
  updateState(state, await M.main.run({ sequence: T("float32", new Float32Array(0), [1, 0, M.latentDim]), text_embeddings: emb, ...state }), manifest);

  const noText = T("float32", new Float32Array(0), [1, 0, M.condDim]);
  const s0 = T("float32", new Float32Array([0]), [1, 1]), t1 = T("float32", new Float32Array([1]), [1, 1]);
  const std = Math.sqrt(temp);
  let latent = T("float32", new Float32Array(M.latentDim).fill(NaN), [1, 1, M.latentDim]);
  const latents = [];
  let eosStep = null;
  for (let step = 0; step < MAX_FRAMES; step++) {
    const ar = await M.main.run({ sequence: latent, text_embeddings: noText, ...state });
    if (ar.eos_logit.data[0] > EOS_THRESHOLD && eosStep === null) eosStep = step;
    const x = new Float32Array(M.latentDim);
    for (let i = 0; i < M.latentDim; i += 2) {
      const u = 1 - Math.random(), v = Math.random(), r = Math.sqrt(-2 * Math.log(u));
      x[i] = r * Math.cos(2 * Math.PI * v) * std;
      if (i + 1 < M.latentDim) x[i + 1] = r * Math.sin(2 * Math.PI * v) * std;
    }
    // One flow-matching step from noise (s = 0) to the latent (t = 1).
    const dir = (await M.flow.run({ c: ar.conditioning, s: s0, t: t1, x: T("float32", x, [1, M.latentDim]) })).flow_dir.data;
    for (let i = 0; i < M.latentDim; i++) x[i] += dir[i];
    latents.push(x);
    latent = T("float32", x, [1, 1, M.latentDim]);
    updateState(state, ar, manifest);
    if (eosStep !== null && step >= eosStep + afterEos) break;
  }
  if (!latents.length) return new Float32Array(0);

  // Decode in blocks of 12 frames, carrying the decoder state across blocks.
  const parts = [];
  for (let i = 0; i < latents.length; i += 12) {
    const block = latents.slice(i, i + 12), flat = new Float32Array(block.length * M.latentDim);
    block.forEach((f, j) => flat.set(f, j * M.latentDim));
    const res = await M.dec.run({ latent: T("float32", flat, [1, block.length, M.latentDim]), ...mimi });
    for (const e of mimiManifest) mimi[e.input_name] = res[e.output_name];
    parts.push(new Float32Array(res[M.dec.outputNames[0]].data));
  }
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

onmessage = async ({ data }) => {
  const { id, text, voice, temp = 0.7, clip = null } = data;
  try {
    const M = await load();
    const voiceState = await getVoice(M, voice, clip);
    const prepared = prepareText(M, text);
    const parts = prepared.text ? chunkText(M, prepared.text) : [];
    if (!parts.length) throw new Error("There is no text to read");
    const totalChars = parts.reduce((a, p) => a + p.length, 0);
    const gap = new Float32Array(Math.round(CHUNK_GAP_SEC * M.rate));
    const chunks = [];
    let before = 0;
    for (let i = 0; i < parts.length; i++) {
      let audio = await synthChunk(M, parts[i], voiceState, prepared.afterEos, temp);
      if (i < parts.length - 1) {
        const joined = new Float32Array(audio.length + gap.length);
        joined.set(audio);
        audio = joined; // trailing zeros are the pause between chunks
      }
      chunks.push({ text: parts[i], audio });
      before += parts[i].length;
      postMessage({ type: "chunk", id, count: chunks.length, progress: Math.min(1, before / totalChars) });
    }
    postMessage({ type: "done", id, rate: M.rate, chunks }, chunks.map(c => c.audio.buffer));
  } catch (err) {
    postMessage({ type: "error", id, message: String(err?.message || err) });
  }
};

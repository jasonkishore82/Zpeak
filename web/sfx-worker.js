/* Stable Audio 3 Small SFX in the browser: a text prompt -> 44.1 kHz stereo sound effect.
   A port of Moonbox's reference runtime (moonbox-dev/stable-audio-3-small-sfx-ONNX, pipeline.py,
   which follows the official StableAudioModel.generate: 8 ping-pong steps, no CFG) to ONNX Runtime
   Web, running the 4-bit graphs from emojiiii98/magekit-stable-audio-3-small-sfx-q4-onnx.
   Model files come from Hugging Face at a pinned revision and are kept in the Cache API
   ("zpeak-sfx"). Powered by Stability AI. Stability AI Community License; the T5Gemma text
   encoder is under the Gemma Terms of Use. */
import { GemmaBPE } from "./vendor/gemma-bpe.js";

/* ---------- runtime: WebGPU when the browser has a usable GPU, otherwise CPU (WASM) ----------
   The WebGPU build of ONNX Runtime is larger, so it's only fetched when it will be used.
   ?device=wasm on the worker URL forces the CPU path (for testing). */
let ort, device = "cpu";
async function pickRuntime() {
  const want = new URL(location.href).searchParams.get("device");
  if (want !== "wasm" && self.navigator && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (adapter) {
        ort = await import("./vendor/onnxruntime-web/ort.webgpu.min.mjs");
        ort.env.webgpu.powerPreference = "high-performance";
        device = "gpu";
      }
    } catch { ort = null; device = "cpu"; }
  }
  if (!ort) ort = await import("./vendor/onnxruntime-web/ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = new URL("./vendor/onnxruntime-web/", import.meta.url).href;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;
}

const REV = "fa4a98b6ab7cd6214c65a9495f5d40b7623834f2";
// ?base=<url> loads the same files from elsewhere (used to test against a local copy)
const BASE = new URL(location.href).searchParams.get("base")
  || `https://huggingface.co/emojiiii98/magekit-stable-audio-3-small-sfx-q4-onnx/resolve/${REV}/`;
const CACHE = "zpeak-sfx";
// [path, bytes]; the sizes are only for the progress bar
const GRAPHS = {
  text: { model: ["onnx/text_encoder_q4.onnx", 586197], data: [["text_encoder_q4-00.data", 98697216], ["text_encoder_q4-01.data", 48193536]] },
  dit: { model: ["onnx/dit_q4.onnx", 2856888], data: [["dit_q4-00.data", 99934208], ["dit_q4-01.data", 99237888], ["dit_q4-02.data", 72529920]] },
  decoder: { model: ["onnx/decoder_q4.onnx", 642289], data: [["decoder_q4-00.data", 30720000]] },
};
const EXTRA = { config: ["config.json", 553], tokenizer: ["tokenizer.json", 34362429] };
const TOTAL = [...Object.values(GRAPHS).flatMap(g => [g.model, ...g.data.map(([p, b]) => ["onnx/" + p, b])]), ...Object.values(EXTRA)]
  .reduce((a, [, b]) => a + b, 0);

/* ---------- download with progress, kept in the Cache API ---------- */
let loadedBytes = 0, allCached = true;
const progress = () => postMessage({ type: "progress", loaded: loadedBytes, total: TOTAL, cached: allCached });

async function fetchCached(path) {
  const url = BASE + path;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    loadedBytes += buf.byteLength; progress();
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
    parts.push(value); got += value.length; loadedBytes += value.length;
    progress();
  }
  const buf = new Uint8Array(got);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.length; }
  await cache.put(url, new Response(buf, { headers: { "content-length": String(got) } }));
  return buf;
}

/* ---------- loading ---------- */
let cfg, tok, sessions, loading;
const load = () => (loading ||= doLoad());
async function doLoad() {
  await pickRuntime();
  progress();
  cfg = JSON.parse(new TextDecoder().decode(await fetchCached(EXTRA.config[0])));
  tok = new GemmaBPE(JSON.parse(new TextDecoder().decode(await fetchCached(EXTRA.tokenizer[0]))));
  const make = async g => {
    const model = await fetchCached(g.model[0]);
    const externalData = [];
    for (const [p] of g.data) externalData.push({ path: p, data: await fetchCached("onnx/" + p) });
    const create = ep => ort.InferenceSession.create(model, { executionProviders: ep, graphOptimizationLevel: "all", externalData });
    if (device !== "gpu") return create(["wasm"]);
    try { return await create(["webgpu", "wasm"]); }
    catch (err) { // the GPU couldn't take this graph: run it on the CPU instead
      console.warn("Zpeak SFX: WebGPU failed, using the CPU.", err);
      device = "cpu";
      return create(["wasm"]);
    }
  };
  sessions = { text: await make(GRAPHS.text), dit: await make(GRAPHS.dit), decoder: await make(GRAPHS.decoder) };
  postMessage({ type: "ready", device });
}

/* ---------- random numbers: seeded, standard normal ---------- */
function gaussian(seed) {
  let s = (seed >>> 0) || 1;
  const u = () => { // mulberry32
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return n => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 2) {
      const r = Math.sqrt(-2 * Math.log(u() || 1e-12)), a = 2 * Math.PI * u();
      out[i] = r * Math.cos(a);
      if (i + 1 < n) out[i + 1] = r * Math.sin(a);
    }
    return out;
  };
}

/* ---------- the pipeline (pipeline.py) ---------- */
function frames(seconds) {
  const sr = cfg.sample_rate, ds = cfg.downsampling_ratio;
  let n = Math.floor((seconds + cfg.headroom_seconds) * sr);
  n = Math.ceil(n / ds) * ds;
  const align = ds * cfg.latent_align;
  n = Math.ceil(n / align) * align;
  return Math.min(n, cfg.sample_size) / ds;
}

function schedule(steps, effLen) {
  const c = cfg.schedule;
  const start = c.anchor_logsnr - c.rate * Math.log2(Math.max(effLen, 1) / c.anchor_length);
  const out = new Float32Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const t = 1 - i / steps;
    const logsnr = c.logsnr_end - t * (c.logsnr_end - start);
    out[i] = t <= 0 ? 0 : t >= 1 ? 1 : 1 / (1 + Math.exp(logsnr));
  }
  out[0] = 1;
  return out;
}

async function generate({ text, seconds = 5, steps, seed }, onStep) {
  const D = cfg.latent_dim, sr = cfg.sample_rate, ds = cfg.downsampling_ratio;
  steps = steps || cfg.steps;
  seconds = Math.min(Math.max(seconds, 0.5), cfg.max_seconds);
  const noise = gaussian(seed ?? (Math.random() * 2 ** 32));
  const n = frames(seconds);
  let x = noise(D * n);

  // text -> conditioning
  const { ids, mask } = tok.encodePadded(text, cfg.max_tokens, cfg.pad_id);
  const L = cfg.max_tokens;
  const te = await sessions.text.run({
    input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, L]),
    attention_mask: new ort.Tensor("int64", BigInt64Array.from(mask, BigInt), [1, L]),
    seconds: new ort.Tensor("float32", Float32Array.of(seconds), [1]),
  });
  const cross = te.cross_attn_cond, glob = te.global_cond;

  const eff = Math.ceil(Math.floor(seconds * sr) / ds);
  const valid = Math.min(eff + Math.floor(cfg.headroom_seconds * sr / ds), n);
  const pad = new Uint8Array(n);
  pad.fill(1, 0, valid);
  const padT = new ort.Tensor("bool", pad, [1, n]);
  const local = new ort.Tensor("float32", new Float32Array((D + 1) * n), [1, D + 1, n]);
  const ts = schedule(steps, eff);

  for (let i = 0; i < steps; i++) {
    const t = ts[i], tNext = ts[i + 1];
    const out = await sessions.dit.run({
      x: new ort.Tensor("float32", x, [1, D, n]),
      t: new ort.Tensor("float32", Float32Array.of(t), [1]),
      cross_attn_cond: cross, global_cond: glob, local_add_cond: local, padding_mask: padT,
    });
    const v = out[sessions.dit.outputNames[0]].data;
    const fresh = noise(x.length);
    const nx = new Float32Array(x.length);
    for (let k = 0; k < x.length; k++) nx[k] = (1 - tNext) * (x[k] - t * v[k]) + tNext * fresh[k];
    x = nx;
    onStep(i + 1, steps + 1);
  }

  // decoder, in windows of 128 latent frames overlapping by 32 (shorter clips in one call)
  const size = cfg.decode_chunk, overlap = cfg.decode_overlap;
  const window = async (s, len) => {
    const z = new Float32Array(D * len);
    for (let d = 0; d < D; d++) z.set(x.subarray(d * n + s, d * n + s + len), d * len);
    const r = await sessions.decoder.run({
      latents: new ort.Tensor("float32", z, [1, D, len]),
      noise_latents: new ort.Tensor("float32", noise(D * len), [1, D, len]),
      noise_tokens: new ort.Tensor("float32", noise(len * cfg.stride * cfg.decoder_dim), [len, cfg.stride, cfg.decoder_dim]),
    });
    return r[sessions.decoder.outputNames[0]].data; // [1, 2, len * ds]
  };
  const total = n * ds, left = new Float32Array(total), right = new Float32Array(total);
  if (n < size) {
    const a = await window(0, n);
    left.set(a.subarray(0, total)); right.set(a.subarray(total, 2 * total));
  } else {
    const hop = size - overlap, starts = [];
    for (let s = 0; s <= n - size; s += hop) starts.push(s);
    if (starts[starts.length - 1] !== n - size) starts.push(n - size);
    const cs = size * ds, half = (overlap / 2) * ds;
    for (let i = 0; i < starts.length; i++) {
      const a = await window(starts[i], size);
      const first = i === 0, last = i === starts.length - 1;
      const o = last ? total - cs : starts[i] * ds;
      const lo = first ? 0 : half, hi = last ? cs : cs - half;
      left.set(a.subarray(lo, hi), o + lo); right.set(a.subarray(cs + lo, cs + hi), o + lo);
    }
  }
  // past the masked length: silence; clip; cut to the requested seconds
  const keep = Math.floor(seconds * sr), cut = valid * ds;
  for (const ch of [left, right]) for (let k = 0; k < keep; k++) ch[k] = k >= cut ? 0 : Math.max(-1, Math.min(1, ch[k]));
  onStep(steps + 1, steps + 1);
  return { left: left.slice(0, keep), right: right.slice(0, keep), rate: sr };
}

self.onmessage = async ({ data }) => {
  const { id } = data;
  try {
    await load();
    const t0 = performance.now();
    const res = await generate(data, (count, of) => postMessage({ type: "chunk", id, count, progress: count / of }));
    res.took = (performance.now() - t0) / 1000;
    res.device = device;
    postMessage({ type: "done", id, ...res }, [res.left.buffer, res.right.buffer]);
  } catch (err) {
    postMessage({ type: "error", id, message: err && err.message ? err.message : String(err) });
  }
};
load().catch(err => postMessage({ type: "error", id: 0, message: err.message }));

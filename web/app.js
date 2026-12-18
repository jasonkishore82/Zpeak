/* Zpeak UI. Kokoro-82M (kokoro-worker.js), Supertonic 3 (supertonic-worker.js) and Pocket TTS
   (pocket-worker.js, with voice cloning) run for real in the browser, and so does Stable Audio 3
   Small SFX (sfx-worker.js) on the Sound FX tab. MMS-TTS (mms-worker.js) reads 11 languages,
   one small model per language. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  model: "kokoro",
  voice: {},        // model id -> voice id
  settings: {},     // model id -> { key: value }
  clones: [],       // cloned voices (Pocket TTS)
  history: [],
};
for (const m of Object.values(MODELS)) {
  state.voice[m.id] = m.defaultVoice;
  state.settings[m.id] = Object.fromEntries(m.settings.map(s => [s.key, s.value]));
}

const model = () => MODELS[state.model];
const voicesOf = m => (m.clone ? [...state.clones, ...m.voices] : m.voices);
const currentVoice = () => voicesOf(model()).find(v => v.id === state.voice[state.model]) || model().voices[0];

/* ---------- toast ---------- */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}

/* ---------- landing → studio ---------- */
function openStudio() {
  $("#landing").hidden = true;
  $("#studio").hidden = false;
  if (location.hash !== "#studio") history.replaceState(null, "", "#studio");
  renderAll();
}
function openLanding() {
  stopAudio();
  $("#studio").hidden = true;
  $("#landing").hidden = false;
  history.replaceState(null, "", location.pathname);
}
$("#enterStudio").addEventListener("click", openStudio);
$("#toLanding").addEventListener("click", openLanding);
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && !$("#landing").hidden) openStudio();
  if (e.key === "Escape") { closeSheet(); closeModelMenu(); }
});

/* ---------- device ---------- */
(function showDevice() {
  // Kokoro runs on the CPU (WebAssembly). With cross-origin isolation (coi.js) it can use several cores.
  const multi = window.crossOriginIsolated;
  $("#deviceText").textContent = "Runs on this device";
  $("#deviceStatus").title = multi
    ? "Speech is made in your browser using several CPU cores. Your text is not sent anywhere."
    : "Speech is made in your browser on one CPU core. Your text is not sent anywhere.";
  $("#deviceStatus").classList.add("ready");
})();

/* ---------- views ---------- */
function showView(name) {
  $$(".view").forEach(v => (v.hidden = v.dataset.view !== name));
  $(".main").scrollTop = 0;
  if (matchMedia("(max-width: 860px)").matches) scrollTo(0, 0);
  $$("[data-view]").forEach(b => {
    if (b.tagName === "BUTTON") b.classList.toggle("is-active", b.dataset.view === name);
  });
  if (name === "compare") renderCompare();
  if (name === "history") renderHistory();
  if (name === "about") renderAbout();
  if (name === "models") renderModels();
  if (name === "sfx") renderSfx();
  if (name === "clone") renderClone();
  if (name !== "tts") stopAudio();
}
$$("button[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

/* ---------- render ---------- */
function renderAll() {
  const m = model();
  $("#modelName").textContent = m.name;
  $("#cloneVoiceBtn").disabled = !m.clone;
  $("#cloneVoiceBtn").title = m.clone ? "Make a voice from your own recording" : `${m.name} can't clone voices. Pocket TTS can.`;
  renderVoiceCard();
  renderChips();
  renderSettings();
  updateCount();
}

function renderVoiceCard() {
  const m = model(), v = currentVoice();
  $("#voiceName").textContent = v.name;
  $("#voiceDesc").textContent = v.custom ? "Cloned voice · Pocket TTS" : v.desc || `${v.lang} · ${v.gender}`;
  const canPreview = !!RUNNERS[m.id] || v.id === m.sampleVoice || v.custom;
  $("#previewBtn").disabled = !canPreview;
  $("#previewBtn").title = canPreview ? "Preview" : "Preview will work once the engine is connected";
}

function renderChips() {
  const m = model(), box = $("#chips");
  box.innerHTML = "";
  if (!m.tags.length) return;
  for (const t of m.tags) {
    const b = document.createElement("button");
    b.className = "chip";
    b.innerHTML = `<i>+</i>${t}`;
    b.title = `Insert <${t}> at the cursor`;
    b.addEventListener("mousedown", e => e.preventDefault()); // keep caret in script
    b.addEventListener("click", () => insertAtCaret(`<${t}>`));
    box.appendChild(b);
  }
}

function insertAtCaret(text) {
  const s = $("#script");
  if (s.getAttribute("contenteditable") === "false") return;
  const sel = getSelection();
  if (!sel.rangeCount || !s.contains(sel.anchorNode)) {
    s.focus();
    const r = document.createRange();
    r.selectNodeContents(s); r.collapse(false);
    sel.removeAllRanges(); sel.addRange(r);
  }
  document.execCommand("insertText", false, ` ${text} `);
  updateCount();
}

function renderSettings() {
  const m = model(), vals = state.settings[m.id], box = $("#settings");
  box.innerHTML = "";
  box.parentElement.hidden = !m.settings.length; // MMS-TTS has nothing to adjust
  for (const s of m.settings) {
    const row = document.createElement("div");
    row.className = "setting";
    if (s.type === "select") {
      row.innerHTML = `<span class="setting-label">${s.label}</span>
        <select aria-label="${s.label}">${s.options.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select>`;
      const sel = $("select", row);
      sel.value = vals[s.key];
      sel.addEventListener("change", () => (vals[s.key] = sel.value));
    } else {
      row.innerHTML = `<span class="setting-label">${s.label}</span>
        <div class="range-wrap">
          <input type="range" min="${s.min}" max="${s.max}" step="${s.step}" aria-label="${s.label}">
          <div class="range-ends"><span>${s.lo}</span><span class="setting-val"></span><span>${s.hi}</span></div>
        </div>`;
      const r = $("input", row), out = $(".setting-val", row);
      const sync = () => {
        const v = parseFloat(r.value);
        vals[s.key] = v;
        out.textContent = s.fmt(v);
        r.style.setProperty("--p", ((v - s.min) / (s.max - s.min)) * 100 + "%");
      };
      r.value = vals[s.key];
      r.addEventListener("input", sync);
      sync();
    }
    box.appendChild(row);
  }
  if (!m.settings.length) box.innerHTML = `<p class="muted small">No adjustable settings.</p>`;
}
$("#resetBtn").addEventListener("click", () => {
  const m = model();
  state.settings[m.id] = Object.fromEntries(m.settings.map(s => [s.key, s.value]));
  renderSettings();
});

/* ---------- model menu ---------- */
function renderModelMenu() {
  const menu = $("#modelMenu");
  menu.innerHTML = Object.values(MODELS).map(m => `
    <button class="model-opt ${m.id === state.model ? "is-active" : ""}" role="option" data-id="${m.id}" aria-selected="${m.id === state.model}" ${m.available ? "" : 'disabled aria-disabled="true"'}>
      <span class="row">${m.name} ${m.available ? "" : '<span class="soon">Coming soon</span>'}</span>
      <span class="model-line">${m.line}</span>
      <span class="meta">${m.params} · ${m.download} · ${m.rate}</span>
    </button>`).join("");
  $$(".model-opt", menu).forEach(b => b.addEventListener("click", () => { setModel(b.dataset.id); closeModelMenu(); }));
}
function closeModelMenu() { $("#modelMenu").hidden = true; $("#modelBtn").setAttribute("aria-expanded", "false"); }
$("#modelBtn").addEventListener("click", e => {
  e.stopPropagation();
  const menu = $("#modelMenu");
  if (menu.hidden) { renderModelMenu(); menu.hidden = false; $("#modelBtn").setAttribute("aria-expanded", "true"); }
  else closeModelMenu();
});
document.addEventListener("click", e => { if (!e.target.closest(".model-pick")) closeModelMenu(); });

function setModel(id) {
  if (id === state.model || !MODELS[id].available) return;
  stopAudio();
  state.model = id;
  $("#player").hidden = true;
  $("#notice").hidden = true;
  renderAll();
  storage.refresh();
  toast(`Model: ${MODELS[id].name}`);
}

/* ---------- voice sheet ---------- */
let genderFilter = "all";
function openSheet() {
  $("#voiceSheet").hidden = false;
  $("#voiceSearch").value = "";
  renderVoiceList();
  setTimeout(() => $("#voiceSearch").focus(), 30);
}
function closeSheet() { $("#voiceSheet").hidden = true; }
$("#changeVoiceBtn").addEventListener("click", openSheet);
$("#sheetClose").addEventListener("click", closeSheet);
$("#voiceSheet").addEventListener("click", e => { if (e.target.id === "voiceSheet") closeSheet(); });
$("#voiceSearch").addEventListener("input", renderVoiceList);
$$("#genderSeg button").forEach(b => b.addEventListener("click", () => {
  genderFilter = b.dataset.g;
  $$("#genderSeg button").forEach(x => x.classList.toggle("is-active", x === b));
  renderVoiceList();
}));

function renderVoiceList() {
  const m = model(), q = $("#voiceSearch").value.trim().toLowerCase();
  // MMS-TTS voices are languages, with no gender to filter by
  const gendered = voicesOf(m).some(v => v.gender);
  $("#genderSeg").hidden = !gendered;
  if (!gendered) genderFilter = "all";
  const list = voicesOf(m).filter(v =>
    (genderFilter === "all" || v.gender === genderFilter || v.custom) &&
    (!q || `${v.name} ${v.id} ${v.lang}`.toLowerCase().includes(q)));
  const groups = {};
  for (const v of list) (groups[v.custom ? "Your cloned voices" : v.lang] ||= []).push(v);
  const box = $("#voiceList");
  box.innerHTML = list.length ? "" : `<p class="muted" style="padding:16px">No voices match.</p>`;
  for (const [g, vs] of Object.entries(groups)) {
    box.insertAdjacentHTML("beforeend", `<p class="vgroup">${g} · ${vs.length}</p>`);
    for (const v of vs) {
      const b = document.createElement("button");
      b.className = "vopt" + (v.id === state.voice[m.id] ? " is-active" : "");
      b.innerHTML = `<span class="grow"><span>${v.name}</span><br><span class="id">${v.custom ? "Cloned" : v.gender || v.note || ""}</span></span>`;
      b.addEventListener("click", () => {
        state.voice[m.id] = v.id;
        renderVoiceCard();
        closeSheet();
      });
      box.appendChild(b);
    }
  }
}

$("#cloneVoiceBtn").addEventListener("click", () => showView("clone"));

/* ---------- script ---------- */
const script = $("#script");
function scriptText() { return script.innerText.replace(/\n{3,}/g, "\n\n").trim(); }
function updateCount() {
  const n = scriptText().length;
  $("#charCount").textContent = `${n.toLocaleString()} characters`;
  $("#generateBtn").disabled = n === 0;
}
script.addEventListener("input", updateCount);
// Ctrl+Enter (Cmd+Enter on a Mac) generates without leaving the keyboard.
script.addEventListener("keydown", e => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (!$("#generateBtn").disabled) $("#generateBtn").click();
  }
});
// Firefox before plaintext-only: strip formatting on paste
script.addEventListener("paste", e => {
  e.preventDefault();
  document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
});
$("#clearBtn").addEventListener("click", () => {
  stopAudio();
  script.textContent = "";
  script.focus();
  updateCount();
});

let savedText = "", words = [];
function startReading() {
  savedText = scriptText();
  script.setAttribute("contenteditable", "false");
  script.classList.add("reading");
  script.innerHTML = "";
  words = [];
  for (const part of savedText.split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) { script.append(part); continue; }
    const span = document.createElement("span");
    span.textContent = part;
    if (/^<\w+>$/.test(part)) span.className = "tag-tok";
    else { span.className = "w"; words.push(span); }
    script.append(span);
  }
}
function stopReading() {
  if (script.getAttribute("contenteditable") !== "false") return;
  script.textContent = savedText;
  script.setAttribute("contenteditable", "plaintext-only");
  if (script.contentEditable !== "plaintext-only") script.contentEditable = "true"; // older browsers
  script.classList.remove("reading");
  words = [];
}
/* segments: [{ start, end, w0, n }] in seconds / word indexes, from real per-sentence audio.
   Without them, the highlight is spread evenly over the clip. */
let segments = null;
function wordIndexAt(t, dur) {
  if (segments && segments.length) {
    const s = segments.find(s => t < s.end) || segments[segments.length - 1];
    const f = Math.min(1, Math.max(0, (t - s.start) / Math.max(0.001, s.end - s.start)));
    return s.w0 + Math.min(s.n - 1, Math.floor(f * s.n));
  }
  return Math.floor((dur ? t / dur : 0) * words.length);
}
function highlight(p) {
  if (!words.length) return;
  const idx = Math.min(words.length - 1, p >= 1 ? words.length - 1 : wordIndexAt(audio.currentTime, audio.duration));
  words.forEach((w, i) => { w.classList.toggle("done", i < idx); w.classList.toggle("now", i === idx); });
  const now = words[idx];
  if (now) {
    const top = now.offsetTop - script.offsetTop;
    if (top < script.scrollTop || top > script.scrollTop + script.clientHeight - 60) script.scrollTop = top - 40;
  }
}

/* ---------- audio + waveform ---------- */
const audio = new Audio();
let peaksCache = {}, currentSrc = null, currentPeaks = null, readingMode = false;
let actx;

async function getPeaks(src, n = 160) {
  if (peaksCache[src]) return peaksCache[src];
  let peaks;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const buf = await (await fetch(src)).arrayBuffer();
    const data = (await actx.decodeAudioData(buf)).getChannelData(0);
    const size = Math.floor(data.length / n);
    peaks = Array.from({ length: n }, (_, i) => {
      let max = 0;
      for (let j = i * size; j < (i + 1) * size; j += 16) max = Math.max(max, Math.abs(data[j]));
      return max;
    });
    const top = Math.max(...peaks) || 1;
    peaks = peaks.map(p => p / top);
  } catch {
    // file:// or decode failure: a neutral placeholder shape
    let seed = [...src].reduce((a, c) => a + c.charCodeAt(0), 0);
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    peaks = Array.from({ length: n }, (_, i) => 0.25 + 0.6 * rnd() * Math.sin(Math.PI * i / n));
  }
  return (peaksCache[src] = peaks);
}

function drawWave(canvas, peaks, progress = 0) {
  if (!peaks) return;
  const dpr = devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  const bar = 2, gap = 2, count = Math.floor(w / (bar + gap));
  const css = getComputedStyle(document.documentElement);
  const on = (css.getPropertyValue("--wave-on") || css.getPropertyValue("--ink")).trim();
  const off = (css.getPropertyValue("--wave-off") || css.getPropertyValue("--line-2")).trim();
  for (let i = 0; i < count; i++) {
    const p = peaks[Math.floor((i / count) * peaks.length)];
    const bh = Math.max(2, p * (h - 4));
    c.fillStyle = i / count < progress ? on : off;
    c.beginPath();
    c.roundRect ? c.roundRect(i * (bar + gap), (h - bh) / 2, bar, bh, 1) : c.rect(i * (bar + gap), (h - bh) / 2, bar, bh);
    c.fill();
  }
}

const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let activeCanvas = null, activeBtn = null;

function playSrc(src, { canvas = null, btn = null, read = false, segs = null } = {}) {
  stopAudio();
  currentSrc = src;
  activeCanvas = canvas;
  activeBtn = btn;
  readingMode = read;
  segments = segs;
  audio.src = src;
  getPeaks(src).then(p => { currentPeaks = p; if (canvas) drawWave(canvas, p, 0); });
  if (read) startReading();
  audio.play().catch(() => { if (readingMode) stopReading(); readingMode = false; setPlayingUI(false); toast("Ready. Press play to listen."); });
}
function stopAudio() {
  audio.pause();
  if (readingMode) stopReading();
  readingMode = false;
  setPlayingUI(false);
}
function setPlayingUI(on) {
  $("#player").classList.toggle("playing", on && activeCanvas === $("#wave"));
  $$(".cmp-play, .hist-play").forEach(b => b.classList.toggle("dark", on && b === activeBtn));
}
// smooth word highlight while playing (timeupdate only fires ~4 times a second)
(function tick() {
  if (readingMode && !audio.paused) highlight(0);
  requestAnimationFrame(tick);
})();
audio.addEventListener("play", () => setPlayingUI(true));
audio.addEventListener("pause", () => setPlayingUI(false));
audio.addEventListener("ended", () => {
  if (readingMode) { highlight(1); setTimeout(stopReading, 600); readingMode = false; }
  setPlayingUI(false);
  if (activeCanvas) drawWave(activeCanvas, currentPeaks, 0);
});
audio.addEventListener("timeupdate", () => {
  const p = audio.duration ? audio.currentTime / audio.duration : 0;
  if (activeCanvas) drawWave(activeCanvas, currentPeaks, p);
  if (activeCanvas === $("#wave")) $("#time").textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(audio.duration || 0)}`;
});

$("#playBtn").addEventListener("click", () => {
  if (!currentSrc) return;
  if (audio.paused) {
    if (activeCanvas !== $("#wave")) return playSrc(currentSrc, { canvas: $("#wave"), read: true, segs: lastSegments });
    if (!readingMode) { readingMode = true; startReading(); }
    audio.play();
  } else stopAudio();
});
$("#wave").addEventListener("click", e => {
  if (!audio.duration || activeCanvas !== $("#wave")) return;
  const r = e.currentTarget.getBoundingClientRect();
  audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
});
addEventListener("resize", () => { if (activeCanvas) drawWave(activeCanvas, currentPeaks, audio.duration ? audio.currentTime / audio.duration : 0); });

/* ---------- voice engines: each model runs in its own module worker ---------- */
/* Saved models live in the browser's storage, which the browser may clear when the disk runs low.
   Once a model has loaded, ask for that storage to be kept (Chrome decides on its own; Firefox may ask). */
let askedToKeep = false;
function keepSaved() {
  if (askedToKeep || !navigator.storage || !navigator.storage.persist) return;
  askedToKeep = true;
  navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
}

const makeEngine = file => ({
  worker: null, ready: false, nextId: 1, jobs: new Map(), onProgress: null,
  start() {
    if (this.worker) return;
    this.worker = new Worker(file, { type: "module" });
    this.worker.onmessage = ({ data }) => {
      if (data.type === "progress") return this.onProgress && this.onProgress(data.loaded, data.total, data.cached);
      if (data.type === "ready") { this.ready = true; keepSaved(); return; }
      const job = this.jobs.get(data.id);
      if (!job) return;
      if (data.type === "chunk") job.onChunk && job.onChunk(data.count, data.progress);
      if (data.type === "done") { this.jobs.delete(data.id); job.resolve(data); }
      if (data.type === "error") { this.jobs.delete(data.id); job.reject(new Error(data.message)); }
    };
    this.worker.onerror = e => {
      for (const j of this.jobs.values()) j.reject(new Error(e.message || "The voice engine failed to start."));
      this.jobs.clear(); this.worker = null; this.ready = false;
    };
  },
  /** Stops the worker (and any download in progress). The next generate starts a fresh one. */
  cancel() {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.ready = false;
    for (const j of this.jobs.values()) {
      const err = new Error("Cancelled");
      err.cancelled = true;
      j.reject(err);
    }
    this.jobs.clear();
  },
  generate(text, opts, onChunk) {
    this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, onChunk });
      this.worker.postMessage({ id, text, ...opts });
    });
  },
});
const engines = {
  kokoro: makeEngine("kokoro-worker.js"),
  supertonic: makeEngine("supertonic-worker.js"),
  pocket: makeEngine("pocket-worker.js"),
  sfx: makeEngine("sfx-worker.js"),
  mms: makeEngine("mms-worker.js"),
};

function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/* First-time download popup. It waits a moment before opening, so a model that is
   already in the browser cache (loads in under a second) never flashes it.
   "active" stays true while the download runs, even if the user hides the popup,
   so clicking the Generate button can bring it back (with Cancel). */
const download = {
  timer: null, active: false, engine: null,
  open(name, engine) {
    this.active = true;
    this.hidden = false;
    this.engine = engine;
    $("#dlModel").textContent = name;
    $("#dlFill").style.width = "0";
    $("#dlPct").textContent = "0%";
    $("#dlAmount").textContent = "Starting…";
    // The popup only appears once bytes actually arrive from the network (update below).
    // A model already saved in this browser loads without it.
    clearTimeout(this.timer);
  },
  show() { if (this.active) { this.hidden = false; $("#dlPopup").hidden = false; } },
  hide() { clearTimeout(this.timer); $("#dlPopup").hidden = true; },
  update(loaded, total) {
    if (this.active && !this.hidden && $("#dlPopup").hidden) this.show();
    const pct = Math.min(100, Math.round((loaded / total) * 100));
    $("#dlFill").style.width = pct + "%";
    $("#dlBar").setAttribute("aria-valuenow", pct);
    $("#dlPct").textContent = pct + "%";
    $("#dlAmount").textContent = `${MB(loaded)} of ${MB(total)} MB`;
  },
  close() { this.active = false; this.hidden = false; this.hide(); },
};
$("#dlCancel").addEventListener("click", () => {
  const e = download.engine;
  download.close();
  if (e) e.cancel();
});
$("#dlHide").addEventListener("click", () => {
  download.hidden = true; // the user put it away: don't bring it back with the next progress update
  download.hide();
  toast("Still downloading. Click the Generate button to see progress or cancel.");
});

const countWords = t => t.split(/\s+/).filter(w => w && !/^<\w+>$/.test(w)).length;
const MB = n => (n / 1048576).toFixed(0);

/* What each connected model needs: its engine, a display name, the options sent to the
   worker, and the browser caches that hold its files (for the size and Delete). */
const RUNNERS = {
  kokoro: {
    engine: engines.kokoro,
    clean: t => t.replace(/<\w+>/g, " "),
    opts: (v, s) => ({ voice: v.id, speed: s.speed }),
    caches: [{ name: "transformers-cache", match: "Kokoro-82M-v1.0-ONNX" }, { name: "kokoro-voices" }],
  },
  supertonic: {
    engine: engines.supertonic,
    clean: t => t,
    opts: (v, s) => ({ voice: v.id, speed: s.speed, lang: s.lang, steps: s.steps, pause: s.pause }),
    caches: [{ name: "zpeak-supertonic" }],
  },
  pocket: {
    engine: engines.pocket,
    clean: t => t,
    // A cloned voice sends its clip (mono, 24 kHz) so the worker can encode it the first time.
    opts: (v, s) => ({ voice: v.id, temp: s.temp, clip: v.custom ? v.pcm : null }),
    caches: [{ name: "zpeak-pocket" }],
  },
  mms: {
    engine: engines.mms,
    clean: t => t,
    opts: v => ({ lang: v.id }),
    key: o => o.lang, // each language is its own model: a new one loads (or downloads) first
    caches: [{ name: "zpeak-mms" }],
  },
  // Sound effects (its own tab). Listed here for the Models tab's size and Delete.
  sfx: { engine: engines.sfx, caches: [{ name: "zpeak-sfx" }] },
};

/** Runs a connected model and returns { url, segs, secs, took }. Status goes to the notice line and button. */
async function runModel(id, text, opts, { button = null } = {}) {
  const eng = RUNNERS[id].engine, name = MODELS[id].name;
  const key = RUNNERS[id].key && RUNNERS[id].key(opts);
  if (key !== undefined && eng.key !== key) eng.ready = false;
  const n = $("#notice");
  const label = button && button.textContent;
  const setBtn = (t, level) => {
    if (!button) return;
    button.textContent = t;
    if (level === undefined) return button.classList.remove("is-busy");
    button.classList.add("is-busy");
    button.style.setProperty("--level", level);
  };
  if (!eng.ready) {
    n.hidden = false;
    n.textContent = `Loading ${name}…`;
    download.open(name, eng);
    eng.onProgress = (l, t, cached) => {
      if (t < 5 * 1048576) return; // skip the tiny config files before the model starts
      if (cached && l < t) {
        // Already saved in this browser: no download popup, just a short load.
        download.close();
        const pct = Math.min(99, Math.round((l / t) * 100));
        setBtn(`Loading ${pct}%`, Math.max(.12, pct / 100));
        n.textContent = `Loading ${name} from this browser…`;
        return;
      }
      if (l >= t) {
        setBtn("Preparing…", .95);
        n.textContent = `${cached ? "" : "Downloaded. "}Preparing ${name} (this can take a few seconds)…`;
        download.close();
        return;
      }
      const pct = Math.min(99, Math.round((l / t) * 100));
      setBtn(`Loading ${pct}%`, Math.max(.12, pct / 100));
      n.textContent = `Downloading ${name}: ${MB(l)} of ${MB(t)} MB`;
      download.update(l, t);
    };
  }
  setBtn(eng.ready ? "Generating 0%" : "Loading…", .12);
  const t0 = performance.now();

  /* Smooth progress. The worker only reports back now and then (Kokoro: per sentence,
     Supertonic: per quality step), and the first report includes a warm-up, so between
     reports we estimate from this device's measured speed (chars per second, remembered
     between visits), never going past 95% or backwards. Each report corrects the estimate. */
  const totalChars = text.replace(/\s+/g, "").length || 1;
  const RATE_KEY = `zpeak.${id}.charsPerSec`;
  let rate = parseFloat(localStorage.getItem(RATE_KEY)) || 2;
  let genStart = null, done = 0, shown = 0;
  const show = p => {
    shown = Math.max(shown, Math.min(p, 1));
    const pct = Math.round(shown * 100);
    setBtn(`Generating ${pct}%`, Math.max(.12, shown));
    n.hidden = false;
    n.textContent = `Making speech on this device: ${pct}%`;
  };
  const ticker = setInterval(() => {
    if (!eng.ready) return;
    if (genStart === null) { genStart = performance.now(); download.close(); }
    const est = ((performance.now() - genStart) / 1000) * rate / totalChars;
    show(Math.min(.95, Math.max(done, est)));
  }, 200);

  try {
    const res = await eng.generate(text, opts, (count, progress) => {
      download.close();
      done = progress;
      if (genStart !== null) {
        const secs = (performance.now() - genStart) / 1000;
        if (secs > 0.5 && progress > 0) rate = (progress * totalChars) / secs;
      }
      show(progress);
    });
    if (key !== undefined) eng.key = key;
    if (genStart !== null) {
      const secs = (performance.now() - genStart) / 1000;
      if (secs > 0.5) localStorage.setItem(RATE_KEY, String(totalChars / secs));
    }
    const total = res.chunks.reduce((a, c) => a + c.audio.length, 0);
    const all = new Float32Array(total);
    const segs = [];
    let off = 0, w0 = 0;
    for (const c of res.chunks) {
      all.set(c.audio, off);
      const nWords = Math.max(1, countWords(c.text));
      segs.push({ start: off / res.rate, end: (off + c.audio.length) / res.rate, w0, n: nWords });
      off += c.audio.length; w0 += nWords;
    }
    return { url: URL.createObjectURL(encodeWav(all, res.rate)), segs, secs: total / res.rate, took: (performance.now() - (genStart ?? t0)) / 1000 };
  } finally {
    clearInterval(ticker);
    download.close();
    setBtn(label);
  }
}

/* ---------- downloaded model: show its size, let the user delete it ---------- */
const storage = {
  async entries(id) {
    if (!("caches" in window) || !RUNNERS[id]) return [];
    const out = [];
    for (const c of RUNNERS[id].caches) {
      if (!(await caches.has(c.name))) continue;
      const cache = await caches.open(c.name);
      for (const req of await cache.keys()) {
        if (c.match && !req.url.includes(c.match)) continue;
        out.push({ cache, req });
      }
    }
    return out;
  },
  async size(id) {
    let bytes = 0;
    for (const { cache, req } of await this.entries(id)) {
      const res = await cache.match(req);
      if (!res) continue;
      const len = parseInt(res.headers.get("content-length"), 10);
      bytes += Number.isFinite(len) ? len : (await res.blob()).size;
    }
    return bytes;
  },
  /** Updates the Models tab if it is open (after a download, a delete or a generate). */
  refresh() {
    if (!$('.view[data-view="models"]').hidden) renderModels();
  },
  async remove(id) {
    RUNNERS[id].engine.cancel();
    for (const { cache, req } of await this.entries(id)) await cache.delete(req);
    await this.refresh();
  },
};

/* ---------- generate ---------- */
let lastSegments = null, genBusy = false, genEngine = null, genStopped = false;
function setGenBusy(on, engine = null) {
  genBusy = on;
  genEngine = on ? engine : null;
  if (on) genStopped = false;
  const b = $("#generateBtn");
  b.setAttribute("aria-busy", String(on));
  b.title = on ? "Working… click to see the download progress" : "";
  $("#stopBtn").hidden = !on || !engine;
  $("#clearBtn").hidden = on && !!engine;
}
// Stopping ends the model's worker. The model stays saved, so the next Generate reloads it in a few seconds.
$("#stopBtn").addEventListener("click", () => {
  if (!genEngine) return;
  genStopped = true;
  download.close();
  genEngine.cancel();
});
$("#generateBtn").addEventListener("click", async () => {
  const text = scriptText();
  if (!text) return;
  const m = model(), v = currentVoice(), btn = $("#generateBtn"), n = $("#notice");
  // While busy the button stays clickable: during a download it reopens the download popup.
  if (genBusy) { download.show(); return; }
  stopAudio();
  const run = RUNNERS[m.id];
  setGenBusy(true, run && run.engine);
  let src, segs = null;

  if (run) {
    try {
      const r = await runModel(m.id, run.clean(text), run.opts(v, state.settings[m.id]), { button: btn });
      src = r.url; segs = r.segs;
      n.hidden = true;
    } catch (err) {
      setGenBusy(false);
      n.hidden = false;
      n.textContent = genStopped ? "Stopped."
        : err.cancelled ? "Download cancelled. Press Generate to start it again."
        : `${m.name} couldn't run: ${err.message}. Check your internet connection for the first download, then try again.`;
      return;
    }
  } else {
    await new Promise(r => setTimeout(r, 400));
    src = v.custom && v.url ? v.url : m.sample;
    n.hidden = false;
    n.textContent = `${m.name} isn't connected yet. Playing its reference clip (${m.sampleVoice}), so this is not your text.`;
  }
  setGenBusy(false);

  lastSegments = segs;
  storage.refresh();
  $("#player").hidden = false;
  $("#download").href = src;
  $("#download").download = `zpeak-${m.id}-${v.id}.wav`;
  state.history.unshift({ text, model: m.name, voice: v.name, src, segs, settings: { ...state.settings[m.id] }, at: new Date() });
  $("#historyCount").textContent = state.history.length;
  playSrc(src, { canvas: $("#wave"), read: true, segs });
});

$("#previewBtn").addEventListener("click", async () => {
  const m = model(), v = currentVoice(), b = $("#previewBtn");
  if (v.custom && v.url) return playSrc(v.url);
  const run = RUNNERS[m.id];
  if (run) {
    if (genBusy) return download.show();
    b.disabled = true;
    try {
      // The preview line is English, so Supertonic is told to read it as English.
      const opts = { ...run.opts(v, state.settings[m.id]), lang: "en" };
      const r = await runModel(m.id, `Hi, I'm ${v.name}. This is how I sound.`, opts);
      playSrc(r.url);
      storage.refresh();
    } catch (err) {
      if (err.cancelled) { $("#notice").textContent = "Download cancelled."; }
      else toast(`Preview failed: ${err.message}`);
    } finally { b.disabled = false; }
    return;
  }
  if (v.id === m.sampleVoice) { playSrc(m.sample); toast(`Preview: ${v.name}`); }
});

/* ---------- clone ---------- */
let recorder = null, recChunks = [], recStart = 0, recTick = null, cloneBlobUrl = null;

function renderClone() {

  const off = state.model !== "pocket";
  const lede = $("[data-view=clone] .lede");
  lede.innerHTML = off
    ? `Make a voice from a short recording. Only <b>Pocket TTS</b> can do this, and you're using <b>${model().name}</b>. <button class="btn btn-line mono" id="switchPocket" style="margin-left:6px">Switch to Pocket TTS</button>`
    : `Make a voice from a short recording. Your clip stays on this device.`;
  const sw = $("#switchPocket");
  if (sw) sw.addEventListener("click", () => { setModel("pocket"); renderClone(); });
  renderCloneList();
  updateCloneSave();

}
function updateCloneSave() {
  $("#cloneSave").disabled = !(cloneBlobUrl && $("#cloneConsent").checked);
}
$("#cloneConsent").addEventListener("change", updateCloneSave);

$("#recBtn").addEventListener("click", async () => {
  if (recorder && recorder.state === "recording") return recorder.stop();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    recChunks = [];
    recorder.ondataavailable = e => recChunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      clearInterval(recTick);
      $("#recBtn").classList.remove("on");
      const secs = (performance.now() - recStart) / 1000;
      setCloneClip(URL.createObjectURL(new Blob(recChunks, { type: recorder.mimeType })));
      $("#recState").textContent = secs < 5 ? "A bit short. Try 5–10 seconds." : "Recorded. Listen back below.";
    };
    recorder.start();
    recStart = performance.now();
    $("#recBtn").classList.add("on");
    $("#recState").textContent = "Recording… click to stop";
    recTick = setInterval(() => {
      const s = (performance.now() - recStart) / 1000;
      $("#recTimer").textContent = s.toFixed(1) + " s";
      if (s >= 12) recorder.stop();
    }, 100);
  } catch {
    toast("Microphone access was blocked. You can upload a clip instead.");
  }
});
$("#uploadInput").addEventListener("change", e => {
  const f = e.target.files[0];
  if (!f) return;
  setCloneClip(URL.createObjectURL(f));
  $("#recState").textContent = f.name;
  if (!$("#cloneName").value) $("#cloneName").value = f.name.replace(/\.[^.]+$/, "").slice(0, 32);
});
function setCloneClip(url) {
  cloneBlobUrl = url;
  const p = $("#clonePreview");
  p.src = url;
  p.hidden = false;
  updateCloneSave();
}
/** Decodes a recorded or uploaded clip to mono at 24 kHz (what Pocket TTS expects), up to 10 s. */
async function clipToPcm(url) {
  const RATE = 24000;
  const buf = await (await fetch(url)).arrayBuffer();
  const decoded = await new OfflineAudioContext(1, RATE, RATE).decodeAudioData(buf);
  const len = Math.min(decoded.length, RATE * 10);
  const out = new Float32Array(len);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += ch[i] / decoded.numberOfChannels;
  }
  return out;
}

$("#cloneSave").addEventListener("click", async () => {
  const name = $("#cloneName").value.trim() || `My voice ${state.clones.length + 1}`;
  let pcm;
  try {
    pcm = await clipToPcm(cloneBlobUrl);
  } catch {
    toast("That clip couldn't be read. Try another recording or a WAV or MP3 file.");
    return;
  }
  if (pcm.length < 24000 * 2) { toast("That clip is too short. Use 5–10 seconds of speech."); return; }
  const v = { id: "clone-" + Date.now(), name, lang: "English", gender: "Cloned", custom: true, url: cloneBlobUrl, pcm };
  state.clones.unshift(v);
  state.voice.pocket = v.id;
  cloneBlobUrl = null;
  $("#clonePreview").hidden = true;
  $("#cloneName").value = "";
  $("#cloneConsent").checked = false;
  $("#recState").textContent = "Record 5–10 seconds";
  $("#recTimer").textContent = "0.0 s";
  updateCloneSave();
  renderCloneList();
  if (state.model === "pocket") renderVoiceCard();
  toast(`Saved “${name}”. It's now the Pocket TTS voice.`);
});
function renderCloneList() {
  const box = $("#cloneList");
  box.classList.toggle("empty", !state.clones.length);
  if (!state.clones.length) { box.textContent = "No cloned voices yet."; return; }
  box.innerHTML = "";
  for (const v of state.clones) {
    const row = document.createElement("div");
    row.className = "row-item";
    row.innerHTML = `<div class="grow"><p class="t">${escapeHtml(v.name)}</p><p class="m">Cloned · Pocket TTS</p></div>
      <button class="btn btn-line mono use">Use</button>
      <button class="icon-btn del" aria-label="Delete"><svg viewBox="0 0 20 20"><path d="M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10"/></svg></button>`;
    $(".use", row).addEventListener("click", () => {
      setModel("pocket"); state.voice.pocket = v.id; renderVoiceCard(); showView("tts");
    });
    $(".del", row).addEventListener("click", () => {
      state.clones = state.clones.filter(x => x !== v);
      if (state.voice.pocket === v.id) state.voice.pocket = MODELS.pocket.defaultVoice;
      renderCloneList(); renderVoiceCard();
    });
    box.appendChild(row);
  }
}
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- compare ---------- */
function renderCompare() {
  const grid = $("#compareGrid");
  grid.innerHTML = "";
  for (const m of Object.values(MODELS)) {
    const card = document.createElement("div");
    card.className = "card cmp";
    card.innerHTML = `
      <h4>${m.name}</h4><p class="line">${m.line}</p>
      ${m.sample ? `<canvas height="48"></canvas>
      <div class="foot">
        <button class="icon-btn cmp-play" aria-label="Play ${m.name}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z" fill="currentColor" stroke="none"/></svg></button>
        <span class="mono muted">Voice: ${m.sampleVoice}</span>
      </div>` : `<p class="mono muted no-sample">No sample yet</p>`}
      <dl>
        <dt>Size</dt><dd>${m.params} parameters · ${m.download}</dd>
        <dt>Output</dt><dd>${m.rate}</dd>
        <dt>Voices</dt><dd>${m.voicesLabel || `${m.voices.length} presets${m.clone ? " + your own" : ""}`}</dd>
        <dt>Licence</dt><dd>${m.license}</dd>
      </dl>
      <button class="btn btn-line mono use" ${m.available ? "" : "disabled"}>${m.available ? "Use in Studio" : "Coming soon"}</button>`;
    const cv = $("canvas", card), pb = $(".cmp-play", card);
    if (m.sample) {
      getPeaks(m.sample).then(p => drawWave(cv, p, 0));
      pb.addEventListener("click", () => {
        if (activeBtn === pb && !audio.paused) return stopAudio();
        playSrc(m.sample, { canvas: cv, btn: pb });
      });
    }
    $(".use", card).addEventListener("click", () => { setModel(m.id); showView("tts"); });
    grid.appendChild(card);
  }
}

/* ---------- history ---------- */
function renderHistory() {
  const box = $("#historyList");
  box.classList.toggle("empty", !state.history.length);
  if (!state.history.length) { box.textContent = "Nothing generated yet."; return; }
  box.innerHTML = "";
  for (const h of state.history) {
    const row = document.createElement("div");
    row.className = "row-item";
    row.innerHTML = `
      <button class="icon-btn hist-play" aria-label="Play"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z" fill="currentColor" stroke="none"/></svg></button>
      <div class="grow"><p class="t">${escapeHtml(h.text)}</p>
      <p class="m">${h.model} · ${escapeHtml(h.voice)} · ${h.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p></div>
      <a class="icon-btn" href="${h.src}" download aria-label="Download"><svg viewBox="0 0 20 20"><path d="M10 3v10M6 9l4 4 4-4M4 17h12"/></svg></a>`;
    const pb = $(".hist-play", row);
    pb.addEventListener("click", () => (activeBtn === pb && !audio.paused ? stopAudio() : playSrc(h.src, { btn: pb })));
    box.appendChild(row);
  }
}

/* ---------- models: what is saved in this browser ---------- */
const sizeText = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : Math.max(1, Math.round(b / 1048576)) + " MB";
let modelsRender = 0;
async function renderModels() {
  const mine = ++modelsRender;
  const rows = await Promise.all([...Object.values(MODELS), SFX_MODEL].map(async m => {
    let bytes = 0;
    if (RUNNERS[m.id]) { try { bytes = await storage.size(m.id); } catch {} }
    return { m, bytes };
  }));
  let est = null;
  try { est = navigator.storage && await navigator.storage.estimate(); } catch {}
  if (mine !== modelsRender) return; // a newer render started meanwhile

  // A model counts as saved once most of its download is in the cache; less than that is a download in progress or cut short.
  const full = r => r.bytes >= 0.8 * parseFloat(r.m.download.replace(/[^\d.]/g, " ").trim()) * 1048576;
  const saved = rows.filter(r => r.bytes > 0 && full(r)), total = rows.reduce((a, r) => a + r.bytes, 0);
  const usable = rows.filter(r => RUNNERS[r.m.id]).length;
  $("#modelsSum").innerHTML = `
    <div><span class="big">${saved.length} of ${usable}</span><span class="small muted">models saved</span></div>
    <div><span class="big">${total ? sizeText(total) : "0 MB"}</span><span class="small muted">used by models</span></div>
    ${est && est.quota ? `<div><span class="big">${sizeText(est.quota - est.usage)}</span><span class="small muted">space left for this site</span></div>` : ""}`;

  const box = $("#modelsList");
  box.innerHTML = "";
  for (const r of rows) {
    const { m, bytes } = r, partial = bytes > 0 && !full(r);
    const row = document.createElement("div");
    row.className = "row-item model-row";
    const status = !RUNNERS[m.id] ? `<span class="tag">Coming soon</span>`
      : partial ? `<span class="tag">Partly downloaded · ${sizeText(bytes)}</span>`
      : bytes ? `<span class="tag ok">Saved · ${sizeText(bytes)}</span>`
      : `<span class="tag">Not downloaded</span>`;
    const meta = !RUNNERS[m.id] ? `${m.download} when it's added`
      : partial ? `Finishes downloading (${m.download} in all) the next time you use it`
      : bytes ? `${m.params} parameters · ${m.license}`
      : `Downloads ${m.download} the first time you use it`;
    row.innerHTML = `
      <div class="grow"><p class="t">${m.name} <span class="ver">${m.version}</span></p><p class="m">${meta}</p></div>
      ${status}
      ${RUNNERS[m.id] ? `<button class="btn btn-line use">${m.id === "sfx" ? "Open" : state.model === m.id ? "In use" : "Use"}</button>` : ""}
      ${bytes ? `<button class="btn btn-line del" title="Remove it from this browser. Other browsers and devices keep their own copy.">Delete</button>` : ""}`;
    const use = $(".use", row);
    if (use) {
      use.disabled = state.model === m.id;
      use.addEventListener("click", () => {
        if (m.id === "sfx") return showView("sfx");
        setModel(m.id); showView("tts");
      });
    }
    const del = $(".del", row);
    if (del) {
      let timer;
      del.addEventListener("click", async () => {
        if (!del.classList.contains("confirm")) {
          del.classList.add("confirm");
          del.textContent = "Confirm delete";
          clearTimeout(timer);
          timer = setTimeout(() => { del.classList.remove("confirm"); del.textContent = "Delete"; }, 4000);
          return;
        }
        clearTimeout(timer);
        del.disabled = true;
        stopAudio();
        await storage.remove(m.id);
        toast(`${m.name} deleted from this browser. It downloads again next time you use it.`);
      });
    }
    box.appendChild(row);
  }
}

/* ---------- sound effects ---------- */
const sfx = { clips: [], busy: false, stopped: false };

function encodeWavStereo(left, right, rate) {
  const n = left.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, left[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, right[i])) * 32767, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

function renderSfx() {
  const box = $("#sfxExamples");
  if (!box.childElementCount) {
    for (const [label, text] of SFX_EXAMPLES) {
      const b = document.createElement("button");
      b.className = "chip";
      b.textContent = label;
      b.title = text;
      b.addEventListener("click", () => { $("#sfxPrompt").value = text; $("#sfxPrompt").focus(); });
      box.appendChild(b);
    }
  }
  const list = $("#sfxList");
  list.classList.toggle("empty", !sfx.clips.length);
  if (!sfx.clips.length) { list.textContent = "Nothing made yet. Sounds are kept until you close the tab."; return; }
  list.innerHTML = "";
  for (const c of sfx.clips) {
    const row = document.createElement("div");
    row.className = "row-item";
    row.innerHTML = `
      <button class="icon-btn sfx-play" aria-label="Play"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z" fill="currentColor" stroke="none"/></svg></button>
      <div class="grow"><p class="t">${escapeHtml(c.text)}</p><p class="m">${c.secs} s · made in ${Math.round(c.took)} s${c.device ? ` on the ${c.device === "gpu" ? "graphics card" : "CPU"}` : ""}</p></div>
      <a class="icon-btn" href="${c.url}" download="zpeak-sfx-${c.n}.wav" aria-label="Download WAV" title="Download WAV">
        <svg viewBox="0 0 20 20"><path d="M10 3v10M6 9l4 4 4-4M4 17h12"/></svg></a>`;
    const pb = $(".sfx-play", row);
    pb.addEventListener("click", () => {
      if (activeBtn === pb && !audio.paused) return stopAudio();
      playSrc(c.url, { btn: pb });
    });
    list.appendChild(row);
  }
}

$("#sfxLen").addEventListener("input", e => {
  $("#sfxLenVal").textContent = e.target.value + " s";
  e.target.style.setProperty("--p", ((e.target.value - 1) / 9) * 100 + "%");
});
$("#sfxLen").dispatchEvent(new Event("input"));
$("#sfxPrompt").addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); $("#sfxGen").click(); }
});
$("#sfxStop").addEventListener("click", () => {
  sfx.stopped = true;
  download.close();
  engines.sfx.cancel();
});

$("#sfxGen").addEventListener("click", async () => {
  const text = $("#sfxPrompt").value.trim(), btn = $("#sfxGen"), n = $("#sfxNotice");
  if (sfx.busy) { download.show(); return; }
  if (!text) { $("#sfxPrompt").focus(); toast("Describe the sound first."); return; }
  const secs = Number($("#sfxLen").value), eng = engines.sfx;
  stopAudio();
  sfx.busy = true; sfx.stopped = false;
  $("#sfxStop").hidden = false;
  const setBtn = (t, level) => {
    btn.textContent = t;
    if (level === undefined) return btn.classList.remove("is-busy");
    btn.classList.add("is-busy");
    btn.style.setProperty("--level", level);
  };
  const say = t => { n.hidden = false; n.textContent = t; };
  if (!eng.ready) {
    say(`Loading ${SFX_MODEL.name}…`);
    download.open(SFX_MODEL.name, eng);
    eng.onProgress = (l, t, cached) => {
      const pct = Math.min(99, Math.round((l / t) * 100));
      if (cached) { download.close(); setBtn(`Loading ${pct}%`, Math.max(.12, pct / 100)); say(`Loading ${SFX_MODEL.name} from this browser…`); return; }
      if (l >= t) { download.close(); setBtn("Preparing…", .95); say(`Preparing ${SFX_MODEL.name} (this can take half a minute)…`); return; }
      setBtn(`Loading ${pct}%`, Math.max(.12, pct / 100));
      say(`Downloading ${SFX_MODEL.name}: ${MB(l)} of ${MB(t)} MB`);
      download.update(l, t);
    };
  }
  setBtn(eng.ready ? "Generating 0%" : "Loading…", .12);
  try {
    const res = await eng.generate(text, { seconds: secs }, (count, progress) => {
      download.close();
      const pct = Math.round(progress * 100);
      setBtn(`Generating ${pct}%`, Math.max(.12, progress));
      say(`Making the sound on this device: ${pct}%`);
    });
    const url = URL.createObjectURL(encodeWavStereo(res.left, res.right, res.rate));
    const clip = { n: sfx.clips.length + 1, text, secs, took: res.took, device: res.device, url };
    sfx.clips.unshift(clip);
    n.hidden = true;
    renderSfx();
    storage.refresh();
    const pb = $("#sfxList .sfx-play");
    playSrc(url, { btn: pb });
  } catch (err) {
    say(sfx.stopped ? "Stopped."
      : err.cancelled ? "Download cancelled. Press Generate to start it again."
      : `${SFX_MODEL.name} couldn't run: ${err.message}. Check your internet connection for the first download, then try again.`);
  } finally {
    sfx.busy = false;
    $("#sfxStop").hidden = true;
    download.close();
    setBtn("Generate");
  }
});

/* ---------- about ---------- */
function renderAbout() {
  $("#aboutGrid").innerHTML = [...Object.values(MODELS), SFX_MODEL].map(m => `
    <div class="card">
      <h4>${m.name} <span class="ver">${m.version}</span></h4>
      <p class="line">${m.line}</p>
      <p>${m.about}</p>
      <dl class="facts">
        <dt>Size</dt><dd>${m.params} parameters · ${m.download}</dd>
        <dt>Audio</dt><dd>${m.rate}</dd>
        <dt>Voices</dt><dd>${m.voicesLabel || m.voices.length + " voices"}${m.clone ? " + your own" : ""}</dd>
        <dt>Licence</dt><dd>${m.license}</dd>
      </dl>
    </div>`).join("") + `
    <div class="card">
      <h4>How it runs</h4>
      <p>Zpeak is a static page with no server behind it. The first time you use a model, your browser downloads it from Hugging Face and keeps it for next time. After that, speech is made on your laptop or phone and your text never leaves it.</p>
      <p>${window.crossOriginIsolated ? "This browser lets Zpeak use several CPU cores, which makes Kokoro-82M faster." : "This browser runs Zpeak on one CPU core."} Press <kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"}</kbd> + <kbd>Enter</kbd> in the Studio to generate.</p>
    </div>`;
}

/* ---------- boot ---------- */
updateCount();
if (location.hash === "#studio") openStudio();

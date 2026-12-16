/* Speakeasy UI. The engines are not connected yet: Generate plays each model's
   reference clip so the whole flow (player, waveform, word highlight, history) can be tried. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  model: "kokoro",
  voice: {},        // model id -> voice id
  settings: {},     // model id -> { key: value }
  clones: [],       // cloned voices (Pocket TTS)
  history: [],
  tip: 0,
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
(async function detectDevice() {
  const box = $("#deviceStatus"), txt = $("#deviceText");
  let gpu = false;
  try { gpu = !!(navigator.gpu && (await navigator.gpu.requestAdapter())); } catch {}
  const cores = navigator.hardwareConcurrency || "?";
  txt.textContent = gpu ? `This device · WebGPU` : `This device · CPU · ${cores} threads`;
  box.title = gpu
    ? "Your browser supports WebGPU. The models can use your graphics chip."
    : "No WebGPU here. The models will run on the CPU (WebAssembly), which is slower.";
  box.classList.add("ready");
})();

/* ---------- views ---------- */
function showView(name) {
  $$(".view").forEach(v => (v.hidden = v.dataset.view !== name));
  $$("[data-view]").forEach(b => {
    if (b.tagName === "BUTTON") b.classList.toggle("is-active", b.dataset.view === name);
  });
  if (name === "compare") renderCompare();
  if (name === "history") renderHistory();
  if (name === "about") renderAbout();
  if (name === "clone") renderClone();
  if (name !== "tts") stopAudio();
}
$$("button[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

/* ---------- render ---------- */
function renderAll() {
  const m = model();
  $("#modelBadge").textContent = m.name;
  $("#modelName").textContent = m.name;
  $("#modelVer").textContent = m.version;
  $("#modelLine").textContent = m.line;
  $("#cloneVoiceBtn").disabled = !m.clone;
  $("#cloneVoiceBtn").title = m.clone ? "Make a voice from your own recording" : `${m.name} can't clone voices. Pocket TTS can.`;
  renderVoiceCard();
  renderChips();
  renderSettings();
  renderTips();
  updateCount();
}

function initials(v) {
  return v.custom ? v.name.slice(0, 2).toUpperCase() : v.id.replace(/^[a-z]{2}_/, "").slice(0, 2).toUpperCase();
}
function avatarClass(v) {
  return v.custom ? "avatar c" : v.gender === "Female" ? "avatar f" : "avatar";
}

function renderVoiceCard() {
  const m = model(), v = currentVoice();
  const av = $("#voiceAvatar");
  av.className = avatarClass(v);
  av.textContent = initials(v);
  $("#voiceName").textContent = v.name;
  $("#voiceDesc").textContent = v.custom ? "Cloned voice · Pocket TTS" : `${v.lang} · ${v.gender} · ${v.id}`;
  const canPreview = v.id === m.sampleVoice || v.custom;
  $("#previewBtn").disabled = !canPreview;
  $("#previewBtn").title = canPreview ? "Preview" : "Preview will work once the engine is connected";
}

function renderChips() {
  const m = model(), box = $("#chips");
  box.innerHTML = "";
  if (!m.tags.length) {
    box.innerHTML = `<span class="hint">${m.name} reads plain text. Use punctuation for pauses.</span>`;
    return;
  }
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

function renderTips() {
  const tips = model().tips;
  state.tip = Math.min(state.tip, tips.length - 1);
  $("#tipTitle").textContent = tips[state.tip][0];
  $("#tipBody").textContent = tips[state.tip][1];
  const dots = $("#tipDots");
  dots.innerHTML = "";
  tips.forEach((_, i) => {
    const d = document.createElement("button");
    d.className = i === state.tip ? "is-active" : "";
    d.setAttribute("aria-label", `Tip ${i + 1}`);
    d.addEventListener("click", () => { state.tip = i; renderTips(); });
    dots.appendChild(d);
  });
}
setInterval(() => {
  if ($("#studio").hidden || document.hidden) return;
  state.tip = (state.tip + 1) % model().tips.length;
  renderTips();
}, 9000);

/* ---------- model menu ---------- */
function renderModelMenu() {
  const menu = $("#modelMenu");
  menu.innerHTML = Object.values(MODELS).map(m => `
    <button class="model-opt ${m.id === state.model ? "is-active" : ""}" role="option" data-id="${m.id}" aria-selected="${m.id === state.model}">
      <span class="row">${m.name} ${m.clone ? '<span class="badge">Clones voices</span>' : ""}</span>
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
  if (id === state.model) return;
  stopAudio();
  state.model = id;
  state.tip = 0;
  $("#player").hidden = true;
  $("#notice").hidden = true;
  renderAll();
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
      b.innerHTML = `<span class="${avatarClass(v)}">${initials(v)}</span>
        <span class="grow"><span>${v.name}</span><br><span class="id">${v.custom ? "CLONED" : v.id + " · " + v.gender}</span></span>`;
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
  $("#charCount").textContent = `${n.toLocaleString()} chars`;
  $("#generateBtn").disabled = n === 0;
}
script.addEventListener("input", updateCount);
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
function highlight(p) {
  if (!words.length) return;
  const idx = Math.min(words.length - 1, Math.floor(p * words.length));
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
  const on = css.getPropertyValue("--ink").trim(), off = css.getPropertyValue("--line-2").trim();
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

function playSrc(src, { canvas = null, btn = null, read = false } = {}) {
  stopAudio();
  currentSrc = src;
  activeCanvas = canvas;
  activeBtn = btn;
  readingMode = read;
  audio.src = src;
  getPeaks(src).then(p => { currentPeaks = p; if (canvas) drawWave(canvas, p, 0); });
  if (read) startReading();
  audio.play().catch(() => toast("Couldn't play the audio in this browser."));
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
  if (readingMode) highlight(p);
});

$("#playBtn").addEventListener("click", () => {
  if (!currentSrc) return;
  if (audio.paused) {
    if (activeCanvas !== $("#wave")) return playSrc(currentSrc, { canvas: $("#wave"), read: true });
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

/* ---------- generate ---------- */
$("#generateBtn").addEventListener("click", async () => {
  const text = scriptText();
  if (!text) return;
  const m = model(), v = currentVoice(), btn = $("#generateBtn");
  stopAudio();
  btn.disabled = true;
  btn.textContent = "Generating…";
  await new Promise(r => setTimeout(r, 700));
  btn.textContent = "Generate";
  btn.disabled = false;

  const src = v.custom && v.url ? v.url : m.sample;
  $("#player").hidden = false;
  $("#download").href = src;
  $("#download").download = `${m.id}-${v.id}.wav`;
  const n = $("#notice");
  n.hidden = false;
  n.textContent = `Engine not connected yet. Playing the ${m.name} reference clip (${m.sampleVoice}), so this is not your text.`;

  state.history.unshift({ text, model: m.name, voice: v.name, src, settings: { ...state.settings[m.id] }, at: new Date() });
  $("#historyCount").textContent = state.history.length;
  playSrc(src, { canvas: $("#wave"), read: true });
});

$("#previewBtn").addEventListener("click", () => {
  const m = model(), v = currentVoice();
  if (v.custom && v.url) return playSrc(v.url);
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
$("#cloneSave").addEventListener("click", () => {
  const name = $("#cloneName").value.trim() || `My voice ${state.clones.length + 1}`;
  const v = { id: "clone-" + Date.now(), name, lang: "English", gender: "Cloned", custom: true, url: cloneBlobUrl };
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
    row.innerHTML = `<span class="avatar c" style="width:34px;height:34px;font-size:11px">${initials(v)}</span>
      <div class="grow"><p class="t">${escapeHtml(v.name)}</p><p class="m">Cloned · Pocket TTS</p></div>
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
      <canvas height="48"></canvas>
      <div class="foot">
        <button class="icon-btn cmp-play" aria-label="Play ${m.name}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z" fill="currentColor" stroke="none"/></svg></button>
        <span class="mono muted">Voice: ${m.sampleVoice}</span>
      </div>
      <dl>
        <dt>Size</dt><dd>${m.params} parameters · ${m.download}</dd>
        <dt>Output</dt><dd>${m.rate}</dd>
        <dt>Voices</dt><dd>${m.voices.length} presets${m.clone ? " + your own" : ""}</dd>
        <dt>Licence</dt><dd>${m.license}</dd>
      </dl>
      <button class="btn btn-line mono use">Use in Studio</button>`;
    const cv = $("canvas", card), pb = $(".cmp-play", card);
    getPeaks(m.sample).then(p => drawWave(cv, p, 0));
    pb.addEventListener("click", () => {
      if (activeBtn === pb && !audio.paused) return stopAudio();
      playSrc(m.sample, { canvas: cv, btn: pb });
    });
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

/* ---------- about ---------- */
function renderAbout() {
  $("#aboutGrid").innerHTML = Object.values(MODELS).map(m => `
    <div class="card">
      <h4>${m.name}</h4>
      <p>${m.about}</p>
      <div class="facts">
        <span>${m.params} params</span><span>${m.download}</span><span>${m.rate}</span>
        <span>${m.voices.length} voices</span>${m.clone ? "<span>Voice cloning</span>" : ""}<span>${m.license}</span>
      </div>
    </div>`).join("") + `
    <div class="card">
      <h4>How it runs</h4>
      <p>The page is static. When you generate, your browser downloads the model once and keeps it in its cache. The audio is made on your laptop or phone, so your text is never sent to a server. A browser with WebGPU (recent Chrome or Edge) is much faster. Without it, the models run on the CPU.</p>
    </div>`;
}

/* ---------- boot ---------- */
updateCount();
if (location.hash === "#studio") openStudio();

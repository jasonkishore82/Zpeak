/* What each model really supports. The UI is built from this file, so
   a control appears only if the model has it. Check the ranges when the engines are wired up. */

const LANG = {
  a: "American English", b: "British English", e: "Spanish", f: "French", h: "Hindi",
  i: "Italian", j: "Japanese", p: "Portuguese (BR)", z: "Mandarin",
};

function kokoroVoice(id) {
  const [pre, name] = id.split("_");
  return {
    id,
    name: name[0].toUpperCase() + name.slice(1),
    lang: LANG[pre[0]],
    gender: pre[1] === "f" ? "Female" : "Male",
  };
}

// kokoro-js runs only the English voices in the browser (American "a" and British "b").
const KOKORO_IDS = [
  "af_heart", "af_alloy", "af_aoede", "af_bella", "af_jessica", "af_kore", "af_nicole", "af_nova",
  "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam",
  "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
];

const SUPERTONIC_LANGS = [
  ["en", "English"], ["ko", "Korean"], ["ja", "Japanese"], ["ar", "Arabic"], ["bg", "Bulgarian"],
  ["cs", "Czech"], ["da", "Danish"], ["de", "German"], ["el", "Greek"], ["es", "Spanish"],
  ["et", "Estonian"], ["fi", "Finnish"], ["fr", "French"], ["hi", "Hindi"], ["hr", "Croatian"],
  ["hu", "Hungarian"], ["id", "Indonesian"], ["it", "Italian"], ["lt", "Lithuanian"], ["lv", "Latvian"],
  ["nl", "Dutch"], ["pl", "Polish"], ["pt", "Portuguese"], ["ro", "Romanian"], ["ru", "Russian"],
  ["sk", "Slovak"], ["sl", "Slovenian"], ["sv", "Swedish"], ["tr", "Turkish"], ["uk", "Ukrainian"],
  ["vi", "Vietnamese"],
];

const MODELS = {
  kokoro: {
    id: "kokoro",
    name: "Kokoro-82M",
    version: "v1.0",
    line: "Natural English voices · light enough for a CPU",
    params: "82M",
    download: "≈ 90 MB",
    rate: "24 kHz",
    license: "Apache 2.0",
    available: true,
    clone: false,
    sample: "samples/kokoro-af_heart.wav",
    sampleVoice: "af_heart",
    voices: KOKORO_IDS.map(kokoroVoice),
    defaultVoice: "af_heart",
    settings: [
      { key: "speed", label: "Speed", min: 0.5, max: 2, step: 0.05, value: 1, lo: "Slower", hi: "Faster", fmt: v => v.toFixed(2) + "×" },
    ],
    tags: [],
    tips: [
      ["Punctuation sets the pace", "Commas give short pauses and full stops give longer ones. An ellipsis (…) makes a soft, trailing pause."],
      ["American or British", "Voice IDs starting with a are American English and b are British English. Pick one that matches your spelling and accent."],
      ["Spell out tricky words", "If a name is said wrongly, write it the way it sounds, for example “Kee-ah” for “Kia”."],
    ],
    about: "A small, high-quality model by hexgrad, running in your browser through kokoro-js. The browser version has 28 English voices (American and British). The first run downloads about 90 MB, which the browser keeps for next time.",
  },

  supertonic: {
    id: "supertonic",
    name: "Supertonic 3",
    version: "v3",
    line: "31 languages · 44.1 kHz",
    params: "99M",
    download: "≈ 380 MB",
    rate: "44.1 kHz",
    license: "OpenRAIL-M",
    available: true,
    clone: false,
    sample: "samples/supertonic3-M1.wav",
    sampleVoice: "M1",
    voices: [1, 2, 3, 4, 5].flatMap(n => [
      { id: "M" + n, name: "M" + n, lang: "Multilingual", gender: "Male" },
      { id: "F" + n, name: "F" + n, lang: "Multilingual", gender: "Female" },
    ]),
    defaultVoice: "M1",
    settings: [
      { key: "lang", label: "Language", type: "select", options: SUPERTONIC_LANGS, value: "en" },
      { key: "speed", label: "Speed", min: 0.7, max: 2, step: 0.05, value: 1.05, lo: "Slower", hi: "Faster", fmt: v => v.toFixed(2) + "×" },
      { key: "steps", label: "Quality steps", min: 2, max: 16, step: 1, value: 8, lo: "Fast", hi: "Clean", fmt: v => String(v) },
      { key: "pause", label: "Pause", min: 0, max: 1, step: 0.05, value: 0.3, lo: "Tight", hi: "Spacious", fmt: v => v.toFixed(2) + " s" },
    ],
    tags: ["laugh", "breath", "sigh"],
    tips: [
      ["Add expression tags", "Put <laugh>, <breath> or <sigh> where you want them. Use the chips under the script to insert one at the cursor."],
      ["More steps, cleaner audio", "Quality steps trade speed for clarity. The default is 8. Use 4–5 for quick drafts and 12–16 for final clips."],
      ["Set the language", "Every voice can speak all 31 languages. Choose the language that matches your text for the right pronunciation."],
    ],
    about: "An on-device model by Supertone, running in your browser through ONNX Runtime Web. It has 10 voices that each speak 31 languages, and it supports expression tags. The first run downloads about 380 MB, so it suits a laptop better than a phone.",
  },

  pocket: {
    id: "pocket",
    name: "Pocket TTS",
    version: "Kyutai",
    line: "Voice cloning · English",
    params: "100M",
    download: "≈ 200 MB",
    rate: "24 kHz",
    license: "CC BY 4.0",
    available: true,
    clone: true,
    sample: "samples/pocket-tts-alba.wav",
    sampleVoice: "alba",
    voices: [
      ["alba", "Female"], ["marius", "Male"], ["javert", "Male"], ["jean", "Male"],
      ["fantine", "Female"], ["cosette", "Female"], ["eponine", "Female"], ["azelma", "Female"],
    ].map(([id, g]) => ({ id, name: id[0].toUpperCase() + id.slice(1), lang: "English", gender: g })),
    defaultVoice: "alba",
    settings: [
      { key: "temp", label: "Temperature", min: 0.1, max: 1.5, step: 0.05, value: 0.7, lo: "Steady", hi: "Varied", fmt: v => v.toFixed(2) },
    ],
    tags: [],
    tips: [
      ["Clone from a clean clip", "Use 5–10 seconds of one person speaking, with no music or echo. A headset mic works better than a laptop mic."],
      ["Temperature changes the delivery", "Lower values sound steady and even. Higher values add variety, but can drift."],
      ["Ask before you clone", "Only clone your own voice, or a voice you have clear permission to use."],
    ],
    about: "A lightweight model by Kyutai, running in your browser through ONNX Runtime Web. It has 8 English voices and can copy a voice from 5–10 seconds of audio, which never leaves your device. The first run downloads about 200 MB.",
  },

  mms: {
    id: "mms",
    name: "MMS-TTS",
    version: "Meta",
    line: "1,100+ languages · one small model per language",
    params: "36M",
    download: "≈ 30–150 MB per language",
    rate: "16 kHz",
    license: "CC BY-NC 4.0 (non-commercial)",
    available: false,
    clone: false,
    sample: null,
    sampleVoice: null,
    voices: [],
    voicesLabel: "One voice per language",
    defaultVoice: null,
    settings: [],
    tags: [],
    tips: [["Coming soon", "MMS-TTS will add speech for over 1,100 languages, including many that other models don't cover."]],
    about: "Meta's Massively Multilingual Speech project. Each language has its own small VITS model, so you download only the languages you use. The voice quality is plainer than Kokoro's, but no other open model covers as many languages. Its licence doesn't allow commercial use.",
  },
};

const COMPARE_LINE = "Delegated my whole project to an AI agent. It delegated a little too well.";

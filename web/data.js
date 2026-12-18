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

// MMS-TTS languages with a browser build (Xenova/mms-tts-*) that reads plain text
const MMS_LANGS = [
  ["eng", "English"], ["spa", "Spanish"], ["fra", "French"], ["deu", "German"], ["por", "Portuguese"],
  ["ron", "Romanian"], ["rus", "Russian"], ["ara", "Arabic"], ["hin", "Hindi"], ["vie", "Vietnamese"],
  ["yor", "Yoruba"],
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
    about: "A lightweight model by Kyutai, running in your browser through ONNX Runtime Web. It has 8 English voices and can copy a voice from 5–10 seconds of audio, which never leaves your device. The first run downloads about 200 MB.",
  },

  mms: {
    id: "mms",
    name: "MMS-TTS",
    version: "Meta · 8-bit",
    line: "11 languages · one small model per language",
    params: "36M",
    download: "≈ 38 MB per language",
    rate: "16 kHz",
    license: "CC BY-NC 4.0 (non-commercial)",
    available: true,
    clone: false,
    sample: "samples/mms-tts-eng.wav",
    sampleVoice: "eng",
    voices: MMS_LANGS.map(([id, name]) => ({ id, name, lang: "Languages", gender: "", note: "38 MB", desc: "One voice · its own 38 MB model" })),
    voicesLabel: "One voice per language, 11 languages",
    defaultVoice: "eng",
    settings: [],
    tags: [],
    about: "Meta's Massively Multilingual Speech project, running in your browser through ONNX Runtime Web. Each language is its own small VITS model of about 38 MB, so you download only the languages you use. The voice is plainer than Kokoro's, and it skips most numbers, so write them as words. Its licence doesn't allow commercial use.",
  },
};

const COMPARE_LINE = "The train to Edinburgh leaves from platform four at twenty past nine.";

/* Sound effects: its own tab, not a voice model, so it is kept out of MODELS. */
const SFX_MODEL = {
  id: "sfx",
  name: "Stable Audio 3 SFX",
  version: "Small · 4-bit",
  line: "Sound effects from a description · 44.1 kHz stereo",
  params: "0.6B",
  download: "≈ 490 MB",
  rate: "44.1 kHz stereo",
  license: "Stability AI Community License",
  voicesLabel: "No voices: describe any sound",
  about: "Stability AI's small sound-effects model, running in your browser through ONNX Runtime Web in a 4-bit build. Describe a sound and it makes up to 10 seconds of stereo audio. It is the largest download here, about 490 MB, and a short clip takes about 15 seconds through WebGPU on a laptop graphics chip, or under a minute on the CPU. Free for personal use and for businesses under US$1M a year; commercial use needs a free registration with Stability AI. Powered by Stability AI.",
};
const SFX_EXAMPLES = [
  ["Door", "A heavy wooden door slams shut in a stone hallway"],
  ["Rain", "Soft rain tapping on a window, steady and calm"],
  ["Footsteps", "Footsteps on wet gravel, slow walking pace"],
  ["Laser", "Futuristic laser blast, sharp energy pulse, arcade style"],
  ["Thunder", "A distant rumble of thunder rolling across hills"],
  ["Coin", "Bright 8-bit coin pickup sound, short and cheerful"],
];

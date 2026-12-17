/* A small BPE tokenizer for the T5Gemma tokenizer.json used by Stable Audio 3.
   It does what Hugging Face `tokenizers` does for this file: spaces become "▁", the whole
   prompt is one word, merges are applied by rank (lowest first, leftmost on ties), and a
   piece missing from the vocabulary falls back to its UTF-8 bytes (<0xNN>). No BOS/EOS
   is added, as the file's post-processor adds none. Checked against `tokenizers` 0.23. */
export class GemmaBPE {
  constructor(json) {
    const m = json.model;
    this.vocab = new Map(Object.entries(m.vocab));
    this.ranks = new Map();
    m.merges.forEach((p, i) => {
      const [a, b] = Array.isArray(p) ? p : p.split(" ");
      this.ranks.set(a + "\u0000" + b, i);
    });
    this.unk = this.vocab.get(m.unk_token);
  }

  encode(text) {
    let syms = Array.from(text.replaceAll(" ", "▁"));
    for (;;) {
      let best = -1, bestRank = Infinity;
      for (let i = 0; i < syms.length - 1; i++) {
        const r = this.ranks.get(syms[i] + "\u0000" + syms[i + 1]);
        if (r !== undefined && r < bestRank) { bestRank = r; best = i; }
      }
      if (best < 0) break;
      // merge every occurrence of this pair, left to right
      const a = syms[best], b = syms[best + 1], out = [];
      for (let i = 0; i < syms.length; i++) {
        if (i < syms.length - 1 && syms[i] === a && syms[i + 1] === b) { out.push(a + b); i++; }
        else out.push(syms[i]);
      }
      syms = out;
    }
    const ids = [];
    for (const s of syms) {
      const id = this.vocab.get(s);
      if (id !== undefined) { ids.push(id); continue; }
      for (const byte of new TextEncoder().encode(s)) {
        const hex = "<0x" + byte.toString(16).toUpperCase().padStart(2, "0") + ">";
        ids.push(this.vocab.get(hex) ?? this.unk);
      }
    }
    return ids;
  }

  /** ids and attention mask, truncated and padded to `length` with `padId`. */
  encodePadded(text, length, padId) {
    const ids = this.encode(text).slice(0, length);
    const mask = ids.map(() => 1);
    while (ids.length < length) { ids.push(padId); mask.push(0); }
    return { ids, mask };
  }
}

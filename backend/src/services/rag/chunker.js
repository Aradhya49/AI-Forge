/**
 * Splits cleaned text into overlapping chunks that respect paragraph and sentence boundaries.
 * Returns [{ index, text, charStart, charEnd }] where text === source.slice(charStart, charEnd).
 *
 *  1. The text is split into segments (paragraphs -> sentences -> words, only as far as needed to fit `size`).
 *  2. Segments are packed into chunks of at most `size` characters.
 *  3. The next chunk starts a few segments back so consecutive chunks share about `overlap` characters.
 */
function segment(text, size) {
  const segs = [];
  const push = (start, end) => {
    // trim whitespace but keep exact offsets
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end > start) segs.push({ start, end });
  };
  const splitLong = (start, end) => {
    if (end - start <= size) return push(start, end);
    const piece = text.slice(start, end);
    // sentence level
    const re = /[^.!?\n]+(?:[.!?]+(?=\s|$)|\n|$)/g;
    let m;
    let any = false;
    const sents = [];
    while ((m = re.exec(piece)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      sents.push({ s: start + m.index, e: start + m.index + m[0].length });
      any = true;
    }
    if (!any) sents.push({ s: start, e: end });
    for (const { s, e } of sents) {
      if (e - s <= size) push(s, e);
      else hardSplit(s, e);
    }
  };
  const hardSplit = (start, end) => {
    // word level; a single token longer than `size` is cut at `size`
    let s = start;
    while (s < end) {
      let e = Math.min(end, s + size);
      if (e < end) {
        const cut = text.lastIndexOf(" ", e);
        if (cut > s + size * 0.5) e = cut;
      }
      push(s, e);
      s = e;
    }
  };
  const paraRe = /\n\s*\n/g;
  let last = 0;
  let m;
  while ((m = paraRe.exec(text)) !== null) {
    splitLong(last, m.index);
    last = m.index + m[0].length;
  }
  splitLong(last, text.length);
  return segs;
}

function chunkText(text, { size = 900, overlap = 150, maxChunks = Infinity } = {}) {
  if (!text || !text.trim()) return [];
  const ov = Math.min(overlap, Math.floor(size / 2));
  const segs = segment(text, size);
  const chunks = [];
  let i = 0;
  while (i < segs.length) {
    let j = i;
    while (j + 1 < segs.length && segs[j + 1].end - segs[i].start <= size) j++;
    chunks.push({ index: chunks.length, text: text.slice(segs[i].start, segs[j].end), charStart: segs[i].start, charEnd: segs[j].end });
    if (chunks.length > maxChunks) return chunks; // caller treats > maxChunks as "too large"
    if (j + 1 >= segs.length) break;
    let k = j + 1;
    let acc = 0;
    while (k - 1 > i && acc + (segs[k - 1].end - segs[k - 1].start) <= ov) {
      k--;
      acc += segs[k].end - segs[k].start;
    }
    i = k;
  }
  return chunks;
}

module.exports = { chunkText };

function dot(a, b) {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}
const norm = (a) => Math.sqrt(dot(a, a));

/** Cosine similarity in [-1, 1]. Works for non-normalised vectors too. */
function cosine(a, b) {
  const d = norm(a) * norm(b);
  return d === 0 ? 0 : dot(a, b) / d;
}

/** Ranks `items` ({embedding}) against `query`; returns the top `k` as {item, score}, best first. */
function topK(query, items, k) {
  const qn = norm(query);
  const scored = [];
  for (const item of items) {
    const d = qn * norm(item.embedding);
    scored.push({ item, score: d === 0 ? 0 : dot(query, item.embedding) / d });
  }
  scored.sort((x, y) => y.score - x.score);
  return scored.slice(0, k);
}

module.exports = { cosine, topK, dot };

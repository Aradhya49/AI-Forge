#!/usr/bin/env node
/**
 * Batch RAG evaluation through the running API (uses real retrieval; real Groq only with --generate).
 *
 *   node scripts/rag-evaluate.js --token <JWT> --project <projectId> --cases cases.json [--api http://localhost:5000/api]
 *                                [--topK 5] [--generate] [--out results.json]
 *
 * cases.json:  [ { "query": "...", "expectedDocuments": ["<document id or exact title>", ...], "label": "optional" } ]
 *
 * Output: one record per case plus MEAN Precision@K / Recall@K over the cases that have labels. Nothing is estimated.
 * Get a token by logging in:  POST /api/auth/login  (the "token" field of the response).
 */
const fs = require("fs");

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith("--") ? [...acc, [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : true]] : acc), []));
const api = (args.api || "http://localhost:5000/api").replace(/\/+$/, "");
if (!args.token || !args.project || !args.cases) {
  console.error("Usage: node scripts/rag-evaluate.js --token <JWT> --project <id> --cases cases.json [--api URL] [--topK 5] [--generate] [--out results.json]");
  process.exit(1);
}

(async () => {
  const cases = JSON.parse(fs.readFileSync(args.cases, "utf8"));
  const records = [];
  for (const c of cases) {
    const res = await fetch(`${api}/projects/${args.project}/knowledge/evaluations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${args.token}` },
      body: JSON.stringify({ query: c.query, expectedDocuments: c.expectedDocuments, label: c.label, topK: args.topK ? Number(args.topK) : undefined, generate: Boolean(args.generate) }),
    });
    const json = await res.json();
    if (!json.success) {
      console.error(`FAILED "${c.query}": ${json.error?.message}`);
      records.push({ query: c.query, error: json.error });
      continue;
    }
    const e = json.data;
    records.push(e);
    const m = e.metrics;
    console.log(`${m ? `P@${m.k}=${m.precisionAtK} R@${m.k}=${m.recallAtK}` : "(no labels)"}  top=${e.retrieval.results[0]?.score ?? "-"}  ${e.retrieval.timings.embedMs + e.retrieval.timings.searchMs}ms  ${c.query.slice(0, 70)}`);
  }
  const labelled = records.filter((r) => r.metrics);
  const mean = (f) => (labelled.length ? Math.round((labelled.reduce((s, r) => s + f(r), 0) / labelled.length) * 10000) / 10000 : null);
  const summary = { cases: records.length, labelledCases: labelled.length, meanPrecisionAtK: mean((r) => r.metrics.precisionAtK), meanRecallAtK: mean((r) => r.metrics.recallAtK) };
  console.log("\nSummary:", summary);
  if (args.out) fs.writeFileSync(args.out, JSON.stringify({ summary, records }, null, 2));
})();

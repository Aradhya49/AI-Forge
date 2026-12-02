// One-time setup: downloads (first run) and loads the embedding model, then embeds a test sentence.
//   npm run rag:warmup
const embeddings = require("../src/services/rag/embedding.service");
const rag = require("../src/config/rag.config");

(async () => {
  console.log(`Loading embedding model "${rag.embeddingModel}" (${rag.embeddingDtype}); cache: ${rag.modelCacheDir}`);
  console.log("The first run downloads about 23 MB (quantised MiniLM) from huggingface.co. Later runs start offline.");
  try {
    const r = await embeddings.warmup();
    console.log(`OK: ${r.dimension}-dimensional embeddings, first call took ${r.ms} ms.`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
})();

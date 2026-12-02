// OPTIONAL: creates the MongoDB Atlas Vector Search index used when RAG_RETRIEVAL_MODE=atlas|auto.
//   npm run rag:atlas-index
// Requires an Atlas cluster (M0 free tier works) and MONGODB_URI in backend/.env. Index building takes ~1 minute;
// until it is "READY" in Atlas (Search & Vector Search tab) atlas mode fails and auto mode falls back to local cosine search.
// Equivalent JSON for the Atlas UI is in MERGE_INSTRUCTIONS_PHASE4.md.
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const rag = require("../src/config/rag.config");

(async () => {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is not set in backend/.env");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    const coll = mongoose.connection.collection("knowledgechunks");
    const existing = await coll.listSearchIndexes(rag.atlasIndexName).toArray().catch(() => []);
    if (existing.length) {
      console.log(`Index "${rag.atlasIndexName}" already exists (status: ${existing[0].status}).`);
    } else {
      await coll.createSearchIndex({
        name: rag.atlasIndexName,
        type: "vectorSearch",
        definition: {
          fields: [
            { type: "vector", path: "embedding", numDimensions: 384, similarity: "cosine" },
            { type: "filter", path: "projectId" },
          ],
        },
      });
      console.log(`Index "${rag.atlasIndexName}" requested. Wait until it shows READY in Atlas, then set RAG_RETRIEVAL_MODE=auto.`);
    }
  } catch (e) {
    console.error(`Could not create the index: ${e.message}\nCreate it manually in the Atlas UI (see MERGE_INSTRUCTIONS_PHASE4.md).`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();

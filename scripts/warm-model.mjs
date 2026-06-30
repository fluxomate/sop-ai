// One-time helper: download the local embedding model into ./.model-cache so
// the app can run fully offline afterwards. Run: node scripts/warm-model.mjs
import { pipeline, env } from "@xenova/transformers";
import path from "path";

env.cacheDir = path.join(process.cwd(), ".model-cache");
env.allowLocalModels = false;

console.log("Downloading Xenova/all-MiniLM-L6-v2 to", env.cacheDir, "…");
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
const out = await extractor(["warmup sentence"], { pooling: "mean", normalize: true });
console.log("OK — embedding dim:", out.tolist()[0].length);

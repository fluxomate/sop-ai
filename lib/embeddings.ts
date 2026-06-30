// Local, on-machine text embeddings via transformers.js. The model weights are
// downloaded once to .model-cache and then run fully offline. Only the final
// Q&A step talks to the Claude API — indexing and search never leave the box.

import { pipeline, env, type FeatureExtractionPipeline } from "@xenova/transformers";
import path from "path";
import { MODEL_CACHE_DIR } from "./paths";

// Small, fast, high-quality sentence-embedding model (384 dims).
export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";

env.cacheDir = MODEL_CACHE_DIR;
// Prefer model weights bundled under ./models if present (lets the app run
// fully offline); otherwise fall back to downloading from the hub on first use.
env.localModelPath = path.join(process.cwd(), "models");
env.allowLocalModels = true;
env.allowRemoteModels = true;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline("feature-extraction", EMBEDDING_MODEL);
  }
  return extractorPromise;
}

// Embed a batch of strings. Returns L2-normalized vectors so cosine similarity
// is just a dot product.
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: "mean", normalize: true });
  return output.tolist() as number[][];
}

// Convenience for a single string.
export async function embedOne(text: string): Promise<number[]> {
  const [vec] = await embed([text]);
  return vec;
}

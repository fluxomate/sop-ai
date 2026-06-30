// Persistence + similarity search for the SOP index. At ~30 short docs the whole
// index fits comfortably in memory, so we store it as one JSON file and do an
// exact cosine scan — no vector database needed.

import fs from "fs/promises";
import path from "path";
import { INDEX_PATH } from "./paths";
import type { SopIndex, IndexedSection, SearchHit } from "./types";

export async function loadIndex(): Promise<SopIndex | null> {
  try {
    const raw = await fs.readFile(INDEX_PATH, "utf8");
    return JSON.parse(raw) as SopIndex;
  } catch {
    return null;
  }
}

export async function saveIndex(index: SopIndex): Promise<void> {
  await fs.mkdir(path.dirname(INDEX_PATH), { recursive: true });
  await fs.writeFile(INDEX_PATH, JSON.stringify(index), "utf8");
}

// Vectors are L2-normalized at embed time, so cosine similarity == dot product.
function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

export function searchSections(
  sections: IndexedSection[],
  queryVec: number[],
  k = 8
): SearchHit[] {
  const scored = sections.map((s) => {
    // Strip the embedding from the returned hit to keep payloads small.
    const { embedding, ...rest } = s;
    void embedding;
    return { ...rest, score: dot(queryVec, s.embedding) } as SearchHit;
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}

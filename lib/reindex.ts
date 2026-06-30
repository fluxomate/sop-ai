// Rebuilds the whole semantic index from the SOPs folder. At ~40 short docs a
// full re-embed takes a few seconds, so authoring actions (create/edit/delete)
// just call this after writing a file rather than maintaining the index
// incrementally. Shared by /api/index and /api/sop.

import { ingestAll } from "./ingest";
import { embed, EMBEDDING_MODEL } from "./embeddings";
import { saveIndex } from "./store";
import type { IndexedSection, SopIndex, SkippedFile } from "./types";

export interface RebuildResult {
  docCount: number;
  sectionCount: number;
  skipped: SkippedFile[];
}

export async function rebuildIndex(): Promise<RebuildResult> {
  const { sections, docs, skipped } = await ingestAll();

  const indexed: IndexedSection[] = [];
  const BATCH = 32;
  for (let i = 0; i < sections.length; i += BATCH) {
    const batch = sections.slice(i, i + BATCH);
    // Embed code + title + body together so the heading and SOP code inform the
    // vector (lets users search by "SOP-ADS-002" too).
    const vectors = await embed(
      batch.map(
        (s) =>
          `${s.code ? s.code + " " : ""}${s.docTitle} — ${s.sectionTitle}\n${s.text}`
      )
    );
    batch.forEach((s, j) => indexed.push({ ...s, embedding: vectors[j] }));
  }

  const index: SopIndex = {
    builtAt: new Date().toISOString(),
    model: EMBEDDING_MODEL,
    docs,
    sections: indexed,
    skipped,
  };
  await saveIndex(index);

  return { docCount: docs.length, sectionCount: indexed.length, skipped };
}

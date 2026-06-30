import { NextResponse } from "next/server";
import { embed } from "@/lib/embeddings";
import { loadIndex, searchSections } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Local semantic search over the index. Returns the top matching sections
// (with full text, so the UI can preview and the answer can ground on them).
export async function POST(req: Request) {
  const { query, k = 8 } = await req.json();
  if (!query || typeof query !== "string") {
    return NextResponse.json({ error: "Missing query" }, { status: 400 });
  }

  const index = await loadIndex();
  if (!index) {
    return NextResponse.json({ hits: [], needsIndex: true });
  }

  const [queryVec] = await embed([query]);
  const hits = searchSections(index.sections, queryVec, k);

  return NextResponse.json({ hits, builtAt: index.builtAt });
}

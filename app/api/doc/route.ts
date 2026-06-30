import { NextResponse } from "next/server";
import { loadIndex } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Returns one document's sections in reading order (embeddings stripped), so the
// UI can "open the book" and page through it without running a search.
export async function GET(req: Request) {
  const docId = new URL(req.url).searchParams.get("docId");
  if (!docId) {
    return NextResponse.json({ error: "Missing docId" }, { status: 400 });
  }

  const index = await loadIndex();
  if (!index) {
    return NextResponse.json({ found: false, needsIndex: true });
  }

  const doc = index.docs.find((d) => d.docId === docId);
  const sections = index.sections
    .filter((s) => s.docId === docId)
    .sort((a, b) => a.index - b.index)
    .map(({ embedding, ...rest }) => {
      void embedding;
      return rest;
    });

  if (!doc || sections.length === 0) {
    return NextResponse.json({ found: false });
  }

  return NextResponse.json({ found: true, doc, sections });
}

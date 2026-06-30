import { NextResponse } from "next/server";
import { loadIndex } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Index status + document list for the Library view. Strips section vectors to
// keep the payload small.
export async function GET() {
  const index = await loadIndex();
  if (!index) {
    return NextResponse.json({ indexed: false });
  }
  return NextResponse.json({
    indexed: true,
    builtAt: index.builtAt,
    model: index.model,
    docs: index.docs,
    skipped: index.skipped,
    sectionCount: index.sections.length,
  });
}

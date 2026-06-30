import { NextResponse } from "next/server";
import { rebuildIndex } from "@/lib/reindex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// (Re)build the semantic index from the watched SOPs folder.
export async function POST() {
  const { docCount, sectionCount, skipped } = await rebuildIndex();
  return NextResponse.json({ ok: true, docCount, sectionCount, skipped });
}

import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { SOPS_DIR } from "@/lib/paths";
import { loadIndex } from "@/lib/store";
import { slugify } from "@/lib/ingest";
import { resolveTarget, writeSop, removeSop } from "@/lib/authoring";
import { rebuildIndex } from "@/lib/reindex";
import { GENERAL_CAT } from "@/lib/categories";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Derive the 3-letter category code from a doc's SOP code (e.g. "SOP-ADS-002"
// -> "ADS"), falling back to the General shelf.
function catOf(code?: string): string {
  const m = code?.match(/SOP[-_ ]?([A-Za-z]{3})/i);
  return m ? m[1].toUpperCase() : GENERAL_CAT;
}

const TEXTUAL = new Set(["md", "txt"]);

// GET ?docId= — return a doc's editable content (raw file for Markdown/text,
// reconstructed from sections for Word/PDF) plus its title/category/code.
export async function GET(req: Request) {
  const docId = new URL(req.url).searchParams.get("docId");
  if (!docId) return NextResponse.json({ error: "Missing docId" }, { status: 400 });

  const index = await loadIndex();
  if (!index) return NextResponse.json({ found: false });

  const doc = index.docs.find((d) => d.docId === docId);
  if (!doc) return NextResponse.json({ found: false });

  let content = "";
  if (TEXTUAL.has(doc.fileType)) {
    try {
      content = await fs.readFile(path.join(SOPS_DIR, doc.sourcePath), "utf8");
    } catch {
      content = "";
    }
  }
  // Word/PDF (or an unreadable file): rebuild editable Markdown from the indexed
  // sections so the original can be converted to an editable copy on save.
  if (!content.trim()) {
    content = index.sections
      .filter((s) => s.docId === docId)
      .sort((a, b) => a.index - b.index)
      .map((s) => `## ${s.sectionTitle}\n\n${s.text}`)
      .join("\n\n");
  }

  return NextResponse.json({
    found: true,
    docId,
    title: doc.docTitle.replace(/\s*SOP$/i, ""),
    category: catOf(doc.code),
    code: doc.code ?? null,
    sourcePath: doc.sourcePath,
    fileType: doc.fileType,
    convertsToMarkdown: !TEXTUAL.has(doc.fileType),
    content,
  });
}

// POST — create or update an SOP, then rebuild the index. Body:
// { docId?, category, title, content }. With docId it edits in place (renaming /
// converting the file as needed); without, it creates a new SOP.
export async function POST(req: Request) {
  const { docId, category, title, content } = (await req.json()) as {
    docId?: string;
    category?: string;
    title?: string;
    content?: string;
  };

  if (!title?.trim()) {
    return NextResponse.json({ error: "A title is required." }, { status: 400 });
  }
  if (!content?.trim()) {
    return NextResponse.json({ error: "The document is empty." }, { status: 400 });
  }

  let existingCode: string | undefined;
  let replacePath: string | undefined;
  if (docId) {
    const index = await loadIndex();
    const prev = index?.docs.find((d) => d.docId === docId);
    if (prev) {
      existingCode = prev.code;
      replacePath = prev.sourcePath;
    }
  }

  const { filename } = await resolveTarget({
    category: category || GENERAL_CAT,
    title,
    existingCode,
  });

  await writeSop({ filename, content, replacePath });
  await rebuildIndex();

  return NextResponse.json({ ok: true, docId: slugify(filename) });
}

// DELETE ?docId= — remove an SOP from the library and rebuild the index.
export async function DELETE(req: Request) {
  const docId = new URL(req.url).searchParams.get("docId");
  if (!docId) return NextResponse.json({ error: "Missing docId" }, { status: 400 });

  const index = await loadIndex();
  const doc = index?.docs.find((d) => d.docId === docId);
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await removeSop(doc.sourcePath);
  await rebuildIndex();
  return NextResponse.json({ ok: true });
}

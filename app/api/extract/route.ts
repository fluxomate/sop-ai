import { NextResponse } from "next/server";
import path from "path";
import { extractBuffer } from "@/lib/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SUPPORTED = new Set([".pdf", ".docx", ".txt", ".md"]);

// Pulls plain text out of an uploaded file so the import flow can hand it to the
// formatter. Mirrors the indexer's extraction, including stripping the templated
// front matter from Word docs.
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }

  const ext = path.extname(file.name).toLowerCase();
  if (ext === ".gdoc") {
    return NextResponse.json(
      { error: "That's a Google Doc pointer. Export it to PDF or Word first, then import." },
      { status: 415 }
    );
  }
  if (!SUPPORTED.has(ext)) {
    return NextResponse.json(
      { error: `Unsupported file type (${ext || "unknown"}). Use PDF, Word, text, or Markdown.` },
      { status: 415 }
    );
  }

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const text = await extractBuffer(buf, ext, /* cleanDocx */ true);
    if (!text.trim()) {
      return NextResponse.json(
        { error: "No readable text found (the file may be empty or image-only)." },
        { status: 422 }
      );
    }
    return NextResponse.json({ text, name: file.name });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not read that file: ${(err as Error).message}` },
      { status: 500 }
    );
  }
}

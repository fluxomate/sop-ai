// Reads every supported file in the SOPs folder, extracts clean text, and
// splits it into titled sections. PDFs, Word docs, and plain text/markdown are
// supported. Native Google Docs synced by Drive for Desktop arrive as tiny
// ".gdoc" pointer files (just a link, no content) — those are skipped with a
// clear reason so the user knows to export them.

import fs from "fs/promises";
import path from "path";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { SOPS_DIR } from "./paths";
import { chunkText } from "./chunk";
import type { Section, DocSummary, SkippedFile } from "./types";

const SUPPORTED = new Set([".pdf", ".docx", ".txt", ".md"]);

export interface IngestResult {
  sections: Section[];
  docs: DocSummary[];
  skipped: SkippedFile[];
}

async function walk(dir: string): Promise<string[]> {
  let entries: import("fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile() && !entry.name.startsWith(".")) {
      files.push(full);
    }
  }
  return files;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// Pull a clean title and (optional) SOP code out of the filename, e.g.
// "SOP-ADS-002_Meta_Compliance_for_Med_Spa_Advertising" →
//   { code: "SOP-ADS-002", title: "Meta Compliance for Med Spa Advertising" }
export function parseFilename(base: string): { code?: string; title: string } {
  const m = base.match(/^(SOP-[A-Za-z]+-\d+)[ _-]+(.+)$/i);
  const clean = (s: string) => s.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (m) return { code: m[1].toUpperCase(), title: clean(m[2]) };
  return { title: clean(base) };
}

// Strip the templated SOP front matter (letterhead, "Standard Operating
// Procedure", and the document-metadata table) so the first real section is
// content like "Purpose". Conservative: if no content marker is found, only
// the stray letterhead/code lines are removed.
function cleanDocxText(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const firstNonEmpty = lines.find((l) => l.trim())?.trim();
  const letterhead =
    firstNonEmpty &&
    firstNonEmpty.length <= 40 &&
    firstNonEmpty === firstNonEmpty.toUpperCase() &&
    /[A-Z]/.test(firstNonEmpty)
      ? firstNonEmpty
      : null;

  const contentRe =
    /^\s*(purpose|scope|overview|objective|summary|background|policy|procedure|why this exists|when to use|goal|process|steps?)\b/i;
  let startIdx = lines.findIndex((l) => contentRe.test(l));
  if (startIdx < 0 || startIdx > 70) startIdx = 0; // safe fallback: don't cut

  return lines
    .slice(startIdx)
    .filter((l) => {
      const t = l.trim();
      if (letterhead && t === letterhead) return false;
      if (/^SOP-[A-Za-z]{2,}-\d+$/.test(t)) return false;
      if (/^standard operating procedure$/i.test(t)) return false;
      return true;
    })
    .join("\n");
}

// Extract clean text from an in-memory file buffer. Shared by the indexer and
// the import flow (which receives uploads, not paths). `cleanDocx` strips the
// templated SOP front matter the same way ingestion does.
export async function extractBuffer(
  buf: Buffer,
  ext: string,
  cleanDocx = false
): Promise<string> {
  if (ext === ".pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n\n") : text;
  }
  if (ext === ".docx") {
    const { value } = await mammoth.extractRawText({ buffer: buf });
    return cleanDocx ? cleanDocxText(value) : value;
  }
  // .txt / .md
  return buf.toString("utf8");
}

async function extractFileText(file: string, ext: string): Promise<string> {
  const buf = await fs.readFile(file);
  return extractBuffer(buf, ext);
}

export async function ingestAll(): Promise<IngestResult> {
  await fs.mkdir(SOPS_DIR, { recursive: true });
  const files = await walk(SOPS_DIR);

  const sections: Section[] = [];
  const docs: DocSummary[] = [];
  const skipped: SkippedFile[] = [];

  for (const file of files) {
    const rel = path.relative(SOPS_DIR, file).split(path.sep).join("/");
    const ext = path.extname(file).toLowerCase();

    if (ext === ".gdoc") {
      skipped.push({
        path: rel,
        reason: "Google Doc pointer — export it to PDF or Word into this folder.",
      });
      continue;
    }
    if (!SUPPORTED.has(ext)) {
      skipped.push({ path: rel, reason: `Unsupported file type (${ext || "none"}).` });
      continue;
    }

    let text = "";
    try {
      text = await extractFileText(file, ext);
    } catch (err) {
      skipped.push({
        path: rel,
        reason: `Could not read file: ${(err as Error).message}`,
      });
      continue;
    }

    if (ext === ".docx") text = cleanDocxText(text);

    const { code, title: docTitle } = parseFilename(path.basename(file, ext));
    const docId = slugify(rel) || slugify(docTitle);
    const chunks = chunkText(text, docTitle);

    if (chunks.length === 0) {
      skipped.push({ path: rel, reason: "No extractable text (empty or image-only)." });
      continue;
    }

    chunks.forEach((chunk, i) => {
      sections.push({
        id: `${docId}#${i}`,
        docId,
        docTitle,
        code,
        sectionTitle: chunk.sectionTitle,
        text: chunk.text,
        sourcePath: rel,
        fileType: ext.replace(".", ""),
        index: i,
      });
    });

    docs.push({
      docId,
      docTitle,
      code,
      sourcePath: rel,
      fileType: ext.replace(".", ""),
      sectionCount: chunks.length,
      chars: text.length,
    });
  }

  return { sections, docs, skipped };
}

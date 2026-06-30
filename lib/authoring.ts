// File-level operations for authoring SOPs: turning a (category, title) into a
// safe filename + auto-allocated call number, and writing/removing the Markdown
// file in the SOPs folder. Authored SOPs are always saved as Markdown so the
// heading-aware chunker picks up their structure, and so they round-trip
// cleanly when edited later.

import fs from "fs/promises";
import path from "path";
import { SOPS_DIR } from "./paths";
import { CODED_CATS } from "./categories";

// Turn a human title into a filename stem matching the agency's underscore
// style ("Campaign Launch Checklist" -> "Campaign_Launch_Checklist").
function stem(title: string): string {
  return (
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "") // strip filesystem-unsafe chars
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "Untitled_SOP"
  );
}

async function listFiles(): Promise<string[]> {
  try {
    return await fs.readdir(SOPS_DIR);
  } catch {
    return [];
  }
}

// Next free call number for a category, e.g. "SOP-ADS-006".
export async function nextCode(cat: string): Promise<string> {
  const files = await listFiles();
  const re = new RegExp(`^SOP[-_ ]?${cat}[-_ ]?(\\d+)`, "i");
  let max = 0;
  for (const f of files) {
    const m = f.match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `SOP-${cat}-${String(max + 1).padStart(3, "0")}`;
}

export interface ResolvedTarget {
  filename: string; // relative to SOPS_DIR
  code?: string;
}

// Decide where a saved SOP should live. Reuses an existing code when editing
// within the same category; otherwise allocates the next number. General-shelf
// SOPs are saved without a code.
export async function resolveTarget(opts: {
  category: string;
  title: string;
  existingCode?: string;
}): Promise<ResolvedTarget> {
  const cat = (opts.category || "").toUpperCase();
  const s = stem(opts.title);

  if (!CODED_CATS.has(cat)) {
    return { filename: `${s}.md` };
  }

  // Keep the existing code if it already belongs to this category.
  let code =
    opts.existingCode && opts.existingCode.toUpperCase().includes(`-${cat}-`)
      ? opts.existingCode.toUpperCase()
      : undefined;
  if (!code) code = await nextCode(cat);

  return { filename: `${code}_${s}.md`, code };
}

// Write a Markdown SOP, replacing the previous file when its path changed
// (a rename, or a Word/PDF original being converted to editable Markdown).
export async function writeSop(opts: {
  filename: string;
  content: string;
  replacePath?: string; // prior sourcePath (relative to SOPS_DIR) to remove
}): Promise<void> {
  await fs.mkdir(SOPS_DIR, { recursive: true });
  const dest = path.join(SOPS_DIR, opts.filename);
  await fs.writeFile(dest, opts.content.replace(/\r\n/g, "\n").trim() + "\n", "utf8");

  if (opts.replacePath && opts.replacePath !== opts.filename) {
    await fs.rm(path.join(SOPS_DIR, opts.replacePath), { force: true });
  }
}

export async function removeSop(relPath: string): Promise<void> {
  // Guard against path traversal — only remove inside the SOPs folder.
  const full = path.join(SOPS_DIR, relPath);
  const rel = path.relative(SOPS_DIR, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return;
  await fs.rm(full, { force: true });
}

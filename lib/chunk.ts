// Splits raw document text into titled sections suitable for retrieval.
//
// Strategy: detect headings (markdown #, numbered "1.2", or short ALL-CAPS /
// Title-Case lines) and start a new section at each. Sections larger than MAX
// are split on paragraph boundaries so no single chunk is too big to embed or
// cite cleanly. This is deliberately heuristic — good enough for the variety of
// SOP formatting we see, without a heavy document-parsing dependency.

export interface Chunk {
  sectionTitle: string;
  text: string;
}

const MAX = 1600; // target max chars per chunk
const MIN_MERGE = 120; // chunks smaller than this get merged forward

function isHeading(line: string, nextLine?: string): string | null {
  const t = line.trim();
  if (!t) return null;

  // Markdown heading: "## Onboarding"
  const md = t.match(/^#{1,6}\s+(.+?)\s*$/);
  if (md) return md[1].trim();

  // Numbered heading: "1. Intake" / "2.3) Follow-up call"
  const num = t.match(/^(\d+(?:\.\d+)*)[.)]\s+(.{2,80})$/);
  if (num && t.length < 90) return t.replace(/\s+/g, " ").trim();

  // Short ALL-CAPS line: "CLIENT ONBOARDING"
  if (
    t.length >= 3 &&
    t.length <= 70 &&
    /^[A-Z0-9][A-Z0-9 &/\-():,'"]+$/.test(t) &&
    /[A-Z]/.test(t) &&
    !/[.]$/.test(t)
  ) {
    return t;
  }

  // Short Title-Case line ending in a colon: "Step 1: Kickoff"
  if (/^[A-Z][A-Za-z0-9 ,'&/()\-]{2,55}:$/.test(t) && t.split(/\s+/).length <= 9) {
    return t.replace(/:$/, "").trim();
  }

  // A short title-style line immediately followed by a longer paragraph —
  // e.g. "Purpose" / "Scope" / "The Five Policy Areas That Bite Us". This is
  // how the agency's templated SOPs label their sections (no markup).
  const next = nextLine?.trim() ?? "";
  if (
    t.length >= 3 &&
    t.length <= 64 &&
    /^[A-Z]/.test(t) &&
    !/[.!?,;:]$/.test(t) &&
    t.split(/\s+/).length <= 9 &&
    next.length >= 60
  ) {
    return t;
  }

  return null;
}

export function chunkText(raw: string, fallbackTitle: string): Chunk[] {
  const text = raw
    .replace(/\r\n/g, "\n")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!text) return [];

  const lines = text.split("\n");
  const sections: { title: string; body: string[] }[] = [];
  let current = { title: fallbackTitle, body: [] as string[] };

  const nextNonEmpty = (from: number): string | undefined => {
    for (let j = from; j < lines.length; j++) {
      if (lines[j].trim()) return lines[j];
    }
    return undefined;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = isHeading(line, nextNonEmpty(i + 1));
    if (heading) {
      if (current.body.join("").trim()) sections.push(current);
      current = { title: heading, body: [] };
    } else {
      current.body.push(line);
    }
  }
  if (current.body.join("").trim() || sections.length === 0) sections.push(current);

  const chunks: Chunk[] = [];
  for (const section of sections) {
    const body = section.body.join("\n").trim();
    if (!body) continue;

    if (body.length <= MAX) {
      chunks.push({ sectionTitle: section.title, text: body });
      continue;
    }

    // Split oversized sections on paragraph boundaries.
    const paras = body.split(/\n\n+/);
    let buf = "";
    let part = 1;
    for (const p of paras) {
      if (buf && (buf + "\n\n" + p).length > MAX) {
        chunks.push({
          sectionTitle: part > 1 ? `${section.title} (cont. ${part})` : section.title,
          text: buf.trim(),
        });
        part++;
        buf = p;
      } else {
        buf = buf ? buf + "\n\n" + p : p;
      }
    }
    if (buf.trim()) {
      chunks.push({
        sectionTitle: part > 1 ? `${section.title} (cont. ${part})` : section.title,
        text: buf.trim(),
      });
    }
  }

  // Merge tiny trailing fragments into the previous chunk to avoid noise.
  const merged: Chunk[] = [];
  for (const c of chunks) {
    if (c.text.length < MIN_MERGE && merged.length > 0) {
      merged[merged.length - 1].text += "\n\n" + c.text;
    } else {
      merged.push(c);
    }
  }

  return merged;
}

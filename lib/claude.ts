// Grounded Q&A over retrieved SOP sections. The model answers ONLY from the
// excerpts we pass in and cites each claim with a bracketed number that maps to
// the source cards shown in the UI. Responses stream token-by-token.

import Anthropic from "@anthropic-ai/sdk";

// Latest, most capable model. Override with CLAUDE_MODEL=claude-sonnet-4-6 for
// faster/cheaper streaming if desired.
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-opus-4-8";

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // Reads ANTHROPIC_API_KEY from the environment.
  if (!client) client = new Anthropic();
  return client;
}

const SYSTEM_PROMPT = `You are SOP Assistant, the in-house operations expert for a marketing agency that serves med spa clients. Team members rely on you to find and apply the agency's Standard Operating Procedures (SOPs) quickly.

You will be given a set of numbered SOP excerpts and a question. Follow these rules without exception:

1. GROUNDING — Answer using ONLY the information in the provided excerpts. Never invent steps, tool names, people, timeframes, or numbers that are not present. If the excerpts do not contain the answer, say so plainly in one sentence and suggest what the user might search for instead. Do not pad a missing answer with generic advice.

2. CITATIONS — After each claim or step, cite the excerpt(s) it came from using bracketed numbers that match the excerpt labels, e.g. [1] or [2][3]. Every substantive statement must carry a citation.

3. FORMAT — Be concise and skimmable. Use short paragraphs. For a process, use numbered steps. For call prep, use a grouped checklist. Lead with the answer; do not restate the question.

4. OUTPUT — Respond only with the final answer for the user. Do not include exploratory reasoning, intermediate drafts, or meta-commentary about your process.`;

// Optional intent hints. The UI may pass a mode; otherwise the model infers.
const MODE_HINTS: Record<string, string> = {
  find_doc:
    "The user is trying to find the right SOP. Identify which document(s) best fit, and in one line each say what they cover and why they match.",
  answer: "Answer the specific question directly and precisely.",
  process:
    "Lay this out as clear, numbered steps the user can follow in order.",
  prep_call:
    "Produce a focused preparation checklist for the upcoming call — group related items, and cover what to review, bring, and do beforehand.",
};

export interface AskSection {
  docTitle: string;
  sectionTitle: string;
  text: string;
}

// A prior conversation turn, so follow-up questions keep context.
export interface PriorTurn {
  question: string;
  answer: string;
  sections: AskSection[];
}

export interface AskParams {
  query: string;
  sections: AskSection[];
  mode?: string;
  history?: PriorTurn[];
}

function buildContext(sections: AskSection[]): string {
  return sections
    .map((s, i) => `[${i + 1}] ${s.docTitle} — ${s.sectionTitle}\n${s.text}`)
    .join("\n\n---\n\n");
}

type Msg = Anthropic.MessageParam;

// Returns the SDK message stream. The caller adapts it to an HTTP stream.
export function streamAnswer({ query, sections, mode, history }: AskParams) {
  const hint = mode && MODE_HINTS[mode] ? `Guidance: ${MODE_HINTS[mode]}\n\n` : "";

  const messages: Msg[] = [];
  // Replay prior turns so the model has conversation context. Each user turn
  // carries its own excerpts so citations always map to what was shown.
  for (const t of history ?? []) {
    messages.push({
      role: "user",
      content: [
        { type: "text", text: `SOP excerpts:\n\n${buildContext(t.sections)}` },
        { type: "text", text: `Question: ${t.question}` },
      ],
    });
    messages.push({ role: "assistant", content: t.answer });
  }
  messages.push({
    role: "user",
    content: [
      { type: "text", text: `SOP excerpts:\n\n${buildContext(sections)}` },
      { type: "text", text: `${hint}Question: ${query}` },
    ],
  });

  return getClient().messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 1500,
    // Thinking off for immediate token streaming; rule 4 keeps the visible
    // output to the final answer only.
    thinking: { type: "disabled" },
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        // Stable prefix — cached when it meets the model's minimum prefix size.
        cache_control: { type: "ephemeral" },
      },
    ],
    messages,
  });
}

/* ============================ SOP formatter ============================ */
// Turns messy source material (pasted notes, an exported doc, a transcript)
// into a clean, structured SOP in Markdown — the "import & auto-format" flow.

const FORMAT_SYSTEM = `You are an expert operations writer for a marketing agency that serves med spa clients. You convert raw source material — pasted notes, an exported document, a meeting transcript, a loose checklist — into a single, polished Standard Operating Procedure written in GitHub-flavored Markdown.

Rules, without exception:

1. FIDELITY — Preserve every concrete instruction, tool name, role, threshold, and number from the source. Reorganize and tighten the wording, but never invent steps, owners, timeframes, or specifics that are not present. If the source is thin, keep the SOP short rather than padding it with generic filler.

2. STRUCTURE — Use "##" Markdown headings for sections. Choose only the sections that genuinely apply, drawn from: Purpose, Scope, When to Use, Prerequisites, Procedure, Roles & Responsibilities, Tools & Templates, Quality Checks, Common Pitfalls, Related SOPs. "Procedure" is almost always present.

3. STEPS — Use numbered lists for anything sequential and bullet lists for non-sequential items. Keep steps imperative and concrete ("Confirm the pixel fires on the thank-you page"), one action per line.

4. STYLE — Concise and skimmable. Short sentences. Bold key terms with **double asterisks** where it aids scanning.

5. OUTPUT — Output ONLY the SOP body in Markdown. Start directly with the first "##" heading. Do NOT include the document title as a top-level heading, do NOT wrap the output in code fences, and do NOT add any preamble, sign-off, or commentary about what you did.`;

export interface FormatParams {
  raw: string;
  title?: string;
  category?: string;
}

export function streamFormat({ raw, title, category }: FormatParams) {
  const ctx = [
    title ? `Intended title: ${title}` : "",
    category ? `Category: ${category}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return getClient().messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 2000,
    thinking: { type: "disabled" },
    system: [
      { type: "text", text: FORMAT_SYSTEM, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      {
        role: "user",
        content: `${ctx ? ctx + "\n\n" : ""}Raw source material to convert into a clean SOP:\n\n${raw}`,
      },
    ],
  });
}

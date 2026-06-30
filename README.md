# SOP AI

A local-first knowledge tool for your agency's SOPs. Search, ask questions, and get the **exact cited section** — not a 40-page document. Indexing and search run fully on-machine; only the final answer calls the Claude API.

## What it does

- **Semantic search** over your SOPs (finds the right section even with different wording).
- **Grounded Q&A** — Claude answers using *only* your SOPs and cites every claim `[1] [2]` back to the source section shown beside the answer.
- **Four query modes** — find a doc, get a specific answer, walk me through a process, prep for a call.
- **Library view** — see indexed docs, section counts, and any files that were skipped.

## Quick start

1. **Add your SOPs.** Drop PDF / Word / text / markdown files into `data/sops/`.
   Point **Google Drive for Desktop** at this folder to keep them in sync.
   > ⚠️ Native Google Docs sync as tiny `.gdoc` pointer files (just a link, no content). Export them to **PDF or Word** (File → Download) into this folder. The app skips `.gdoc` files and tells you in the Library view.

2. **Add your Claude API key.** Copy `.env.local.example` to `.env.local` and set:
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```
   (Get one at https://console.anthropic.com.) Search works without it; *answers* need it.

3. **Run it.**
   ```
   npm install
   npm run dev
   ```
   Open http://localhost:3000.

4. **Build the index.** First run shows a "Build your SOP library" button — click it. Re-index any time from the header after editing SOPs.

## How it works

| Layer | Tech |
|---|---|
| App | Next.js (App Router) + TypeScript + Tailwind + Framer Motion |
| Parsing | `unpdf` (PDF), `mammoth` (DOCX), native (txt/md) → titled sections |
| Embeddings | `@xenova/transformers` (all-MiniLM-L6-v2) — **runs locally** |
| Index | single JSON file (`data/index.json`), in-memory cosine search |
| Q&A | Claude (`claude-opus-4-8` by default) — grounded + streamed + cited |

Set `CLAUDE_MODEL=claude-sonnet-4-6` in `.env.local` for faster/cheaper answers.

## Offline model note

The local embedding model lives in `models/Xenova/all-MiniLM-L6-v2/`. If that folder is missing, the app downloads it from Hugging Face on first index (~30 MB) and caches it. To pre-download manually: `node scripts/warm-model.mjs`.

## Notes

- Everything is local: your SOP text and the search index never leave the machine. Only the question + retrieved excerpts are sent to the Claude API to generate an answer.
- Access control is not implemented yet (single-user). The ingestion/index layer is structured so per-team or per-category access can be added later.

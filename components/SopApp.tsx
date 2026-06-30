"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search,
  Sparkles,
  FileSearch,
  ListChecks,
  PhoneCall,
  RefreshCw,
  Loader2,
  X,
  Zap,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  CornerDownLeft,
  Send,
  ExternalLink,
  Plus,
  PenLine,
  Upload,
  Wand2,
  Pencil,
  Trash2,
  Eye,
  Check,
} from "lucide-react";
import {
  CAT_NAMES,
  CAT_ORDER,
  CATEGORY_OPTIONS,
  GENERAL_CAT,
} from "@/lib/categories";

/* ============================ types ============================ */
interface Hit {
  id: string;
  docId: string;
  docTitle: string;
  sectionTitle: string;
  text: string;
  sourcePath: string;
  fileType: string;
  index: number;
  score: number;
}
interface LibraryDoc {
  docId: string;
  docTitle: string;
  sourcePath: string;
  fileType: string;
  sectionCount: number;
  chars: number;
}
interface SkippedFile {
  path: string;
  reason: string;
}
interface LibraryData {
  indexed: boolean;
  builtAt?: string;
  model?: string;
  docs?: LibraryDoc[];
  skipped?: SkippedFile[];
  sectionCount?: number;
}
interface DocSection {
  id: string;
  docId: string;
  docTitle: string;
  sectionTitle: string;
  text: string;
  index: number;
}

// One question→answer exchange in the in-book chat.
interface Turn {
  id: string;
  question: string;
  sources: Hit[];
  answer: string;
  answering: boolean;
  streamStarted: boolean;
}

/* ============================ constants ============================ */
const MODES = [
  { id: "find_doc", label: "Find a doc", icon: FileSearch },
  { id: "answer", label: "Get an answer", icon: Sparkles },
  { id: "process", label: "Walk me through", icon: ListChecks },
  { id: "prep_call", label: "Prep for a call", icon: PhoneCall },
] as const;

const SUGGESTIONS = [
  "How do we onboard a new med spa client?",
  "What's our monthly reporting process?",
  "Prep me for a client kickoff call",
  "Ad campaign QA before launch",
];

const MAX_SOURCES = 6;

// Jewel-tone spines so a small shelf still reads as a real, curated library.
const SPINES: { spine: string; foil: string }[] = [
  { spine: "linear-gradient(165deg,#4a3c86 0%,#2c2356 100%)", foil: "#ecdcae" },
  { spine: "linear-gradient(165deg,#1d4f47 0%,#0f2e29 100%)", foil: "#e7dcb8" },
  { spine: "linear-gradient(165deg,#6e2230 0%,#431520 100%)", foil: "#eccfa0" },
  { spine: "linear-gradient(165deg,#234a2c 0%,#13301c 100%)", foil: "#e5d7a6" },
  { spine: "linear-gradient(165deg,#7a531a 0%,#4a3110 100%)", foil: "#f3e6c0" },
  { spine: "linear-gradient(165deg,#2c405e 0%,#192639 100%)", foil: "#e3dcc4" },
  { spine: "linear-gradient(165deg,#4f2654 0%,#311536 100%)", foil: "#edd6c0" },
] as const;

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
// Deterministic per-doc visual identity (color, height, thickness).
function bookStyle(doc: LibraryDoc, i: number) {
  const h = hashStr(doc.docId || doc.docTitle);
  const pal = SPINES[(h + i) % SPINES.length];
  const height = 196 + ((h >> 3) % 5) * 13; // 196–248
  const width = Math.round(
    Math.max(46, Math.min(74, 44 + (doc.chars || 1200) / 80))
  );
  return { ...pal, height, width };
}

// SOPs are coded like "SOP ADS 001 …" — group each category onto its own shelf.
// The taxonomy (CAT_NAMES / CAT_ORDER) is shared with the server via
// lib/categories so authored SOPs land on the right shelf.

function parseDoc(doc: LibraryDoc) {
  // The category + call-number live in the filename / id (e.g. "SOP-ADS-001_…");
  // the docTitle itself is already the clean human name.
  const src = `${doc.sourcePath} ${doc.docId}`;
  const m = src.match(/SOP[-_ ]?([A-Za-z]{3})[-_ ]?(\d+)/i);
  if (m) {
    return {
      cat: m[1].toUpperCase(),
      callNo: `${m[1].toUpperCase()}·${m[2]}`,
      display: doc.docTitle.replace(/\s*SOP$/i, ""),
    };
  }
  return {
    cat: GENERAL_CAT,
    callNo: doc.fileType.toUpperCase(),
    display: doc.docTitle.replace(/\s*SOP$/i, ""),
  };
}

/* ============================ authoring types ============================ */
// What the composer is editing. `create` starts blank; `edit` is pre-filled
// from an existing SOP (which may be converted from Word/PDF to Markdown).
interface ComposerInitial {
  docId?: string;
  title: string;
  category: string;
  content: string;
  convertsToMarkdown?: boolean;
  fileType?: string;
}
type ComposerState = { mode: "create" | "edit"; initial: ComposerInitial } | null;

/* ============================ root ============================ */
type OpenState =
  | {
      kind: "answer";
      docId: string;
      origin: DOMRect;
      query: string;
      sources: Hit[];
      mode: string | null;
    }
  | { kind: "browse"; docId: string; origin: DOMRect; startSectionId?: string }
  | null;

export default function SopApp() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<string | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);

  const [library, setLibrary] = useState<LibraryData | null>(null);
  const [indexing, setIndexing] = useState(false);

  // open-book state (answer-mode chat lives inside OpenBook)
  const [open, setOpen] = useState<OpenState>(null);

  // authoring: create / import / edit composer
  const [composer, setComposer] = useState<ComposerState>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bookRefs = useRef<Map<string, HTMLElement>>(new Map());

  const originFor = useCallback((docId: string) => {
    const el = bookRefs.current.get(docId);
    return (
      el?.getBoundingClientRect() ??
      new DOMRect(window.innerWidth / 2 - 30, window.innerHeight / 2, 60, 240)
    );
  }, []);

  const docs = library?.docs ?? [];
  const needsIndex = library && !library.indexed;

  /* ---- load library ---- */
  const loadLibrary = useCallback(async () => {
    try {
      const res = await fetch("/api/library");
      setLibrary(await res.json());
    } catch {
      setLibrary({ indexed: false });
    }
  }, []);
  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  /* ---- debounced live search (drives shelf glow + ask) ---- */
  useEffect(() => {
    if (open) return; // freeze while a book is open
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q, k: 12 }),
        });
        const data = await res.json();
        // Don't tear down the shelf on a transient empty/needsIndex response —
        // index status is owned by the /api/library load. Just reflect hits.
        setHits(data.needsIndex ? [] : data.hits ?? []);
      } catch {
        setHits([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [query, open]);

  const runIndex = useCallback(async () => {
    setIndexing(true);
    try {
      await fetch("/api/index", { method: "POST" });
      await loadLibrary();
    } finally {
      setIndexing(false);
    }
  }, [loadLibrary]);

  const closeBook = useCallback(() => {
    setOpen(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  // best-match doc id + which docs match the live query
  const ranked = useMemo(() => {
    const order: string[] = [];
    const seen = new Set<string>();
    for (const h of hits) {
      if (!seen.has(h.docId)) {
        seen.add(h.docId);
        order.push(h.docId);
      }
    }
    return order;
  }, [hits]);
  const matched = useMemo(() => new Set(ranked), [ranked]);
  const bestDocId = ranked[0] ?? null;

  /* ---- ask: pull the best book and open it as a chat ---- */
  const onSubmit = useCallback(() => {
    const question = query.trim();
    if (question.length < 2 || hits.length === 0) return;
    const chosen = hits.slice(0, MAX_SOURCES);
    const docId = chosen[0].docId;
    setOpen({
      kind: "answer",
      docId,
      origin: originFor(docId),
      query: question,
      sources: chosen,
      mode,
    });
  }, [query, hits, mode, originFor]);

  const openBrowse = useCallback(
    (doc: LibraryDoc) => {
      setOpen({ kind: "browse", docId: doc.docId, origin: originFor(doc.docId) });
    },
    [originFor]
  );

  // Open a SOP straight to a source section (from a citation/source card).
  const openSource = useCallback(
    (docId: string, sectionId?: string) => {
      setOpen({
        kind: "browse",
        docId,
        origin: originFor(docId),
        startSectionId: sectionId,
      });
    },
    [originFor]
  );

  /* ---- authoring ---- */
  const openCreate = useCallback(() => {
    setOpen(null);
    setComposer({
      mode: "create",
      initial: { title: "", category: "OPS", content: "" },
    });
  }, []);

  // Load an existing SOP's content into the composer for editing. Word/PDF
  // originals come back as reconstructed Markdown (convertsToMarkdown=true).
  const openEdit = useCallback(async (docId: string) => {
    try {
      const res = await fetch(`/api/sop?docId=${encodeURIComponent(docId)}`);
      const d = await res.json();
      if (!d.found) return;
      setOpen(null);
      setComposer({
        mode: "edit",
        initial: {
          docId,
          title: d.title ?? "",
          category: d.category ?? GENERAL_CAT,
          content: d.content ?? "",
          convertsToMarkdown: d.convertsToMarkdown,
          fileType: d.fileType,
        },
      });
    } catch {
      /* ignore — leave the book open */
    }
  }, []);

  // After a save/delete, refresh the shelf and (on save) open the new book.
  const onComposerDone = useCallback(
    async (savedDocId?: string) => {
      setComposer(null);
      await loadLibrary();
      if (savedDocId) {
        // Wait a tick for the refreshed shelf to register the book's ref.
        setTimeout(
          () =>
            setOpen({
              kind: "browse",
              docId: savedDocId,
              origin: originFor(savedDocId),
            }),
          120
        );
      }
    },
    [loadLibrary, originFor]
  );

  const openDoc = open ? docs.find((d) => d.docId === open.docId) : undefined;
  const openIdx = open ? docs.findIndex((d) => d.docId === open.docId) : -1;
  const openVisual = openDoc ? bookStyle(openDoc, Math.max(0, openIdx)) : null;

  return (
    <main className="relative z-10 flex h-screen flex-col overflow-hidden">
      <div className="library-room" />
      <div className="library-vignette" />

      <Header
        onReindex={runIndex}
        indexing={indexing}
        indexed={!!library?.indexed}
        onNew={openCreate}
      />

      {needsIndex ? (
        <SetupView indexing={indexing} onBuild={runIndex} onNew={openCreate} />
      ) : (
        <>
          {/* Floating search */}
          <div className="relative z-20 flex flex-col items-center px-6 pt-2">
            <SearchBar
              ref={inputRef}
              query={query}
              setQuery={setQuery}
              onSubmit={onSubmit}
              searching={searching}
              matchCount={matched.size}
              onClear={() => {
                setQuery("");
                setHits([]);
                inputRef.current?.focus();
              }}
            />
            <ModeChips mode={mode} setMode={setMode} />
            <AnimatePresence>
              {query.trim().length < 2 && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mt-3 flex flex-wrap justify-center gap-2"
                >
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setQuery(s);
                        inputRef.current?.focus();
                      }}
                      className="glass rounded-full px-3.5 py-1.5 text-[12.5px] text-[var(--fg-dim)] transition-colors hover:text-white"
                    >
                      {s}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* The shelf */}
          <Bookshelf
            docs={docs}
            matched={matched}
            bestDocId={bestDocId}
            queryActive={query.trim().length >= 2}
            registerRef={(id, el) => {
              if (el) bookRefs.current.set(id, el);
              else bookRefs.current.delete(id);
            }}
            onOpen={openBrowse}
            onAsk={onSubmit}
          />
        </>
      )}

      {/* Open book overlay */}
      <AnimatePresence>
        {open && openDoc && openVisual && (
          <OpenBook
            key={open.docId + open.kind + (open.kind === "answer" ? open.query : "")}
            state={open}
            doc={openDoc}
            visual={openVisual}
            onClose={closeBook}
            onOpenSource={openSource}
            onEdit={openEdit}
          />
        )}
      </AnimatePresence>

      {/* SOP composer (create / import / edit) */}
      <AnimatePresence>
        {composer && (
          <Composer
            mode={composer.mode}
            initial={composer.initial}
            onCancel={() => setComposer(null)}
            onDone={onComposerDone}
          />
        )}
      </AnimatePresence>
    </main>
  );
}

/* ============================ Header ============================ */
function Header({
  onReindex,
  indexing,
  indexed,
  onNew,
}: {
  onReindex: () => void;
  indexing: boolean;
  indexed: boolean;
  onNew: () => void;
}) {
  return (
    <header className="relative z-30 flex items-center justify-between px-6 py-4">
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] shadow-[0_0_24px_-4px_var(--accent-glow)]">
          <BookOpen className="h-4 w-4 text-white" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">
          SOP<span className="text-[var(--fg-faint)]">·</span>Library
        </span>
      </div>
      <div className="flex items-center gap-2">
        {indexed && (
          <button
            onClick={onReindex}
            disabled={indexing}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-[var(--fg-dim)] transition-colors hover:text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${indexing ? "animate-spin" : ""}`} />
            {indexing ? "Indexing…" : "Re-index"}
          </button>
        )}
        <button
          onClick={onNew}
          className="flex items-center gap-1.5 rounded-lg border border-transparent bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] px-3 py-1.5 text-[13px] font-medium text-white shadow-[0_0_22px_-8px_var(--accent-glow)] transition-transform hover:scale-[1.03]"
        >
          <Plus className="h-3.5 w-3.5" /> New SOP
        </button>
      </div>
    </header>
  );
}

/* ============================ Search bar ============================ */
const SearchBar = forwardRef<
  HTMLTextAreaElement,
  {
    query: string;
    setQuery: (v: string) => void;
    onSubmit: () => void;
    searching: boolean;
    matchCount: number;
    onClear: () => void;
  }
>(function SearchBar(
  { query, setQuery, onSubmit, searching, matchCount, onClear },
  ref
) {
  const active = query.trim().length >= 2;
  const innerRef = useRef<HTMLTextAreaElement>(null);

  // Merge the forwarded ref with our internal one so the parent can still focus it.
  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );

  // Grow the textarea to fit its content (so pasted multi-line text is fully
  // visible), capped — beyond the cap it scrolls.
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [query]);

  return (
    <div className="w-full max-w-2xl">
      <div className="glow-ring glass-strong flex items-start gap-3 rounded-2xl px-4 py-3">
        <Search className="mt-[3px] h-5 w-5 shrink-0 text-[var(--accent-2)]" />
        <textarea
          ref={setRefs}
          rows={1}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder="Ask anything, or describe what you need…"
          className="scroll-area flex-1 resize-none self-stretch overflow-y-auto bg-transparent py-0.5 text-[15px] leading-relaxed text-white outline-none placeholder:text-[var(--fg-faint)]"
        />
        {searching ? (
          <Loader2 className="mt-[5px] h-4 w-4 shrink-0 animate-spin text-[var(--fg-faint)]" />
        ) : active ? (
          <span className="mt-1 hidden shrink-0 text-[12px] text-[var(--fg-faint)] sm:block">
            {matchCount} book{matchCount === 1 ? "" : "s"}
          </span>
        ) : null}
        {query.length > 0 ? (
          <button
            onClick={onClear}
            className="mt-[1px] shrink-0 rounded-md p-1 text-[var(--fg-faint)] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <kbd className="mt-[3px] hidden shrink-0 items-center gap-1 rounded-md border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--fg-faint)] sm:flex">
            <CornerDownLeft className="h-3 w-3" /> ask
          </kbd>
        )}
      </div>
    </div>
  );
});

/* ============================ Mode chips ============================ */
function ModeChips({
  mode,
  setMode,
}: {
  mode: string | null;
  setMode: (m: string | null) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
      {MODES.map((m) => {
        const Icon = m.icon;
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            onClick={() => setMode(active ? null : m.id)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] transition-all ${
              active
                ? "border-transparent bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_0_20px_-6px_var(--accent-glow)]"
                : "border-[var(--border)] text-[var(--fg-dim)] hover:border-[var(--border-strong)] hover:text-white"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

/* ============================ Bookshelf ============================ */
function Bookshelf({
  docs,
  matched,
  bestDocId,
  queryActive,
  registerRef,
  onOpen,
  onAsk,
}: {
  docs: LibraryDoc[];
  matched: Set<string>;
  bestDocId: string | null;
  queryActive: boolean;
  registerRef: (id: string, el: HTMLElement | null) => void;
  onOpen: (doc: LibraryDoc) => void;
  onAsk: () => void;
}) {
  // group docs into category shelves, in a sensible reading order
  const shelves = useMemo(() => {
    const by = new Map<string, LibraryDoc[]>();
    docs.forEach((d) => {
      const { cat } = parseDoc(d);
      if (!by.has(cat)) by.set(cat, []);
      by.get(cat)!.push(d);
    });
    const cats = [...by.keys()].sort((a, b) => {
      const ia = CAT_ORDER.indexOf(a);
      const ib = CAT_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    let n = 0;
    return cats.map((cat) => ({
      cat,
      name: CAT_NAMES[cat] ?? "General",
      books: by.get(cat)!.map((d) => ({ doc: d, gi: n++ })),
    }));
  }, [docs]);

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center px-6">
      <p className="mb-2 shrink-0 text-center text-[12.5px] text-[var(--fg-faint)]">
        {queryActive ? (
          <>
            <span className="text-[var(--accent-2)]">Enter</span> pulls the best
            match — or click any glowing book
          </>
        ) : (
          <>Click a book to open it · type above to light up the matches</>
        )}
      </p>
      <div className="scroll-area w-full max-w-5xl flex-1 overflow-y-auto pb-10">
        <div className="bookcase px-5 pt-3 sm:px-8">
          {shelves.map((shelf) => (
            <div key={shelf.cat} className="mb-7">
              <div className="mb-1 flex items-center gap-2 pl-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--fg-faint)]">
                  {shelf.name}
                </span>
                <span className="h-px flex-1 bg-[var(--border)]" />
                <span className="text-[10px] text-[var(--fg-faint)]">
                  {shelf.books.length}
                </span>
              </div>
              <div className="shelf-backboard flex min-h-[210px] flex-wrap items-end justify-center gap-2.5 px-3 pt-6 sm:gap-3">
                {shelf.books.map(({ doc, gi }) => (
                  <BookOnShelf
                    key={doc.docId}
                    doc={doc}
                    i={gi}
                    dim={queryActive && !matched.has(doc.docId)}
                    isBest={queryActive && bestDocId === doc.docId}
                    isMatch={queryActive && matched.has(doc.docId)}
                    registerRef={registerRef}
                    onOpen={() => onOpen(doc)}
                    onAsk={onAsk}
                  />
                ))}
              </div>
              <div className="shelf-ledge mx-1" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BookOnShelf({
  doc,
  i,
  dim,
  isBest,
  isMatch,
  registerRef,
  onOpen,
  onAsk,
}: {
  doc: LibraryDoc;
  i: number;
  dim: boolean;
  isBest: boolean;
  isMatch: boolean;
  registerRef: (id: string, el: HTMLElement | null) => void;
  onOpen: () => void;
  onAsk: () => void;
}) {
  const v = useMemo(() => bookStyle(doc, i), [doc, i]);
  const meta = useMemo(() => parseDoc(doc), [doc]);
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    registerRef(doc.docId, ref.current);
    return () => registerRef(doc.docId, null);
  }, [doc.docId, registerRef]);

  return (
    <motion.button
      ref={ref}
      initial={{ opacity: 0, y: 24 }}
      animate={{
        opacity: dim ? 0.28 : 1,
        y: isBest ? -20 : isMatch ? -9 : 0,
        filter: dim ? "saturate(0.5)" : "saturate(1)",
      }}
      transition={{
        opacity: { duration: 0.4, delay: Math.min(i * 0.025, 0.5) },
        y: { type: "spring", stiffness: 320, damping: 26 },
      }}
      whileHover={{ y: isBest ? -28 : -14, transition: { duration: 0.18 } }}
      onClick={(e) => {
        if (isBest) onAsk();
        else onOpen();
        e.currentTarget.blur();
      }}
      style={{
        ["--spine" as string]: v.spine,
        ["--foil" as string]: v.foil,
        height: v.height,
        width: v.width,
      }}
      className="book-spine group relative flex shrink-0 flex-col items-center justify-between py-3.5"
      title={doc.docTitle}
    >
      {isBest && (
        <span className="pointer-events-none absolute -inset-1 rounded-[6px] ring-2 ring-[var(--accent)] shadow-[0_0_30px_-4px_var(--accent-glow)]" />
      )}
      <span className="book-spine-title flex-1 py-1 text-[11px] font-semibold leading-tight">
        {meta.display}
      </span>
      <span className="book-spine-foot text-[7.5px] font-bold uppercase tracking-widest">
        {meta.callNo}
      </span>
    </motion.button>
  );
}

/* ============================ Open book ============================ */
function OpenBook({
  state,
  doc,
  visual,
  onClose,
  onOpenSource,
  onEdit,
}: {
  state: NonNullable<OpenState>;
  doc: LibraryDoc;
  visual: { spine: string; foil: string; height: number; width: number };
  onClose: () => void;
  onOpenSource: (docId: string, sectionId?: string) => void;
  onEdit: (docId: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [activeCite, setActiveCite] = useState<number | null>(null);

  // browse mode data
  const [sections, setSections] = useState<DocSection[]>([]);
  const [page, setPage] = useState(0);

  // answer mode: the chat transcript (lives here so it resets per open)
  const [turns, setTurns] = useState<Turn[]>(() =>
    state.kind === "answer"
      ? [
          {
            id: "t0",
            question: state.query,
            sources: state.sources,
            answer: "",
            answering: true,
            streamStarted: false,
          },
        ]
      : []
  );
  const turnsRef = useRef(turns);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  const abortRef = useRef<AbortController | null>(null);

  const toAskSections = (hits: Hit[]) =>
    hits.map((h) => ({
      docTitle: h.docTitle,
      sectionTitle: h.sectionTitle,
      text: h.text,
    }));

  // Stream one turn's answer into turns[turnIndex].
  const runTurn = useCallback(
    async (
      turnIndex: number,
      q: string,
      srcs: Hit[],
      history: { question: string; answer: string; sections: ReturnType<typeof toAskSections> }[]
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const patch = (p: Partial<Turn>) =>
        setTurns((ts) => ts.map((t, i) => (i === turnIndex ? { ...t, ...p } : t)));
      try {
        const res = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            query: q,
            mode: turnIndex === 0 && state.kind === "answer" ? state.mode : null,
            sections: toAskSections(srcs),
            history,
          }),
        });
        if (!res.ok || !res.body) {
          const msg = await res.text();
          patch({ answer: `[${msg || "Something went wrong."}]`, answering: false });
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        patch({ streamStarted: true });
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = dec.decode(value, { stream: true });
          setTurns((ts) =>
            ts.map((t, i) => (i === turnIndex ? { ...t, answer: t.answer + chunk } : t))
          );
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError")
          patch({ answer: (turnsRef.current[turnIndex]?.answer ?? "") + "\n\n[Connection error]" });
      } finally {
        patch({ answering: false });
      }
    },
    [state]
  );

  // Kick off the first answer when an answer-book opens.
  useEffect(() => {
    if (state.kind === "answer") runTurn(0, state.query, state.sources, []);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ask a follow-up: search fresh sources, then stream with full context.
  const askFollowUp = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      if (!q || turnsRef.current.some((t) => t.answering)) return;
      let srcs: Hit[] = [];
      try {
        const r = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q, k: 10 }),
        });
        const d = await r.json();
        srcs = (d.hits ?? []).slice(0, MAX_SOURCES);
      } catch {
        /* fall through */
      }
      if (srcs.length === 0) srcs = turnsRef.current[0]?.sources ?? [];
      const history = turnsRef.current
        .filter((t) => t.answer && !t.answering)
        .map((t) => ({
          question: t.question,
          answer: t.answer,
          sections: toAskSections(t.sources),
        }));
      const newIndex = turnsRef.current.length;
      setActiveCite(null);
      setTurns((ts) => [
        ...ts,
        { id: `t${newIndex}`, question: q, sources: srcs, answer: "", answering: true, streamStarted: false },
      ]);
      runTurn(newIndex, q, srcs, history);
    },
    [runTurn]
  );

  const latestSources =
    state.kind === "answer"
      ? turns[turns.length - 1]?.sources ?? state.sources
      : [];

  // page geometry (kept in sync with the CSS clamps)
  const [geo, setGeo] = useState({ w: 420, h: 540 });
  useLayoutEffect(() => {
    const compute = () =>
      setGeo({
        w: Math.min(window.innerWidth * 0.45, 430),
        h: Math.min(window.innerHeight * 0.74, 560),
      });
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  // fly-in transform from the spine's position on the shelf
  const flyFrom = useMemo(() => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const ox = state.origin.left + state.origin.width / 2;
    const oy = state.origin.top + state.origin.height / 2;
    return {
      x: ox - cx,
      y: oy - cy,
      scale: Math.max(0.12, state.origin.width / geo.w),
      rotateY: -22,
      opacity: 0.5,
    };
  }, [state.origin, geo.w]);

  useEffect(() => {
    const t = setTimeout(() => setOpened(true), 430);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (state.kind !== "browse") return;
    let alive = true;
    fetch(`/api/doc?docId=${encodeURIComponent(state.docId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive || !d.found) return;
        const secs = d.sections as DocSection[];
        setSections(secs);
        if (state.startSectionId) {
          const idx = secs.findIndex((s) => s.id === state.startSectionId);
          if (idx >= 0) setPage(idx);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onCite = useCallback((n: number) => {
    setActiveCite(n);
    const el = document.getElementById(`paper-src-${n}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const title = doc.docTitle.replace(/\s*SOP$/i, "");
  const cover = (
    <div className="book-cover absolute inset-0 flex flex-col justify-between p-6">
      <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--foil,#ead9a8)] opacity-70" style={{ ["--foil" as string]: visual.foil }}>
        Standard Operating Procedure
      </span>
      <div>
        <h2
          className="text-[22px] font-semibold leading-snug"
          style={{ color: visual.foil }}
        >
          {title}
        </h2>
        <div
          className="mt-3 h-px w-16"
          style={{ background: visual.foil, opacity: 0.5 }}
        />
      </div>
      <span
        className="text-[10px] font-bold uppercase tracking-widest opacity-60"
        style={{ color: visual.foil }}
      >
        SOP · Library
      </span>
    </div>
  );

  return (
    <motion.div
      className="fixed inset-0 z-40 grid place-items-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {/* backdrop */}
      <motion.div
        className="absolute inset-0 bg-black/70 backdrop-blur-md"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      />

      <div className="absolute right-5 top-5 z-50 flex items-center gap-2">
        {state.kind === "browse" && (
          <button
            onClick={() => onEdit(state.docId)}
            className="flex items-center gap-1.5 rounded-lg glass-strong px-3 py-1.5 text-[13px] text-white/80 transition-colors hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        )}
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 rounded-lg glass-strong px-3 py-1.5 text-[13px] text-white/80 transition-colors hover:text-white"
        >
          <X className="h-4 w-4" /> Close
        </button>
      </div>

      {/* fly-in wrapper */}
      <motion.div
        className="book-stage relative"
        initial={flyFrom}
        animate={{ x: 0, y: 0, scale: 1, rotateY: 0, opacity: 1 }}
        exit={{ ...flyFrom, transition: { duration: 0.32 } }}
        transition={{ type: "spring", stiffness: 180, damping: 24 }}
        style={{ width: geo.w, height: geo.h }}
      >
        {/* inner book translates so the spread (open) / cover (closed) stays centered.
            left:50% puts the spine at viewport center when open; shift left by half a
            page when closed so the single cover reads centered. */}
        <motion.div
          className="book-3d absolute top-0"
          animate={{ x: opened ? 0 : -geo.w / 2 }}
          transition={{ type: "spring", stiffness: 140, damping: 22 }}
          style={{ left: "50%", width: geo.w, height: geo.h }}
        >
          {/* stacked-paper edge */}
          <div
            className="page-edge absolute -bottom-1.5 left-0 right-0 mx-1 h-2 rounded-b"
            style={{ opacity: opened ? 1 : 0 }}
          />

          {/* RIGHT page (revealed under the cover) */}
          <div
            className="page page-right absolute inset-y-0 left-0 overflow-hidden"
            style={{ width: geo.w }}
          >
            {state.kind === "answer" ? (
              <ChatPage turns={turns} onCite={onCite} onFollowUp={askFollowUp} />
            ) : (
              <PageScroll>
                <SectionPage
                  sections={sections}
                  page={page}
                  setPage={setPage}
                  title={title}
                />
              </PageScroll>
            )}
          </div>

          {/* LEFT page = back face of the cover flap */}
          <motion.div
            className="book-3d absolute inset-y-0 left-0"
            style={{ width: geo.w, transformOrigin: "left center" }}
            animate={{ rotateY: opened ? -162 : 0 }}
            transition={{ type: "spring", stiffness: 90, damping: 17, delay: opened ? 0.05 : 0 }}
          >
            {/* front face: the cover */}
            <div
              className="absolute inset-0"
              style={{
                ["--spine" as string]: visual.spine,
                backfaceVisibility: "hidden",
              }}
            >
              {cover}
            </div>
            {/* back face: the left page content */}
            <div
              className="page page-left absolute inset-0 overflow-hidden"
              style={{ transform: "rotateY(180deg)", backfaceVisibility: "hidden" }}
            >
              <PageScroll>
                {state.kind === "answer" ? (
                  <SourcesPage
                    sources={latestSources}
                    activeCite={activeCite}
                    onOpen={(h) => onOpenSource(h.docId, h.id)}
                  />
                ) : (
                  <ContentsPage
                    doc={doc}
                    sections={sections}
                    page={page}
                    setPage={setPage}
                    title={title}
                  />
                )}
              </PageScroll>
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

function PageScroll({ children }: { children: ReactNode }) {
  return (
    <div className="scroll-area h-full overflow-y-auto px-7 py-7 sm:px-9">
      {children}
    </div>
  );
}

/* ---- answer mode: the in-book chat (right page) ---- */
const noop = () => {};

function ChatPage({
  turns,
  onCite,
  onFollowUp,
}: {
  turns: Turn[];
  onCite: (n: number) => void;
  onFollowUp: (q: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");
  const busy = turns.some((t) => t.answering);
  const lastLen = turns[turns.length - 1]?.answer.length ?? 0;

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [turns.length, lastLen]);

  const send = () => {
    const q = draft.trim();
    if (!q || busy) return;
    onFollowUp(q);
    setDraft("");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-black/10 px-7 py-3.5 sm:px-9">
        <Sparkles className="h-4 w-4 text-[#8a5a1a]" />
        <span className="text-[12px] font-bold uppercase tracking-widest text-[#6b5836]">
          Claude
        </span>
        {busy && (
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-[#8a7a5a]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8a5a1a]" />
            reading your SOPs
          </span>
        )}
      </div>

      <div
        ref={scrollRef}
        className="scroll-area flex-1 space-y-5 overflow-y-auto px-7 py-5 sm:px-9"
      >
        {turns.map((t, ti) => {
          const isLast = ti === turns.length - 1;
          const thinking = t.answering && !t.streamStarted;
          return (
            <div key={t.id} className="space-y-2.5">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#e7d8b4] px-3 py-1.5 text-[13px] leading-relaxed text-[#2c2620]">
                  {t.question}
                </div>
              </div>
              {thinking ? (
                <ThinkingInk />
              ) : (
                <div className="page-prose text-[14px]">
                  {renderAnswer(t.answer, isLast ? onCite : noop)}
                  {t.answering && <span className="caret-ink" />}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="border-t border-black/10 px-5 py-3 sm:px-7">
        <div className="flex items-end gap-2 rounded-xl border border-black/15 bg-black/[0.025] px-3 py-2">
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Ask a follow-up about this…"
            className="scroll-area max-h-20 flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-[#2c2620] outline-none placeholder:text-[#a08a5a]"
          />
          <button
            onClick={send}
            disabled={busy || !draft.trim()}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#6b5836] text-[#f7f1e3] transition-opacity hover:bg-[#574627] disabled:opacity-30"
            aria-label="Send"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function ThinkingInk() {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 text-[13px] text-[#6b5836]">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the relevant
        sections…
      </div>
      {[100, 92, 70].map((w, i) => (
        <div key={i} className="shimmer-ink h-3 rounded" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function SourcesPage({
  sources,
  activeCite,
  onOpen,
}: {
  sources: Hit[];
  activeCite: number | null;
  onOpen: (h: Hit) => void;
}) {
  return (
    <div>
      <div className="mb-4 border-b border-black/10 pb-3 text-[12px] font-bold uppercase tracking-widest text-[#6b5836]">
        Sources · click to open the SOP
      </div>
      <div className="space-y-3">
        {sources.map((h, i) => {
          const n = i + 1;
          const active = activeCite === n;
          return (
            <button
              id={`paper-src-${n}`}
              key={h.id}
              onClick={() => onOpen(h)}
              className={`group block w-full rounded-lg border p-3 text-left transition-colors ${
                active
                  ? "border-[#b88a3a] bg-[#f3e7c9]"
                  : "border-black/10 bg-black/[0.02] hover:border-[#b88a3a] hover:bg-[#f3e7c9]/60"
              }`}
            >
              <div className="flex items-start gap-2">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded bg-[#6b5836] text-[11px] font-bold text-[#f7f1e3]">
                  {n}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-[#2c2620]">
                    {h.sectionTitle}
                  </div>
                  <div className="flex items-center gap-1 truncate text-[11px] text-[#8a7a5a]">
                    {h.docTitle}
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-80" />
                  </div>
                </div>
              </div>
              <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[12px] leading-relaxed text-[#4a4236]">
                {stripMd(h.text)}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---- browse mode pages ---- */
function ContentsPage({
  doc,
  sections,
  page,
  setPage,
  title,
}: {
  doc: LibraryDoc;
  sections: DocSection[];
  page: number;
  setPage: (n: number) => void;
  title: string;
}) {
  return (
    <div>
      <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#8a7a5a]">
        Standard Operating Procedure
      </span>
      <h2 className="mt-1 text-[22px] font-semibold leading-snug text-[#1c160e]">
        {title}
      </h2>
      <div className="mt-3 mb-4 h-px w-16 bg-[#b88a3a]/60" />
      <div className="mb-3 text-[11px] font-bold uppercase tracking-widest text-[#6b5836]">
        Contents
      </div>
      <ol className="space-y-1">
        {sections.map((s, i) => (
          <li key={s.id}>
            <button
              onClick={() => setPage(i)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] transition-colors ${
                i === page
                  ? "bg-[#e7d8b4] font-semibold text-[#1c160e]"
                  : "text-[#4a4236] hover:bg-black/[0.04]"
              }`}
            >
              <span className="text-[11px] text-[#a08a5a]">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="truncate">{s.sectionTitle}</span>
            </button>
          </li>
        ))}
      </ol>
      {sections.length === 0 && (
        <div className="flex items-center gap-2 text-[13px] text-[#8a7a5a]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Opening…
        </div>
      )}
    </div>
  );
}

function SectionPage({
  sections,
  page,
  setPage,
  title,
}: {
  sections: DocSection[];
  page: number;
  setPage: (n: number) => void;
  title: string;
}) {
  const s = sections[page];
  if (!s) {
    return (
      <div className="grid h-full place-items-center text-[#8a7a5a]">
        <BookOpen className="h-8 w-8 opacity-40" />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between border-b border-black/10 pb-3">
        <span className="text-[11px] font-bold uppercase tracking-widest text-[#8a7a5a]">
          {title}
        </span>
        <span className="text-[11px] text-[#a08a5a]">
          {page + 1} / {sections.length}
        </span>
      </div>
      <h3 className="text-[18px] font-semibold text-[#1c160e]">
        {s.sectionTitle}
      </h3>
      <div className="page-prose mt-3 flex-1 text-[14px]">
        {renderAnswer(s.text, noop)}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-black/10 pt-3">
        <button
          onClick={() => setPage(Math.max(0, page - 1))}
          disabled={page === 0}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-[#6b5836] transition-colors hover:bg-black/[0.05] disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" /> Prev
        </button>
        <button
          onClick={() => setPage(Math.min(sections.length - 1, page + 1))}
          disabled={page >= sections.length - 1}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-[#6b5836] transition-colors hover:bg-black/[0.05] disabled:opacity-30"
        >
          Next <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/* ============================ Setup view ============================ */
function SetupView({
  indexing,
  onBuild,
  onNew,
}: {
  indexing: boolean;
  onBuild: () => void;
  onNew: () => void;
}) {
  return (
    <div className="relative z-10 flex flex-1 items-center justify-center px-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-strong max-w-lg rounded-2xl p-8 text-center"
      >
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] shadow-[0_0_40px_-8px_var(--accent-glow)]">
          <BookOpen className="h-7 w-7 text-white" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">
          Stock your library
        </h2>
        <p className="mt-3 text-[14px] leading-relaxed text-[var(--fg-dim)]">
          Drop your SOPs (PDF, Word, or text) into the{" "}
          <code className="rounded bg-[var(--panel-strong)] px-1.5 py-0.5 text-[12px] text-[var(--accent-2)]">
            data/sops
          </code>{" "}
          folder, then index them. Each one becomes a book on the shelf —
          everything is processed locally.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={onBuild}
            disabled={indexing}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] px-5 py-3 text-[14px] font-medium text-white shadow-[0_0_30px_-8px_var(--accent-glow)] transition-transform hover:scale-[1.02] disabled:opacity-70"
          >
            {indexing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Indexing your SOPs…
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" fill="white" /> Build the shelf
              </>
            )}
          </button>
          <button
            onClick={onNew}
            disabled={indexing}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] px-5 py-3 text-[14px] font-medium text-[var(--fg-dim)] transition-colors hover:text-white disabled:opacity-60"
          >
            <PenLine className="h-4 w-4" /> Write one now
          </button>
        </div>
      </motion.div>
    </div>
  );
}

/* ============================ SOP composer ============================ */
// Starter scaffold for "write from scratch" so a blank page isn't intimidating.
const SOP_TEMPLATE = `## Purpose
Briefly explain why this SOP exists and the outcome it guarantees.

## When to Use
Describe the trigger or situation that calls for this procedure.

## Prerequisites
- Access, tools, or information needed before starting

## Procedure
1. First step — be specific and action-oriented
2. Second step
3. Third step

## Quality Checks
- How to confirm the work was done correctly

## Common Pitfalls
- Mistakes to avoid
`;

function catLabel(code: string): string {
  return code === GENERAL_CAT ? "General" : CAT_NAMES[code] ?? code;
}

function Composer({
  mode,
  initial,
  onCancel,
  onDone,
}: {
  mode: "create" | "edit";
  initial: ComposerInitial;
  onCancel: () => void;
  onDone: (savedDocId?: string) => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [category, setCategory] = useState(initial.category);
  const [content, setContent] = useState(initial.content);
  const [tab, setTab] = useState<"write" | "import">("write");

  // import flow
  const [raw, setRaw] = useState("");
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [formatting, setFormatting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(true);

  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Escape closes the composer (unless mid-stream).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !formatting && !saving) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, formatting, saving]);

  const onPickFile = async (file: File) => {
    setError(null);
    setExtracting(true);
    setUploadName(file.name);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not read that file.");
      setRaw(d.text);
      if (!title.trim()) {
        // Seed the title from the filename if the user hasn't set one.
        setTitle(
          file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim()
        );
      }
    } catch (e) {
      setError((e as Error).message);
      setUploadName(null);
    } finally {
      setExtracting(false);
    }
  };

  const runFormat = async () => {
    if (!raw.trim() || formatting) return;
    setError(null);
    setFormatting(true);
    setContent("");
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch("/api/format", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({ raw, title, category: catLabel(category) }),
      });
      if (!res.ok || !res.body) {
        setError((await res.text()) || "Formatting failed.");
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        setContent((c) => c + dec.decode(value, { stream: true }));
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setError("Connection error while formatting.");
    } finally {
      setFormatting(false);
    }
  };

  const save = async () => {
    if (!title.trim() || !content.trim() || saving) return;
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/sop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docId: initial.docId,
          title,
          category,
          content,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Could not save.");
      onDone(d.docId);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!initial.docId || saving) return;
    if (!window.confirm("Remove this SOP from the library? This deletes the file."))
      return;
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/sop?docId=${encodeURIComponent(initial.docId)}`, {
        method: "DELETE",
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Could not delete.");
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const busy = formatting || saving || extracting;
  const canSave = !!title.trim() && !!content.trim() && !busy;

  return (
    <motion.div
      className="fixed inset-0 z-50 grid place-items-center p-4 sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="absolute inset-0 bg-black/70 backdrop-blur-md"
        onClick={() => !busy && onCancel()}
      />

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 220, damping: 26 }}
        className="glass-strong relative flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl"
      >
        {/* header */}
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] shadow-[0_0_24px_-4px_var(--accent-glow)]">
            {mode === "edit" ? (
              <Pencil className="h-4 w-4 text-white" />
            ) : (
              <Plus className="h-4 w-4 text-white" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight">
              {mode === "edit" ? "Edit SOP" : "New SOP"}
            </h2>
            <p className="truncate text-[12px] text-[var(--fg-faint)]">
              {mode === "edit"
                ? initial.convertsToMarkdown
                  ? `Converting ${initial.fileType?.toUpperCase()} to an editable copy`
                  : "Saving updates this SOP and re-indexes the library"
                : "Write it yourself or import & auto-format with Claude"}
            </p>
          </div>
          <button
            onClick={() => !busy && onCancel()}
            className="ml-auto shrink-0 rounded-lg p-1.5 text-[var(--fg-faint)] transition-colors hover:text-white disabled:opacity-40"
            disabled={busy}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          {/* left: form + editor */}
          <div className="scroll-area flex min-h-0 flex-col gap-4 overflow-y-auto border-b border-[var(--border)] p-5 lg:border-b-0 lg:border-r">
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-widest text-[var(--fg-faint)]">
                Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Refund Request Handling"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[14px] text-white outline-none transition-colors placeholder:text-[var(--fg-faint)] focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-widest text-[var(--fg-faint)]">
                Shelf
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((c) => {
                  const active = category === c.code;
                  return (
                    <button
                      key={c.code}
                      onClick={() => setCategory(c.code)}
                      className={`rounded-full border px-2.5 py-1 text-[12px] transition-all ${
                        active
                          ? "border-transparent bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] text-white"
                          : "border-[var(--border)] text-[var(--fg-dim)] hover:border-[var(--border-strong)] hover:text-white"
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === "create" && (
              <div className="flex gap-1 rounded-lg border border-[var(--border)] p-1">
                {[
                  { id: "write" as const, label: "Write", icon: PenLine },
                  { id: "import" as const, label: "Import & format", icon: Upload },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTab(t.id)}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                        active
                          ? "bg-[var(--panel-strong)] text-white"
                          : "text-[var(--fg-dim)] hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" /> {t.label}
                    </button>
                  );
                })}
              </div>
            )}

            {mode === "create" && tab === "import" && (
              <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--fg-faint)]">
                    Source material
                  </span>
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={extracting}
                    className="flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2 py-1 text-[12px] text-[var(--fg-dim)] transition-colors hover:text-white disabled:opacity-50"
                  >
                    {extracting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadName ? "Replace file" : "Upload file"}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onPickFile(f);
                      e.target.value = "";
                    }}
                  />
                </div>
                {uploadName && (
                  <div className="truncate text-[12px] text-[var(--accent-2)]">
                    {uploadName}
                  </div>
                )}
                <textarea
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  placeholder="Paste raw notes, an exported doc, a transcript — anything. Claude will turn it into a clean SOP."
                  className="scroll-area h-28 w-full resize-none rounded-md border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-[13px] leading-relaxed text-white outline-none placeholder:text-[var(--fg-faint)] focus:border-[var(--accent)]"
                />
                <button
                  onClick={runFormat}
                  disabled={!raw.trim() || formatting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] px-4 py-2 text-[13px] font-medium text-white shadow-[0_0_24px_-10px_var(--accent-glow)] transition-transform hover:scale-[1.01] disabled:opacity-50"
                >
                  {formatting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Formatting…
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4" /> Format with Claude
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-widest text-[var(--fg-faint)]">
                  Document · Markdown
                </label>
                <div className="flex items-center gap-2">
                  {mode === "create" && tab === "write" && !content && (
                    <button
                      onClick={() => setContent(SOP_TEMPLATE)}
                      className="text-[12px] text-[var(--accent-2)] hover:text-white"
                    >
                      Insert template
                    </button>
                  )}
                  <button
                    onClick={() => setShowPreview((p) => !p)}
                    className="flex items-center gap-1 text-[12px] text-[var(--fg-faint)] hover:text-white lg:hidden"
                  >
                    <Eye className="h-3.5 w-3.5" /> {showPreview ? "Hide" : "Preview"}
                  </button>
                </div>
              </div>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={"Write the SOP in Markdown.\n\n## Purpose\n...\n\n## Procedure\n1. ..."}
                className="scroll-area min-h-[180px] flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2.5 font-mono text-[13px] leading-relaxed text-white outline-none placeholder:text-[var(--fg-faint)] focus:border-[var(--accent)]"
              />
              <span className="mt-1 text-right text-[11px] text-[var(--fg-faint)]">
                {content.length.toLocaleString()} chars
              </span>
            </div>
          </div>

          {/* right: live preview on cream paper */}
          <div
            className={`min-h-0 flex-col bg-[#f1e9d6] ${
              showPreview ? "flex" : "hidden lg:flex"
            }`}
          >
            <div className="flex items-center gap-2 border-b border-black/10 px-6 py-3">
              <Eye className="h-3.5 w-3.5 text-[#8a7a5a]" />
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#6b5836]">
                Preview
              </span>
            </div>
            <div className="scroll-area flex-1 overflow-y-auto px-7 py-6">
              <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#8a7a5a]">
                Standard Operating Procedure
              </span>
              <h2 className="mt-1 text-[22px] font-semibold leading-snug text-[#1c160e]">
                {title || "Untitled SOP"}
              </h2>
              <div className="mb-4 mt-2 text-[11px] font-semibold uppercase tracking-widest text-[#a08a5a]">
                {catLabel(category)}
              </div>
              <div className="page-prose text-[14px]">
                {content.trim() ? (
                  renderAnswer(content, noop)
                ) : (
                  <p className="text-[#a08a5a]">
                    Your formatted SOP will appear here as you write or import.
                  </p>
                )}
                {formatting && <span className="caret-ink" />}
              </div>
            </div>
          </div>
        </div>

        {/* footer */}
        <div className="flex items-center gap-3 border-t border-[var(--border)] px-5 py-3.5">
          {mode === "edit" && (
            <button
              onClick={remove}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--fg-faint)] transition-colors hover:text-[#ff6b6b] disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
          {error && (
            <span className="truncate text-[12.5px] text-[#ff8a8a]">{error}</span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => !busy && onCancel()}
              disabled={busy}
              className="rounded-lg px-3 py-1.5 text-[13px] text-[var(--fg-dim)] transition-colors hover:text-white disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!canSave}
              className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_0_24px_-10px_var(--accent-glow)] transition-transform hover:scale-[1.02] disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving & indexing…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />{" "}
                  {mode === "edit" ? "Save changes" : "Save to library"}
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

/* ============================ markdown rendering ============================ */
// Line-based GitHub-flavored-markdown renderer covering headings (#–######),
// ordered/bullet lists, paragraphs, **bold**, and [n] citation chips. Enough to
// render both Claude's answers and the SOP section text cleanly — no raw "##".
function renderAnswer(text: string, onCite: (n: number) => void) {
  if (!text) return null;
  const out: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let k = 0;

  const flushPara = () => {
    if (para.length) {
      out.push(<p key={k++}>{parseInline(para.join(" "), onCite)}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const items = list.items.map((it, i) => (
        <li key={i}>{parseInline(it, onCite)}</li>
      ));
      out.push(list.ordered ? <ol key={k++}>{items}</ol> : <ul key={k++}>{items}</ul>);
      list = null;
    }
  };

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara();
      flushList();
      const lvl = h[1].length;
      const inner = parseInline(h[2].replace(/\s*#+\s*$/, ""), onCite);
      out.push(
        lvl <= 2 ? (
          <h2 key={k++}>{inner}</h2>
        ) : lvl === 3 ? (
          <h3 key={k++}>{inner}</h3>
        ) : (
          <h4 key={k++}>{inner}</h4>
        )
      );
      continue;
    }
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    if (ol) {
      flushPara();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(ol[1]);
      continue;
    }
    const ul = line.match(/^[-*•]\s+(.*)$/);
    if (ul) {
      flushPara();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(ul[1]);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out;
}

// Strip markdown syntax to plain text (for tight previews like source cards).
function stripMd(t: string) {
  return t
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^[-*•]\s+/gm, "• ");
}

function parseInline(str: string, onCite: (n: number) => void) {
  const tokens = str.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    const bold = tok.match(/^\*\*([^*]+)\*\*$/);
    if (bold) return <strong key={i}>{bold[1]}</strong>;
    const cite = tok.match(/^\[(\d+)\]$/);
    if (cite) {
      const n = parseInt(cite[1], 10);
      return (
        <span
          key={i}
          className="cite-paper"
          onClick={() => onCite(n)}
          role="button"
          tabIndex={0}
        >
          [{n}]
        </span>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

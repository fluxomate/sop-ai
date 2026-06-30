// A single retrievable chunk of an SOP — the unit search and citations work on.
export interface Section {
  id: string; // `${docId}#${index}`
  docId: string;
  docTitle: string;
  code?: string; // e.g. "SOP-ADS-002" when present in the filename
  sectionTitle: string;
  text: string;
  sourcePath: string; // path relative to the SOPs folder
  fileType: string; // "pdf" | "docx" | "txt" | "md"
  index: number; // position within the document
}

// A section with its computed embedding vector (stored in the index).
export interface IndexedSection extends Section {
  embedding: number[];
}

// One document's summary, surfaced in the Library view.
export interface DocSummary {
  docId: string;
  docTitle: string;
  code?: string;
  sourcePath: string;
  fileType: string;
  sectionCount: number;
  chars: number;
}

// A file we couldn't ingest, with a human-readable reason (e.g. .gdoc pointers).
export interface SkippedFile {
  path: string;
  reason: string;
}

// The complete on-disk index.
export interface SopIndex {
  builtAt: string;
  model: string;
  docs: DocSummary[];
  sections: IndexedSection[];
  skipped: SkippedFile[];
}

// A search hit: a section plus its similarity score (0..1).
export interface SearchHit extends Section {
  score: number;
}

import path from "path";

// All app data lives under <project>/data so it's easy to find and back up.
export const DATA_DIR = path.join(process.cwd(), "data");

// The folder the user points Google Drive for Desktop at (or drops files into).
export const SOPS_DIR = path.join(DATA_DIR, "sops");

// The built semantic index (vectors + metadata) is a single JSON file.
export const INDEX_PATH = path.join(DATA_DIR, "index.json");

// Local model weights are cached here so embeddings run fully offline after
// the first download.
export const MODEL_CACHE_DIR = path.join(process.cwd(), ".model-cache");

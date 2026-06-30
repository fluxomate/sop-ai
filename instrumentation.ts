// Runs once when a Next.js server instance boots (Next 16 file convention).
// On the hosted demo the prebuilt index.json is not shipped, so we build the
// semantic index from the bundled SOPs on startup. This makes the app work
// immediately after every deploy/restart with no manual "Index now" step.
export async function register() {
  // Only run in the Node.js runtime — the embedding + fs code can't run on Edge.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { loadIndex } = await import("./lib/store");
  const existing = await loadIndex();
  if (existing) {
    console.log("[startup] SOP index already present — skipping build.");
    return;
  }

  try {
    const { rebuildIndex } = await import("./lib/reindex");
    const r = await rebuildIndex();
    console.log(
      `[startup] Built SOP index: ${r.docCount} docs, ${r.sectionCount} sections.`
    );
  } catch (err) {
    // Don't brick the app over an index failure — the UI still offers manual
    // indexing, and the error is visible in Railway logs.
    console.error("[startup] SOP index build failed:", err);
  }
}

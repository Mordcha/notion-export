// Child pages: walk the sub-pages of the exported page, depth-first, in page order.
// `loadPage(url)` returns a page model (same shape as the extractor's) or throws.
// The extension loads each child in an inactive tab; tests pass a stub.

export const MAX_DEPTH_ALL = 3;
export const MAX_PAGES = 25;

export function depthLimit(prefs) {
  return prefs && prefs.childDepth === "all" ? MAX_DEPTH_ALL : 1;
}

export async function collectPages(root, loadPage, options = {}) {
  const maxDepth = options.maxDepth ?? 1;
  const maxPages = options.maxPages ?? MAX_PAGES;
  const onProgress = options.onProgress || (() => {});
  const entries = [{ model: root, depth: 0, title: root.title, url: root.url || "" }];
  const seen = new Set([normalizeUrl(root.url)]);
  let capped = false;

  async function visit(model, depth) {
    if (depth >= maxDepth) return;
    for (const child of model.childPages || []) {
      const key = normalizeUrl(child.url);
      if (!key || seen.has(key)) continue;
      if (entries.length >= maxPages) {
        if (!capped) {
          capped = true;
          entries.push({ depth: depth + 1, title: `Stopped at ${maxPages} pages`, url: "", error: `Only the first ${maxPages} pages were exported.`, note: true });
        }
        return;
      }
      seen.add(key);
      onProgress({ done: entries.length, title: child.title });
      let loaded = null;
      let error = "";
      try {
        loaded = await loadPage(child.url);
        if (!loaded) error = "The page did not load.";
      } catch (err) {
        error = (err && err.message) || "The page did not load.";
      }
      if (!loaded) {
        entries.push({ depth: depth + 1, title: child.title || "Untitled", url: child.url, error });
        continue;
      }
      const titled = { ...loaded, title: loaded.title || child.title || "Untitled" };
      entries.push({ model: titled, depth: depth + 1, title: titled.title, url: child.url });
      await visit(titled, depth + 1);
    }
  }

  await visit(root, 0);
  return entries;
}

export function normalizeUrl(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url, "https://www.notion.so/");
    const id = (parsed.pathname.match(/[0-9a-f]{32}(?=$|[/?#])/i) || [])[0];
    return id ? id.toLowerCase() : parsed.origin + parsed.pathname;
  } catch {
    return String(url);
  }
}

// One model for Word: parent blocks, then each child under its title heading.
export function combineForWord(entries) {
  const [first, ...rest] = entries;
  const blocks = [...((first.model && first.model.blocks) || [])];
  for (const entry of rest) {
    blocks.push({ type: "divider" });
    blocks.push({ type: "heading", level: 1, inlines: [{ text: entry.title }] });
    if (entry.error) blocks.push({ type: "paragraph", inlines: [{ text: `Skipped: ${entry.error}`, italic: true }] });
    else blocks.push(...(entry.model.blocks || []));
  }
  return { ...first.model, blocks };
}

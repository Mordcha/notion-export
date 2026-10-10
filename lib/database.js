// Databases print only their first N rows (Settings > Database rows).
export const DATABASE_ROW_CHOICES = [5, 10, 20];

export function capNote(shown, rendered, total) {
  if (total != null && total > shown) return `Showing ${shown} of ${total} rows`;
  if (total == null && rendered > shown) return `Showing first ${shown} rows`;
  return "";
}

// Returns new blocks with every database table cut to `limit` rows and a
// small italic note under each one that was cut.
export function capDatabases(blocks, limit) {
  const out = [];
  for (const block of blocks || []) {
    if (!block) continue;
    let next = block;
    if (block.children) next = { ...next, children: capDatabases(block.children, limit) };
    if (block.items) next = { ...next, items: block.items.map((item) => ({ ...item, children: capDatabases(item.children, limit) })) };
    if (block.type === "table" && block.database) {
      const rendered = (block.rows || []).length;
      const shown = Math.min(limit, rendered);
      // Show the database's own name unless the heading right before already says it.
      const prev = out[out.length - 1];
      const prevText = prev && prev.type === "heading" ? (prev.inlines || []).map((r) => r.text).join("").trim() : "";
      const name = String(block.dbTitle || "").trim();
      if (name && !prevText.endsWith(name)) out.push({ type: "heading", level: 3, inlines: [{ text: name }] });
      out.push({ ...next, rows: (block.rows || []).slice(0, limit) });
      const note = capNote(shown, rendered, block.total);
      if (note) out.push({ type: "paragraph", note: true, inlines: [{ text: note, italic: true }] });
      continue;
    }
    out.push(next);
  }
  return out;
}

export function capModel(model, limit) {
  return model ? { ...model, blocks: capDatabases(model.blocks, limit) } : model;
}

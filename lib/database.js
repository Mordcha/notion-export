// Databases print only their first N rows (Settings > Database rows).
export const DATABASE_ROW_CHOICES = [5, 10, 20];

// One rule for every database path (inline, linked, child database; table,
// list, board, gallery): note whenever more rows exist than are shown, or when
// we cannot be sure we have them all (the shown rows reach the cap and Notion
// gives no total).
export function capNote(shown, rendered, total, limit) {
  if (total != null && total > shown) return `Showing ${shown} of ${total} rows`;
  if (total != null) return "";
  if (rendered > shown || (limit != null && shown >= limit)) return `Showing first ${shown} rows`;
  if (rendered === 0) return "No rows were loaded from this database.";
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
      // The note travels with the table, so it stays on the same page (and the
      // same landscape sheet) as the table.
      const note = capNote(shown, rendered, block.total, limit);
      out.push({ ...next, rows: (block.rows || []).slice(0, limit), note });
      continue;
    }
    out.push(next);
  }
  return out;
}

export function capModel(model, limit) {
  return model ? { ...model, blocks: capDatabases(model.blocks, limit) } : model;
}

// Word path: the note becomes a small italic paragraph after the table.
export function notesAsParagraphs(blocks) {
  const out = [];
  for (const block of blocks || []) {
    let next = block;
    if (block && block.children) next = { ...next, children: notesAsParagraphs(block.children) };
    out.push(next);
    if (block && block.type === "table" && block.note) {
      out.push({ type: "paragraph", note: true, inlines: [{ text: block.note, italic: true }] });
    }
  }
  return out;
}

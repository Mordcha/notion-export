import { estimateBlock, estimateBlocks, inlineText, isShortText, linesPerPage, textLineCount } from "./estimate.js";
import { escapeHtml, isSafeUrl } from "./text.js";

export function pageCss(prefs) {
  const size = prefs.pageSize === "a4" ? "A4" : "letter";
  const margin = `${prefs.marginInches.toFixed(2)}in`;
  let css = `@page {\n  size: ${size};\n  margin: ${margin};\n`;
  if (prefs.pageNumbers) {
    css += "  @bottom-center {\n";
    css += "    content: counter(page);\n";
    css += '    font-family: Calibri, "Segoe UI", Arial, sans-serif;\n';
    css += "    font-size: 9pt;\n";
    css += "    color: #555555;\n";
    css += "  }\n";
  }
  css += "}\n";
  // Named page for wide tables. Chromium prints these sheets landscape while
  // the rest of the document stays portrait.
  css += `@page wide {\n  size: ${size} landscape;\n  margin: ${margin};\n}\n`;
  return css;
}

function renderInlines(inlines) {
  if (!inlines || !inlines.length) return "";
  return inlines.map((run) => {
    let html = escapeHtml(run.text || "").replace(/\n/g, "<br>");
    if (!html) return "";
    if (run.code) html = `<code>${html}</code>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.underline) html = `<u>${html}</u>`;
    if (run.strike) html = `<s>${html}</s>`;
    if (run.href && isSafeUrl(run.href)) html = `<a href="${escapeHtml(run.href)}">${html}</a>`;
    return html;
  }).join("");
}

function renderHeading(block) {
  const level = Math.min(3, Math.max(1, Number(block.level) || 1));
  return `<h${level}>${renderInlines(block.inlines)}</h${level}>`;
}

function renderParagraph(block, prefs) {
  const text = inlineText(block.inlines);
  if (!text.trim()) return "";
  if (block.note) return `<p class="note db-note short">${renderInlines(block.inlines)}</p>`;
  const cls = isShortText(text, prefs) ? ' class="short"' : "";
  return `<p${cls}>${renderInlines(block.inlines)}</p>`;
}

function renderList(block, prefs) {
  const tag = block.ordered ? "ol" : "ul";
  const listClass = block.todo ? ' class="todo"' : "";
  const items = (block.items || []).map((item) => {
    const childHtml = renderBlocks(item.children || [], prefs);
    const estimate = textLineCount(inlineText(item.inlines), prefs) + (item.children || []).length;
    const tall = estimate > linesPerPage(prefs) - 1;
    const box = block.todo ? `<span class="check">${item.checked ? "\u2611" : "\u2610"}</span> ` : "";
    return `<li class="${tall ? "tall" : "short"}">${box}${renderInlines(item.inlines)}${childHtml}</li>`;
  }).join("");
  const start = block.ordered && block.start > 1 ? ` start="${Number(block.start)}"` : "";
  return `<${tag}${listClass}${start}>${items}</${tag}>`;
}

export const WIDE_COLUMNS = 6;

// Landscape only for a table that is really wide AND has rows to show.
// An empty database (e.g. Food Log, "no rows yet") never forces a sideways page.
function isWide(block) {
  const width = Math.max((block.headers || []).length, ...(block.rows || []).map((row) => row.length), 1);
  return width >= WIDE_COLUMNS && (block.rows || []).length > 0;
}

function isLandscapeTable(block, prefs) {
  return isWide(block) && (prefs.wideTables || "shrink") === "landscape";
}

function renderTable(block, prefs, lead = "") {
  const headers = block.headers || [];
  const rows = block.rows || [];
  if (!headers.length && !rows.length) return "";
  const width = Math.max(headers.length, ...rows.map((row) => row.length), 1);
  const wide = width >= WIDE_COLUMNS ? (isWide(block) ? (prefs.wideTables || "shrink") : "shrink") : "";
  let html = wide ? `<table class="wide wide-${wide}">` : "<table>";
  if (headers.length) {
    html += "<thead><tr>";
    for (let i = 0; i < width; i += 1) html += `<th>${renderInlines(headers[i] || [])}</th>`;
    html += "</tr></thead>";
  }
  html += "<tbody>";
  for (const row of rows) {
    const tall = (row || []).some((cell) => textLineCount(inlineText(cell), prefs) > linesPerPage(prefs) - 2);
    html += `<tr${tall ? ' class="tall"' : ""}>`;
    for (let i = 0; i < (headers.length ? width : row.length); i += 1) {
      html += `<td>${renderInlines((row || [])[i] || [])}</td>`;
    }
    html += "</tr>";
  }
  html += "</tbody></table>";
  if (block.note) html += `<p class="note db-note short">${escapeHtml(block.note)}</p>`;
  // The heading moves onto the landscape sheet with its table.
  if (wide === "landscape") html = `<div class="landscape">${lead}${html}</div>`;
  else if (lead) html = lead + html;
  return html;
}

function renderImage(block) {
  if (!block.dataUrl || !String(block.dataUrl).startsWith("data:image/")) {
    return '<p class="placeholder short">Image (not loaded)</p>';
  }
  const caption = block.caption && block.caption.length
    ? `<figcaption>${renderInlines(block.caption)}</figcaption>`
    : "";
  return `<figure class="keep"><img src="${escapeHtml(block.dataUrl)}" alt="${escapeHtml(block.alt || "")}">${caption}</figure>`;
}

function renderCode(block, prefs) {
  const lines = textLineCount(block.text || "", prefs) + (block.language ? 1 : 0);
  const keep = lines <= KEEP_LINES;
  const lang = block.language ? `<span class="lang">${escapeHtml(block.language)}</span>\n` : "";
  return `<pre class="code ${keep ? "keep" : "tall"}">${lang}${escapeHtml(block.text || "")}</pre>`;
}

function renderCallout(block, prefs) {
  const inner = renderBlocks(block.children || [], prefs);
  const tall = estimateBlock(block, prefs) > KEEP_LINES;
  const icon = block.icon ? `<span class="callout-icon">${escapeHtml(block.icon)}</span>` : "";
  return `<div class="callout ${tall ? "tall" : "keep"}">${icon}<div class="callout-body">${inner}</div></div>`;
}

function renderQuote(block, prefs) {
  const inner = renderBlocks(block.children || [], prefs);
  const tall = estimateBlock(block, prefs) > KEEP_LINES;
  return `<blockquote class="${tall ? "tall" : "keep"}">${inner}</blockquote>`;
}

function renderToggle(block, prefs) {
  const mark = block.collapsed ? ' <span class="muted">(collapsed)</span>' : "";
  const summary = `<p class="toggle-summary short">${renderInlines(block.summary)}${mark}</p>`;
  const inner = block.collapsed ? "" : renderBlocks(block.children || [], prefs);
  const tall = !block.collapsed && estimateBlock(block, prefs) > KEEP_LINES;
  return `<div class="toggle ${tall || block.collapsed ? "" : "keep"}">${summary}<div class="toggle-body">${inner}</div></div>`;
}

function renderLink(block) {
  const href = block.url && isSafeUrl(block.url) ? escapeHtml(block.url) : "";
  const title = escapeHtml(block.title || block.url || "Link");
  const link = href ? `<a href="${href}">${title}</a>` : title;
  const description = block.description ? `<br>${escapeHtml(block.description)}` : "";
  const url = href && block.url !== block.title ? `<span class="url">${escapeHtml(block.url)}</span>` : "";
  return `<p class="link-card short">${link}${description}${url}</p>`;
}

function renderBlock(block, prefs) {
  if (!block) return "";
  switch (block.type) {
    case "heading":
      return renderHeading(block);
    case "paragraph":
      return renderParagraph(block, prefs);
    case "list":
      return renderList(block, prefs);
    case "toggle":
      return renderToggle(block, prefs);
    case "callout":
      return renderCallout(block, prefs);
    case "quote":
      return renderQuote(block, prefs);
    case "code":
      return renderCode(block, prefs);
    case "table":
      return renderTable(block, prefs);
    case "image":
      return renderImage(block);
    case "linkCard":
      return renderLink(block);
    case "divider":
      return '<hr class="divider">';
    case "equation":
      return `<p class="equation short">${escapeHtml(block.text || "")}</p>`;
    case "placeholder":
      return `<p class="placeholder short">${escapeHtml(block.text || "Unsupported block")}</p>`;
    default:
      return "";
  }
}

// Boxes (callouts, quotes, toggles, code) longer than this may break across
// pages, so a long box does not push a big gap onto the previous page.
const KEEP_LINES = 12;
// A heading is glued to its next block only when that block is this short.
// Longer blocks are split: the heading is glued to their first piece.
const GLUE_LINES = 6;

function firstPieceOf(block) {
  if (block && block.type === "list" && (block.items || []).length > 1) {
    const first = { ...block, items: block.items.slice(0, 1) };
    const rest = { ...block, items: block.items.slice(1), start: (block.start || 1) + 1 };
    return [first, rest];
  }
  return null;
}

export function renderBlocks(blocks, prefs) {
  return unitsFrom(blocks || [], prefs).map((unit) => unit.html).join("");
}

function unitsFrom(blocks, prefs) {
  const units = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index];
    if (block.type !== "heading") {
      units.push({ html: renderBlock(block, prefs), lines: estimateBlock(block, prefs) });
      index += 1;
      continue;
    }
    // A heading run: headings plus any dividers between or right after them,
    // so a heading stays with whatever follows the divider
    // ("Body & nutrition" was left alone on its own page in v0.3.4).
    const headings = [];
    while (index < blocks.length && (blocks[index].type === "heading" || (blocks[index].type === "divider" && headings.length))) {
      headings.push(blocks[index]);
      index += 1;
    }
    const headHtml = headings.map((block) => (block.type === "divider" ? '<hr class="divider">' : renderHeading(block))).join("");
    const headLines = headings.length * 2;
    // Heading + short description paragraph(s) + table: keep them together
    // with the start of the table (Log section on the Workout page).
    let look = index;
    const intro = [];
    while (look < blocks.length && intro.length < 2 && blocks[look].type === "paragraph" && estimateBlock(blocks[look], prefs) <= GLUE_LINES) {
      intro.push(blocks[look]);
      look += 1;
    }
    if (intro.length && look < blocks.length && blocks[look].type === "table") {
      const lead = headHtml + intro.map((block) => renderBlock(block, prefs)).join("");
      const table = blocks[look];
      const html = isLandscapeTable(table, prefs)
        ? renderTable(table, prefs, lead)
        : `<div class="keep-heading before-table">${lead}</div>${renderTable(table, prefs)}`;
      units.push({ html, lines: headLines + estimateBlocks(intro, prefs) + estimateBlock(table, prefs) });
      index = look + 1;
      continue;
    }
    const next = index < blocks.length ? blocks[index] : null;
    if (next && next.type === "table" && !isLandscapeTable(next, prefs)) {
      units.push({ html: `<div class="keep-heading before-table">${headHtml}</div>${renderTable(next, prefs)}`, lines: headLines + estimateBlock(next, prefs) });
      index += 1;
      continue;
    }
    const split = next && estimateBlock(next, prefs) > GLUE_LINES ? firstPieceOf(next) : null;
    if (next && next.type === "table" && isLandscapeTable(next, prefs)) {
      units.push({ html: renderTable(next, prefs, headHtml), lines: headLines + estimateBlock(next, prefs) });
      index += 1;
    } else if (split) {
      units.push({
        html: `<div class="keep-heading">${headHtml}${renderBlock(split[0], prefs)}</div>`,
        lines: headLines + estimateBlock(split[0], prefs),
      });
      units.push({ html: renderBlock(split[1], prefs), lines: estimateBlock(split[1], prefs) });
      index += 1;
    } else if (next && estimateBlock(next, prefs) <= GLUE_LINES) {
      units.push({
        html: `<div class="keep-heading">${headHtml}${renderBlock(next, prefs)}</div>`,
        lines: headLines + estimateBlock(next, prefs),
      });
      index += 1;
    } else {
      // Long paragraph, table, or box: the heading's reserved space (print.css)
      // keeps it off the bottom of a page; the block itself may break.
      units.push({ html: headHtml, lines: headLines });
    }
  }
  return units;
}

function renderPageBody(model, prefs) {
  const title = model.title || "Untitled";
  const units = unitsFrom(model.blocks || [], prefs);
  const icon = model.icon ? `<span class="page-icon">${escapeHtml(model.icon)}</span> ` : "";
  const titleHtml = `<div class="page-title">${icon}${escapeHtml(title)}</div>`;
  let body;
  if (units.length && units[0].lines <= GLUE_LINES * 2) {
    const rest = units.slice(1).map((unit) => unit.html).join("");
    body = `<div class="keep-heading">${titleHtml}${units[0].html}</div>${rest}`;
  } else {
    body = titleHtml + units.map((unit) => unit.html).join("");
  }
  return body;
}

function documentShell(title, body, font, prefs, css) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>\n${pageCss(prefs)}\n${css || ""}\n</style></head><body class="${fontClass(font)}">${body}</body></html>`;
}

export function renderPrintDocument(model, prefs, css) {
  return documentShell(model.title || "Untitled", renderPageBody(model, prefs), model.font, prefs, css);
}

// Parent page, then each child page on a new page, depth-first.
// `entries` comes from collectPages() in lib/children.js.
export function renderCombinedDocument(entries, prefs, css) {
  const [first, ...rest] = entries;
  let contents = "";
  if (rest.length) {
    const items = entries.map((entry) => {
      const skipped = entry.error ? ' <span class="muted">(skipped)</span>' : "";
      return `<li class="depth-${Math.min(3, entry.depth)}">${escapeHtml(entry.title || "Untitled")}${skipped}</li>`;
    }).join("");
    contents = `<div class="contents keep"><p class="contents-title">Contents</p><ul>${items}</ul></div>`;
  }
  let body = renderPageBody(first.model, prefs).replace(/(<div class="page-title">[\s\S]*?<\/div>)/, `$1${contents}`);
  for (const entry of rest) {
    if (entry.error) {
      body += `<section class="child-page skipped"><div class="page-title">${escapeHtml(entry.title || "Untitled")}</div><p class="note">Skipped: ${escapeHtml(entry.error)}</p></section>`;
    } else {
      body += `<section class="child-page">${renderPageBody(entry.model, prefs)}</section>`;
    }
  }
  return documentShell(first.model.title || "Untitled", body, first.model.font, prefs, css);
}

export function fontClass(font) {
  if (font === "serif") return "font-serif";
  if (font === "mono") return "font-mono";
  return "font-default";
}

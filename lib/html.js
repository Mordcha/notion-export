import { estimateBlock, inlineText, isShortText, linesPerPage, textLineCount } from "./estimate.js";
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
  return `<${tag}${listClass}>${items}</${tag}>`;
}

function renderTable(block, prefs) {
  const headers = block.headers || [];
  const rows = block.rows || [];
  if (!headers.length && !rows.length) return "";
  const width = Math.max(headers.length, ...rows.map((row) => row.length), 1);
  let html = "<table>";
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
  const keep = lines <= linesPerPage(prefs) - 1;
  const lang = block.language ? `<span class="lang">${escapeHtml(block.language)}</span>\n` : "";
  return `<pre class="code ${keep ? "keep" : "tall"}">${lang}${escapeHtml(block.text || "")}</pre>`;
}

function renderCallout(block, prefs) {
  const inner = renderBlocks(block.children || [], prefs);
  const tall = estimateBlock(block, prefs) > linesPerPage(prefs) - 1;
  const icon = block.icon ? `<span class="callout-icon">${escapeHtml(block.icon)} </span>` : "";
  return `<div class="callout ${tall ? "tall" : "keep"}">${icon}<div class="callout-body">${inner}</div></div>`;
}

function renderQuote(block, prefs) {
  const inner = renderBlocks(block.children || [], prefs);
  const tall = estimateBlock(block, prefs) > linesPerPage(prefs) - 1;
  return `<blockquote class="${tall ? "tall" : "keep"}">${inner}</blockquote>`;
}

function renderToggle(block, prefs) {
  const mark = block.collapsed ? ' <span class="muted">(collapsed)</span>' : "";
  const summary = `<p class="toggle-summary short">${renderInlines(block.summary)}${mark}</p>`;
  const inner = block.collapsed ? "" : renderBlocks(block.children || [], prefs);
  const tall = !block.collapsed && estimateBlock(block, prefs) > linesPerPage(prefs) - 1;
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
    const headings = [];
    while (index < blocks.length && blocks[index].type === "heading") {
      headings.push(blocks[index]);
      index += 1;
    }
    const headHtml = headings.map(renderHeading).join("");
    const headLines = headings.length * 2;
    const next = index < blocks.length ? blocks[index] : null;
    if (next && headLines + estimateBlock(next, prefs) <= linesPerPage(prefs) - 2) {
      units.push({
        html: `<div class="keep-heading">${headHtml}${renderBlock(next, prefs)}</div>`,
        lines: headLines + estimateBlock(next, prefs),
      });
      index += 1;
    } else {
      units.push({ html: headHtml, lines: headLines });
    }
  }
  return units;
}

export function renderPrintDocument(model, prefs, css) {
  const title = model.title || "Untitled";
  const units = unitsFrom(model.blocks || [], prefs);
  const titleHtml = `<div class="page-title">${escapeHtml(title)}</div>`;
  let body;
  if (units.length && units[0].lines + 2 <= linesPerPage(prefs) - 1) {
    const rest = units.slice(1).map((unit) => unit.html).join("");
    body = `<div class="keep-heading">${titleHtml}${units[0].html}</div>${rest}`;
  } else {
    body = titleHtml + units.map((unit) => unit.html).join("");
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>\n${pageCss(prefs)}\n${css || ""}\n</style></head><body>${body}</body></html>`;
}

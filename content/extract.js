(() => {
  const CLASS_TYPES = [
    ["notion-sub_sub_header-block", "h3"],
    ["notion-sub_header-block", "h2"],
    ["notion-header-block", "h1"],
    ["notion-text-block", "paragraph"],
    ["notion-bulleted_list-block", "bullet"],
    ["notion-numbered_list-block", "numbered"],
    ["notion-to_do-block", "todo"],
    ["notion-toggle-block", "toggle"],
    ["notion-callout-block", "callout"],
    ["notion-quote-block", "quote"],
    ["notion-code-block", "code"],
    ["notion-table-block", "simple-table"],
    ["notion-image-block", "image"],
    ["notion-bookmark-block", "bookmark"],
    ["notion-equation-block", "equation"],
    ["notion-divider-block", "divider"],
    ["notion-column_list-block", "columns"],
    ["notion-column-block", "column"],
    ["notion-collection_view_page-block", "database"],
    ["notion-collection_view-block", "database"],
    ["notion-transclusion_container-block", "synced"],
    ["notion-transclusion_reference-block", "synced"],
    ["notion-synced_block-block", "synced"],
    ["notion-alias-block", "alias"],
    ["notion-link_to_page-block", "alias"],
    ["notion-page-block", "child-page"],
    ["notion-breadcrumb-block", "skip"],
    ["notion-button-block", "skip"],
    ["notion-table_of_contents-block", "toc"],
    ["notion-video-block", "video"],
    ["notion-audio-block", "audio"],
    ["notion-file-block", "file"],
    ["notion-pdf-block", "file"],
    ["notion-form-block", "form"],
    ["notion-typeform-block", "form"],
    ["notion-embed-block", "embed"],
    ["notion-tweet-block", "embed"],
    ["notion-maps-block", "embed"],
    ["notion-drive-block", "embed"],
    ["notion-figma-block", "embed"],
    ["notion-loom-block", "embed"],
    ["notion-codepen-block", "embed"],
    ["notion-gist-block", "embed"],
  ];

  const SKIP_SELECTOR = [
    ".notion-comment",
    ".notion-comments",
    ".notion-discussion",
    ".notion-topbar",
    ".notion-sidebar",
    ".notion-overlay-container",
    ".notion-peek-renderer",
    ".notion-selectable-halo",
    ".notion-drag-handle",
    "[class*='discussion-']",
    "[class*='drag-handle']",
    "[class*='hover-menu']",
  ].join(",");

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function className(el) {
    if (!el) return "";
    if (typeof el.className === "string") return el.className;
    if (el.classList) return Array.from(el.classList).join(" ");
    return "";
  }

  function hasClass(el, name) {
    return className(el).split(/\s+/).includes(name);
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function keepSpaces(value) {
    return String(value || "").replace(/[\u200b\u200c\u200d\ufeff]/g, "");
  }

  function inChrome(el) {
    return Boolean(el && el.closest && el.closest(".notion-peek-renderer, .notion-overlay-container, .notion-sidebar, .notion-topbar"));
  }

  function viewOf(el) {
    return el && el.ownerDocument && el.ownerDocument.defaultView;
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.hasAttribute && el.hasAttribute("hidden")) return false;
    const view = viewOf(el);
    if (!view || !view.getComputedStyle) return true;
    const style = view.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function closestBlock(el) {
    let current = el;
    while (current) {
      if (current.dataset && current.dataset.blockId) return current;
      current = current.parentElement;
    }
    return null;
  }

  function blockKind(el) {
    const name = className(el);
    for (const [marker, kind] of CLASS_TYPES) {
      if (name.includes(marker)) return kind;
    }
    return "unknown";
  }

  const VIEW_SELECTOR = ".notion-table-view, .notion-board-view, .notion-gallery-view, .notion-calendar-view, .notion-list-view, .notion-timeline-view, [role='table'], [role='grid']";
  // Full-page databases: roots widened from the title block to the page frame.
  const widenedRoots = new WeakSet();

  // On a database opened as its own page, Notion's
  // .notion-collection_view_page-block holds only the title; the table and
  // its rows sit beside it in the page frame (owner's Weigh-ins snapshot,
  // 2026-10-09). Use the frame as the root so the view is found.
  function fullPageDatabase(doc) {
    const block = Array.from(doc.querySelectorAll(".notion-collection_view_page-block")).find((el) => !inChrome(el) && !el.closest(".notion-page-content"));
    if (!block || block.querySelector(VIEW_SELECTOR)) return null;
    let frame = block.closest(".notion-frame") || block.closest(".notion-scroller");
    for (let el = block.parentElement; !frame && el; el = el.parentElement) {
      if (el.querySelector(VIEW_SELECTOR)) frame = el;
    }
    frame = frame || doc.body;
    return { titleBlock: block, frame };
  }

  function findContentRoot(doc) {
    const pages = Array.from(doc.querySelectorAll(".notion-page-content")).filter((el) => {
      return !inChrome(el) && !el.closest(".notion-collection-item, .notion-board-card, .notion-gallery-card");
    });
    if (pages.length) return pages[0];
    const full = fullPageDatabase(doc);
    if (full) {
      widenedRoots.add(full.frame);
      return full.frame;
    }
    const databases = Array.from(doc.querySelectorAll(".notion-collection_view_page-block, .notion-collection_view-block")).filter((el) => !inChrome(el));
    return databases[0] || null;
  }

  function findScroller(doc) {
    const root = findContentRoot(doc);
    if (root) {
      const scroller = root.closest(".notion-scroller");
      if (scroller) return scroller;
    }
    const all = Array.from(doc.querySelectorAll(".notion-scroller")).filter((el) => !inChrome(el));
    if (all[0]) return all[0];
    // No Notion scroller class: use the content's nearest scrolling ancestor.
    const view = viewOf(root);
    for (let el = root && root.parentElement; el && view; el = el.parentElement) {
      const overflow = view.getComputedStyle(el).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && el.scrollHeight > el.clientHeight + 4) return el;
    }
    return doc.scrollingElement || null;
  }

  function directBlocks(container) {
    if (!container) return [];
    const blocks = [];
    for (const el of container.querySelectorAll("[data-block-id]")) {
      if (el === container) continue;
      const parent = closestBlock(el.parentElement);
      if (!parent || !container.contains(parent)) blocks.push(el);
    }
    return blocks;
  }

  function childBlocks(block) {
    const blocks = [];
    for (const el of block.querySelectorAll("[data-block-id]")) {
      if (el === block) continue;
      if (closestBlock(el.parentElement) === block) blocks.push(el);
    }
    return blocks;
  }

  function findTopBlocks(doc) {
    const root = findContentRoot(doc);
    if (!root) return [];
    if (blockKind(root) === "database" || widenedRoots.has(root)) return [root];
    const blocks = directBlocks(root);
    if (blocks.length) return blocks;
    if (root.querySelector(".notion-table-view, .notion-board-view, .notion-gallery-view, .notion-calendar-view, .notion-list-view")) {
      return [root];
    }
    return [];
  }

  function visibleLoader(doc) {
    for (const node of doc.querySelectorAll(".notion-spinner, .notion-loading-spinner, .loading-spinner")) {
      if (!inChrome(node) && isVisible(node)) return true;
    }
    return false;
  }

  function findTitle(doc) {
    const full = fullPageDatabase(doc);
    if (full) {
      const text = cleanText(full.titleBlock.innerText || full.titleBlock.textContent || "");
      if (text) return text;
    }
    const content = findContentRoot(doc);
    const headings = Array.from(doc.querySelectorAll("h1")).filter((heading) => {
      return !inChrome(heading) && (!content || !content.contains(heading));
    });
    for (const heading of headings) {
      const text = cleanText(heading.innerText || heading.textContent || "");
      if (text && text.toLowerCase() !== "notion") return text;
    }
    const placeholders = Array.from(doc.querySelectorAll("[data-placeholder='Untitled'], [placeholder='Untitled']")).filter((el) => {
      return !inChrome(el) && (!content || !content.contains(el));
    });
    for (const el of placeholders) {
      const text = cleanText(el.innerText || "");
      if (text) return text;
    }
    let fromDocument = "";
    try {
      fromDocument = doc.title || "";
    } catch {
      fromDocument = "";
    }
    fromDocument = fromDocument.replace(/\s*[|\u2013\u2014-]\s*Notion\s*$/i, "").trim();
    if (fromDocument && fromDocument.toLowerCase() !== "notion") return fromDocument;
    return "";
  }

  // Sub-pages of this page (notion-page-block links in the content). Inline
  // mentions and database row pages are not included.
  function findChildPages(doc) {
    const root = findContentRoot(doc);
    if (!root) return [];
    const out = [];
    const seen = new Set();
    for (const block of root.querySelectorAll(".notion-page-block")) {
      if (block.closest(".notion-collection_view-block, .notion-collection_view_page-block, .notion-collection-item")) continue;
      if (!isVisible(block)) continue;
      const anchor = block.querySelector("a[href]");
      const id = block.dataset ? block.dataset.blockId || "" : "";
      const url = anchor ? absUrl(anchor.getAttribute("href"), doc) : (id ? `https://www.notion.so/${id.replace(/-/g, "")}` : "");
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const copy = block.cloneNode(true);
      for (const icon of copy.querySelectorAll(".notion-record-icon, [class*='page-icon'], img")) icon.remove();
      out.push({ title: linkTitle(copy) || "Untitled", url });
    }
    return out;
  }

  function findPageIcon(doc) {
    const content = findContentRoot(doc);
    const icons = Array.from(doc.querySelectorAll(".notion-record-icon, [class*='page-icon']")).filter((el) => {
      return !inChrome(el) && (!content || !content.contains(el)) && !el.closest(".notion-sidebar, .notion-topbar");
    });
    for (const icon of icons) {
      const img = icon.querySelector("img");
      if (img && img.alt && img.alt.length <= 8) return img.alt;
      const text = cleanText(icon.innerText || icon.textContent || "");
      if (text && text.length <= 8) return text;
    }
    return "";
  }

  // Notion's page "Style" setting: Default (system sans), Serif, or Mono.
  function pageFont(doc) {
    const content = findContentRoot(doc);
    const view = viewOf(content);
    if (!content || !view) return "default";
    const family = String(view.getComputedStyle(content).fontFamily || "").toLowerCase();
    if (/mono|iawriter|nitti|menlo|courier|consolas/.test(family)) return "mono";
    if (/lyon|georgia|serif/.test(family.replace(/sans-serif/g, ""))) return "serif";
    return "default";
  }

  async function waitForMain(doc, opts) {
    const timeoutMs = opts.timeoutMs ?? 15000;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (findContentRoot(doc) && !visibleLoader(doc)) {
        if (opts.settleMs) await sleep(opts.settleMs);
        return;
      }
      await sleep(opts.pollMs ?? 150);
    }
    if (findContentRoot(doc)) return;
    throw new Error("The page is still loading. Wait for the content to appear and try again.");
  }

  function absUrl(href, doc) {
    try {
      return new URL(href, doc.baseURI || "https://www.notion.so/").href;
    } catch {
      return href || "";
    }
  }

  function skipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.matches && el.matches(SKIP_SELECTOR)) return true;
    return false;
  }

  function weightOf(style) {
    if (!style) return 400;
    if (style.fontWeight === "bold") return 700;
    const value = Number.parseInt(style.fontWeight, 10);
    return Number.isFinite(value) ? value : 400;
  }

  function ownMark(el, root, test) {
    let current = el;
    while (current && current !== root) {
      if (test(current)) return true;
      current = current.parentElement;
    }
    return false;
  }

  function marksFor(el, root) {
    const view = viewOf(el);
    const style = view ? view.getComputedStyle(el) : null;
    const base = view ? view.getComputedStyle(root) : null;
    const decoration = style ? `${style.textDecorationLine || ""} ${style.textDecoration || ""}` : "";
    const baseDecoration = base ? `${base.textDecorationLine || ""} ${base.textDecoration || ""}` : "";
    let href = null;
    let code = false;
    let current = el;
    while (current && current !== root.parentElement) {
      if (current.tagName === "A") {
        const value = current.getAttribute("href");
        if (value) href = absUrl(value, el.ownerDocument);
      }
      if (current.tagName === "CODE" || hasClass(current, "notion-inline-code")) code = true;
      if (current === root) break;
      current = current.parentElement;
    }
    const bold = ownMark(el, root, (node) => {
      const inline = node.getAttribute && node.getAttribute("style");
      return node.tagName === "B" || node.tagName === "STRONG" || (inline && /font-weight:\s*(bold|[6-9]00)/i.test(inline));
    }) || (style && base && weightOf(style) >= 600 && weightOf(base) < 600);
    const italic = ownMark(el, root, (node) => {
      const inline = node.getAttribute && node.getAttribute("style");
      return node.tagName === "I" || node.tagName === "EM" || (inline && /font-style:\s*italic/i.test(inline));
    }) || (style && base && style.fontStyle === "italic" && base.fontStyle !== "italic");
    const strike = ownMark(el, root, (node) => {
      const inline = (node.getAttribute && node.getAttribute("style")) || "";
      return node.tagName === "S" || node.tagName === "DEL" || /line-through/i.test(inline);
    }) || (/line-through/.test(decoration) && !/line-through/.test(baseDecoration));
    const underline = ownMark(el, root, (node) => {
      const inline = (node.getAttribute && node.getAttribute("style")) || "";
      return node.tagName === "U" || /text-decoration:[^;]*underline/i.test(inline) || /border-bottom:\s*[^;]*solid/i.test(inline);
    }) || (/underline/.test(decoration) && !/underline/.test(baseDecoration));
    return { bold: Boolean(bold), italic: Boolean(italic), underline: Boolean(underline), strike: Boolean(strike), code, href };
  }

  function mergeRuns(runs) {
    const merged = [];
    for (const run of runs) {
      if (!run || !run.text) continue;
      const previous = merged[merged.length - 1];
      const same = previous
        && previous.bold === run.bold
        && previous.italic === run.italic
        && previous.underline === run.underline
        && previous.strike === run.strike
        && previous.code === run.code
        && previous.href === run.href;
      if (same) previous.text += run.text;
      else merged.push({ ...run });
    }
    return merged;
  }

  function extractInlines(root, block) {
    if (!root) return [];
    const runs = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const text = keepSpaces(node.nodeValue || "");
        if (!text) return;
        runs.push({ text, ...marksFor(node.parentElement || root, root) });
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.dataset && node.dataset.blockId && node !== block) return;
      if (skipped(node)) return;
      const tag = node.tagName;
      if (tag === "STYLE" || tag === "SCRIPT" || tag === "SVG" || tag === "NOSCRIPT") return;
      if (tag === "BR") {
        runs.push({ text: "\n" });
        return;
      }
      if (tag === "IMG" && hasClass(node, "notion-emoji")) {
        if (node.alt) runs.push({ text: node.alt, ...marksFor(node, root) });
        return;
      }
      if (node.classList && (node.classList.contains("katex") || node.classList.contains("notion-text-equation"))) {
        const annotation = node.querySelector("annotation");
        const text = cleanText((annotation && annotation.textContent) || node.getAttribute("aria-label") || "");
        if (text) runs.push({ text, ...marksFor(node, root) });
        return;
      }
      for (const child of node.childNodes) walk(child);
    };
    walk(root);
    return mergeRuns(runs);
  }

  function ownEditable(block) {
    const nodes = block.querySelectorAll("[contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']");
    for (const node of nodes) {
      if (closestBlock(node) === block) return node;
    }
    return null;
  }

  function inlineText(inlines) {
    return (inlines || []).map((run) => run.text || "").join("");
  }

  function textInlines(text) {
    const value = keepSpaces(text);
    return value ? [{ text: value }] : [];
  }

  function asList(part) {
    if (!part) return [];
    const list = Array.isArray(part) ? part.flat() : [part];
    return list.filter(Boolean);
  }

  function groupLists(blocks) {
    const out = [];
    let index = 0;
    const kinds = new Set(["bullet", "numbered", "todo"]);
    while (index < blocks.length) {
      const block = blocks[index];
      if (!block || !kinds.has(block.type)) {
        if (block) out.push(block);
        index += 1;
        continue;
      }
      const kind = block.type;
      const items = [];
      while (index < blocks.length && blocks[index] && blocks[index].type === kind) {
        const empty = !inlineText(blocks[index].inlines).trim() && !(blocks[index].children || []).length;
        if (empty) {
          // Notion keeps empty list blocks (and trailing placeholders); they printed as stray bullets.
          index += 1;
          continue;
        }
        items.push({
          inlines: blocks[index].inlines || [],
          checked: kind === "todo" ? Boolean(blocks[index].checked) : null,
          children: blocks[index].children || [],
        });
        index += 1;
      }
      if (items.length) out.push({ type: "list", ordered: kind === "numbered", todo: kind === "todo", items });
    }
    return out;
  }

  async function mapChildren(block, opts, opened) {
    const out = [];
    for (const child of childBlocks(block)) {
      out.push(...asList(await extractBlock(child, opts, opened)));
    }
    return out;
  }

  function localButtons(block) {
    return Array.from(block.querySelectorAll("[role='button'], button, summary")).filter((button) => closestBlock(button) === block);
  }

  function toggleButton(block) {
    const buttons = localButtons(block);
    return buttons.find((button) => button.getAttribute("aria-expanded") === "false")
      || buttons.find((button) => button.getAttribute("aria-expanded") === "true")
      || buttons.find((button) => button.querySelector("svg"))
      || buttons[0]
      || null;
  }

  function isToggleOpen(block) {
    const button = toggleButton(block);
    if (button && button.getAttribute("aria-expanded") === "false") return false;
    if (button && button.getAttribute("aria-expanded") === "true") return true;
    const details = block.tagName === "DETAILS" ? block : block.querySelector("details");
    if (details && closestBlock(details) === block) return Boolean(details.open);
    return childBlocks(block).some(isVisible);
  }

  function saveScroll(scroller) {
    if (!scroller) return null;
    return { el: scroller, top: scroller.scrollTop, left: scroller.scrollLeft };
  }

  function restoreScroll(state) {
    if (!state || !state.el) return;
    state.el.scrollTop = state.top;
    state.el.scrollLeft = state.left;
  }

  async function clickToggle(block) {
    const button = toggleButton(block);
    if (!button) return false;
    const scroller = findScroller(block.ownerDocument);
    const saved = saveScroll(scroller);
    button.click();
    await sleep(30);
    restoreScroll(saved);
    return true;
  }

  async function tryExpand(block) {
    if (isToggleOpen(block)) return true;
    const before = childBlocks(block).filter(isVisible).length;
    const clicked = await clickToggle(block);
    if (!clicked) return false;
    const started = Date.now();
    while (Date.now() - started < 800) {
      if (isToggleOpen(block) && childBlocks(block).filter(isVisible).length >= before) return childBlocks(block).some(isVisible) || isToggleOpen(block);
      await sleep(40);
    }
    return isToggleOpen(block) && childBlocks(block).some(isVisible);
  }

  function linkTitle(block) {
    const copy = block.cloneNode(true);
    for (const nested of copy.querySelectorAll("[data-block-id]")) nested.remove();
    for (const node of copy.querySelectorAll(SKIP_SELECTOR)) node.remove();
    const text = cleanText(copy.innerText || copy.textContent || "");
    return text.split(" / ")[0];
  }

  function extractLinkCard(block) {
    const anchor = block.querySelector("a[href]");
    const url = anchor ? absUrl(anchor.getAttribute("href"), block.ownerDocument) : "";
    const titleEl = block.querySelector(".notion-bookmark-title, [class*='bookmark-title']");
    const descEl = block.querySelector(".notion-bookmark-description, [class*='bookmark-description']");
    const title = cleanText((titleEl && titleEl.innerText) || linkTitle(block) || "");
    const description = descEl ? cleanText(descEl.innerText) : "";
    if (!title && !url) return { type: "placeholder", text: "Link" };
    return { type: "linkCard", title: title || url, url, description };
  }

  function todoChecked(block) {
    const input = block.querySelector("input[type='checkbox']");
    if (input && closestBlock(input) === block) return Boolean(input.checked);
    const aria = block.querySelector("[aria-checked]");
    if (aria && closestBlock(aria) === block) return aria.getAttribute("aria-checked") === "true";
    return /checked/.test(className(block));
  }

  async function extractHeading(block, level, opts, opened) {
    const inlines = extractInlines(ownEditable(block), block);
    const heading = { type: "heading", level, inlines: inlines.length ? inlines : textInlines(cleanText(block.innerText || "")) };
    if (!toggleButton(block) && childBlocks(block).length === 0) return heading;
    if (opts.expandToggles && toggleButton(block) && !isToggleOpen(block)) {
      const openedNow = await tryExpand(block);
      if (openedNow) opened.push(block);
    }
    if (!isToggleOpen(block)) return heading;
    return [heading, ...await mapChildren(block, opts, opened)];
  }

  async function extractToggle(block, opts, opened) {
    const summary = extractInlines(ownEditable(block), block);
    let collapsed = !isToggleOpen(block);
    if (collapsed && opts.expandToggles) {
      const openedNow = await tryExpand(block);
      if (openedNow) {
        opened.push(block);
        collapsed = false;
      }
    }
    const children = collapsed ? [] : groupLists(await mapChildren(block, opts, opened));
    return {
      type: "toggle",
      summary: summary.length ? summary : textInlines("Toggle"),
      collapsed,
      children,
    };
  }

  async function extractContainer(block, kind, opts, opened) {
    const own = extractInlines(ownEditable(block), block);
    const children = [];
    if (inlineText(own).trim()) children.push({ type: "paragraph", inlines: own });
    children.push(...await mapChildren(block, opts, opened));
    const grouped = groupLists(children);
    if (kind === "callout") return { type: "callout", icon: calloutIcon(block), children: grouped };
    return { type: "quote", children: grouped };
  }

  function calloutIcon(block) {
    const icon = block.querySelector(".notion-callout-icon, [class*='callout-icon']");
    if (!icon || closestBlock(icon) !== block) {
      const emoji = block.querySelector(".notion-emoji");
      if (emoji && closestBlock(emoji) === block && emoji.alt) return emoji.alt;
      return "";
    }
    const image = icon.querySelector("img");
    if (image && image.alt) return image.alt;
    return cleanText(icon.innerText || "").slice(0, 8);
  }

  function extractCode(block) {
    const langEl = block.querySelector(".notion-code-language, [class*='code-language']");
    let language = langEl ? cleanText(langEl.innerText) : "";
    if (!language) {
      const button = localButtons(block).find((item) => cleanText(item.innerText).length > 0 && cleanText(item.innerText).length < 40);
      if (button) language = cleanText(button.innerText);
    }
    if (/^plain text$/i.test(language)) language = "";
    const pre = Array.from(block.querySelectorAll("pre, code")).find((node) => closestBlock(node) === block);
    const source = pre || ownEditable(block);
    const text = source ? keepSpaces(source.innerText || source.textContent || "").replace(/\r\n/g, "\n").replace(/\n$/, "") : "";
    return { type: "code", language, text };
  }

  function cellInlines(cell) {
    const editable = cell.querySelector("[contenteditable]");
    if (editable) return extractInlines(editable, closestBlock(editable) || cell);
    return textInlines(cleanText(cell.innerText || ""));
  }

  const CELL_SELECTOR = ".notion-table-cell, .notion-table-view-cell, .notion-table-view-header-cell, td, th, [role='cell'], [role='columnheader']";

  function cellsOf(row) {
    const found = Array.from(row.querySelectorAll(CELL_SELECTOR)).filter((cell) => {
      const owner = cell.closest("tr, [role='row'], .notion-table-row, .notion-table-view-row, .notion-table-view-header-row");
      if (owner !== row) return false;
      // A <td> often wraps a .notion-table-cell; count only the outer one.
      const outer = cell.parentElement && cell.parentElement.closest(CELL_SELECTOR);
      return !(outer && row.contains(outer) && outer !== cell);
    });
    if (found.length) return found;
    // Rows without cell classes or roles: each direct child element is a cell.
    // (Inferred: real Notion simple-table rows did not match any cell selector.)
    const kids = Array.from(row.children).filter((el) => el.tagName !== "STYLE" && el.tagName !== "SCRIPT");
    return kids.length > 1 ? kids : [];
  }

  function rowLooksHeader(row) {
    const name = className(row);
    if (/header/i.test(name)) return true;
    return cellsOf(row).some((cell) => cell.tagName === "TH" || cell.getAttribute("role") === "columnheader");
  }

  function extractGrid(rows, forceHeader) {
    const usable = rows.filter((row) => cellsOf(row).length);
    if (!usable.length) return null;
    const header = forceHeader || rowLooksHeader(usable[0]);
    const headerCells = header ? cellsOf(usable[0]).map(cellInlines) : [];
    const bodyRows = (header ? usable.slice(1) : usable).map((row) => cellsOf(row).map(cellInlines));
    const cleaned = bodyRows.filter((row) => {
      const text = row.map((cell) => inlineText(cell)).join(" ").trim();
      return text && !/^\+?\s*(new|new page)$/i.test(text);
    });
    if (!headerCells.length && !cleaned.length) return null;
    return { type: "table", headers: headerCells, rows: cleaned };
  }

  function extractSimpleTable(block) {
    // Each table row is its own Notion block (it has its own data-block-id),
    // so a row belongs to this table when the nearest block *above* it is the table.
    const ownsRow = (row) => closestBlock(row) === block || closestBlock(row.parentElement) === block;
    const seen = new Set();
    const rows = Array.from(block.querySelectorAll("tr, .notion-table-row, [role='row']")).filter((row) => {
      if (!ownsRow(row)) return false;
      if (row.parentElement && row.parentElement.closest("tr, .notion-table-row, [role='row']") && block.contains(row.parentElement.closest("tr, .notion-table-row, [role='row']"))) return false;
      const id = row.dataset && row.dataset.blockId;
      if (id) {
        if (seen.has(id)) return false;
        seen.add(id);
      }
      return true;
    });
    const header = rows.length > 0 && (rowLooksHeader(rows[0]) || /header/i.test(className(block)) || Boolean(block.querySelector("[class*='column-header'], [data-column-header='true']")));
    const table = extractGrid(rows, header);
    if (table && table.rows.length + table.headers.length > 0) return table;
    return tableFallback(block);
  }

  function outermost(list) {
    return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
  }

  // Simple tables that the Notion-class path could not read. Try, in order:
  // any <table> rows, ARIA rows, Notion row blocks, a database-style view,
  // and finally the block's visible text, so no content is lost.
  function tableFallback(block) {
    const tries = [
      () => outermost(Array.from(block.querySelectorAll("tr"))),
      () => outermost(Array.from(block.querySelectorAll("[role='row']"))),
      () => outermost(Array.from(block.querySelectorAll(".notion-table-row, .notion-table_row-block, [class*='table_row'], [class*='table-row']"))),
    ];
    for (const attempt of tries) {
      const rows = attempt();
      if (rows.length) {
        const grid = extractGrid(rows, rowLooksHeader(rows[0]));
        if (grid && grid.rows.length + grid.headers.length > 0) return grid;
      }
    }
    const asDatabase = extractDatabaseInner(block);
    if (asDatabase) return asDatabase;
    return visibleTextFallback(block);
  }

  function visibleTextFallback(block) {
    const lines = String(block.innerText || block.textContent || "")
      .split(/\n+/)
      .map(cleanText)
      .filter(Boolean);
    if (!lines.length) return null;
    return lines.map((line) => ({ type: "paragraph", inlines: textInlines(line) }));
  }

  function groupTitle(group) {
    const label = group.querySelector(".notion-board-group-header, [class*='group-header'], [class*='board-header']");
    if (label) return cleanText(label.innerText);
    const first = cleanText(group.innerText || "").split("\n")[0];
    return first || "";
  }

  // Text of an element without its buttons (button properties such as
  // "Reposition" were printed in front of titles; inferred from the owner's PDF).
  function textWithoutButtons(el) {
    const copy = el.cloneNode(true);
    for (const node of copy.querySelectorAll("[role='button'], button")) node.remove();
    if (!el.isConnected || !el.ownerDocument.body) return copy.textContent || "";
    copy.style.cssText = "position:absolute;left:-99999px;top:0";
    el.ownerDocument.body.appendChild(copy);
    const text = copy.innerText || copy.textContent || "";
    copy.remove();
    return text;
  }

  function cardTitle(card) {
    const title = card.querySelector(".notion-board-card-title, .notion-gallery-card-title, [class*='card-title']");
    if (title) return cleanText(textWithoutButtons(title));
    const lines = String(textWithoutButtons(card)).split("\n").map((line) => cleanText(line)).filter(Boolean);
    return lines[0] || "";
  }

  function extractCards(view, mode) {
    const records = [];
    const propertyNames = [];
    const take = (card, group) => {
      if (!card || !isVisible(card)) return;
      const props = {};
      for (const node of card.querySelectorAll("[class*='property']")) {
        if (!card.contains(node)) continue;
        const labelEl = node.querySelector("[class*='label']");
        const label = labelEl ? cleanText(labelEl.innerText) : "";
        const value = cleanText(textWithoutButtons(node));
        if (!label || !value) continue;
        const cleaned = value.toLowerCase().startsWith(label.toLowerCase()) ? value.slice(label.length).trim() : value;
        props[label] = cleaned || value;
        if (!propertyNames.includes(label)) propertyNames.push(label);
      }
      records.push({ group, title: cardTitle(card), props });
    };
    if (mode === "board") {
      const groups = Array.from(view.querySelectorAll(".notion-board-group, [class*='board-group']")).filter(isVisible);
      for (const group of groups) {
        const name = groupTitle(group);
        const cards = group.querySelectorAll(".notion-board-card, .notion-collection-item, [class*='board-card']");
        for (const card of cards) {
          if (card.closest(".notion-board-group, [class*='board-group']") === group) take(card, name);
        }
      }
    }
    if (!records.length) {
      const cards = view.querySelectorAll(".notion-board-card, .notion-gallery-card, .notion-collection-item, .notion-calendar-event, .notion-list-item, [class*='gallery-card'], [class*='calendar-event'], [class*='list-item']");
      for (const card of cards) take(card, "");
    }
    if (!records.length) return null;
    const headers = [];
    if (records.some((record) => record.group)) headers.push(textInlines("Group"));
    headers.push(textInlines("Title"));
    for (const name of propertyNames) headers.push(textInlines(name));
    const rows = records.map((record) => {
      const row = [];
      if (records.some((item) => item.group)) row.push(textInlines(record.group));
      row.push(textInlines(record.title));
      for (const name of propertyNames) row.push(textInlines(record.props[name] || ""));
      return row;
    });
    return { type: "table", headers, rows };
  }

  // Total row count when Notion shows one (a "Count" calculation, or
  // aria-rowcount). Null when the page does not show it.
  function databaseTotal(block) {
    const grid = block.querySelector("[aria-rowcount]");
    if (grid) {
      const n = Number.parseInt(grid.getAttribute("aria-rowcount"), 10);
      if (Number.isFinite(n) && n > 1) return n - 1;
    }
    for (const el of block.querySelectorAll("[class*='calculation'], [class*='footer'], [class*='count']")) {
      const match = cleanText(el.innerText || el.textContent || "").match(/^(?:count|rows?)\s*([\d,]+)$/i);
      if (match) return Number(match[1].replace(/,/g, ""));
    }
    return null;
  }

  function databaseRowCount(block) {
    return block.querySelectorAll(".notion-table-view-row, .notion-collection-item, .notion-list-item, .notion-board-card, .notion-gallery-card, [class*='list-item'], [role='row']").length;
  }

  // Notion renders database rows lazily. Scroll the database into view and
  // give its rows a moment to appear before reading them.
  async function prepareDatabase(block) {
    if (databaseRowCount(block) > 0) return;
    try {
      block.scrollIntoView({ block: "start" });
    } catch {
      // No layout.
    }
    const started = Date.now();
    while (Date.now() - started < 3000 && databaseRowCount(block) === 0) await sleep(100);
  }

  // The database's name. Real Notion (owner's snapshot, 2026-10-09) puts it in
  // an editable textbox with placeholder "New database" at the top of the
  // block, outside the table view. Older guesses are kept as fallbacks.
  function databaseTitle(block) {
    const named = block.querySelector("[placeholder='New database'], [placeholder='Untitled database'], [placeholder='Untitled']");
    let el = named;
    if (!el) {
      el = Array.from(block.querySelectorAll("[contenteditable='true']")).find((node) => {
        return !node.closest(".notion-table-view, .notion-board-view, .notion-gallery-view, .notion-list-view, .notion-calendar-view, .notion-timeline-view, .notion-collection-item, [role='tablist']");
      }) || block.querySelector(".notion-collection-view-header, [class*='collection-title'], [class*='collection_view-title']");
    }
    return el ? cleanText(el.innerText || el.textContent || "").split("\n")[0] : "";
  }

  function markDatabase(table, block) {
    if (!table) return table;
    return { ...table, database: true, total: databaseTotal(block), dbTitle: databaseTitle(block) };
  }

  function extractDatabase(block) {
    return markDatabase(extractDatabaseInner(block), block);
  }

  function extractDatabaseInner(block) {
    const views = Array.from(block.querySelectorAll(".notion-table-view, .notion-board-view, .notion-gallery-view, .notion-calendar-view, .notion-list-view, .notion-timeline-view"));
    const visible = views.filter(isVisible);
    const view = visible[0] || views[0] || block;
    const name = className(view);
    if (name.includes("notion-table-view") || view.querySelector(".notion-table-view-header-cell, .notion-table-view-cell")) {
      const header = view.querySelector(".notion-table-view-header-row");
      const body = Array.from(view.querySelectorAll(".notion-table-view-row, .notion-collection-item")).filter((row) => row !== header && !(header && header.contains(row)));
      const gridRows = [];
      if (header) gridRows.push(header);
      // A row can match twice (the .notion-collection-item wrapper and its inner
      // .notion-table-view-row), and Notion can render the same record twice.
      // Keep each row element once and each record id once.
      const seenRows = new Set();
      const seenIds = new Set();
      for (const row of body) {
        const inner = row.querySelector(".notion-table-view-row");
        const target = inner && inner !== row ? inner : row;
        if (seenRows.has(target)) continue;
        seenRows.add(target);
        const holder = target.closest("[data-block-id]");
        const id = holder && view.contains(holder) && holder !== block ? holder.dataset.blockId : "";
        if (id) {
          if (seenIds.has(id)) continue;
          seenIds.add(id);
        }
        gridRows.push(target);
      }
      const table = extractGrid(gridRows, Boolean(header));
      if (table && (table.headers.length || table.rows.length)) return table;
    }
    let mode = "cards";
    if (name.includes("board")) mode = "board";
    const cards = extractCards(view, mode);
    if (cards) return cards;
    return null;
  }

  function findImage(block) {
    return Array.from(block.querySelectorAll("img")).find((img) => {
      return closestBlock(img) === block && !hasClass(img, "notion-emoji") && !img.closest(".notion-callout-icon");
    }) || null;
  }

  function findCaption(block, image) {
    const caption = block.querySelector(".notion-image-caption, figcaption, [class*='caption']");
    if (caption && closestBlock(caption) === block && (!image || !image.contains(caption))) return caption;
    const edits = Array.from(block.querySelectorAll("[contenteditable]")).filter((edit) => closestBlock(edit) === block);
    return edits[0] || null;
  }

  async function waitImage(img) {
    if (img.complete && img.naturalWidth > 0) return true;
    await new Promise((resolve) => {
      const done = () => resolve();
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      setTimeout(done, 1200);
    });
    return Boolean(img.complete && img.naturalWidth > 0);
  }

  function drawImage(source, width, height, doc) {
    const canvas = doc.createElement("canvas");
    const maxW = 1200;
    const maxH = 1600;
    const scale = Math.min(1, maxW / width, maxH / height);
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  async function imageToDataUrl(img) {
    try {
      return drawImage(img, img.naturalWidth, img.naturalHeight, img.ownerDocument);
    } catch {
      // The canvas is tainted. Try a fetch that can be drawn.
    }
    try {
      const response = await fetch(img.currentSrc || img.src);
      if (!response.ok) return null;
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      try {
        return drawImage(bitmap, bitmap.width, bitmap.height, img.ownerDocument);
      } finally {
        if (bitmap.close) bitmap.close();
      }
    } catch {
      return null;
    }
  }

  async function extractImage(block) {
    const img = findImage(block);
    if (!img) return { type: "placeholder", text: "Image (not loaded)" };
    try {
      img.scrollIntoView({ block: "nearest", inline: "nearest" });
    } catch {
      // Some documents have no layout scroller.
    }
    const loaded = await waitImage(img);
    if (!loaded) return { type: "placeholder", text: "Image (not loaded)" };
    const captionEl = findCaption(block, img);
    const caption = captionEl ? extractInlines(captionEl, block) : [];
    const dataUrl = await imageToDataUrl(img);
    if (!dataUrl) return { type: "placeholder", text: "Image (could not be embedded)" };
    return {
      type: "image",
      dataUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
      alt: img.alt || "",
      caption,
    };
  }

  function extractEquation(block) {
    const annotation = block.querySelector("annotation");
    const katex = block.querySelector(".katex");
    const text = cleanText((annotation && annotation.textContent) || (katex && katex.getAttribute("aria-label")) || block.getAttribute("aria-label") || block.innerText || "");
    return { type: "equation", text };
  }

  function extractToc(block) {
    const items = [];
    for (const anchor of block.querySelectorAll("a")) {
      if (closestBlock(anchor) !== block) continue;
      const text = cleanText(anchor.innerText || "");
      if (!text) continue;
      items.push({
        inlines: [{ text, href: absUrl(anchor.getAttribute("href"), block.ownerDocument) }],
        checked: null,
        children: [],
      });
    }
    if (!items.length) return null;
    return { type: "list", ordered: false, todo: false, items };
  }

  async function extractColumns(block, opts, opened) {
    let columns = childBlocks(block).filter((el) => blockKind(el) === "column");
    if (!columns.length) columns = childBlocks(block);
    const view = viewOf(block);
    if (view && view.getComputedStyle(block).direction === "rtl") columns.reverse();
    const out = [];
    for (const column of columns) out.push(...await mapChildren(column, opts, opened));
    return out;
  }

  async function extractSynced(block, opts, opened) {
    const kids = await mapChildren(block, opts, opened);
    if (kids.length) return kids;
    if (!isVisible(block)) return null;
    return { type: "placeholder", text: "Synced block (content not loaded)" };
  }

  function placeholderFor(kind, block) {
    if (!isVisible(block)) return null;
    if (kind === "video") return { type: "placeholder", text: "Video" };
    if (kind === "form") return { type: "placeholder", text: "Form" };
    if (kind === "audio") return { type: "placeholder", text: "Audio" };
    if (kind === "file") {
      const name = cleanText(block.innerText || "").split("\n")[0];
      return { type: "placeholder", text: name && name.length < 80 ? `File: ${name}` : "File" };
    }
    if (kind === "embed" || block.querySelector("iframe, video")) return { type: "placeholder", text: "Embed" };
    return null;
  }

  async function extractUnknown(block, opts, opened) {
    if (!isVisible(block)) return null;
    const embedded = placeholderFor(block.querySelector("iframe, video") ? "embed" : "", block);
    if (embedded && block.querySelector("iframe, video")) return embedded;
    const kids = await mapChildren(block, opts, opened);
    const inlines = extractInlines(ownEditable(block), block);
    const out = [];
    if (inlineText(inlines).trim()) out.push({ type: "paragraph", inlines });
    out.push(...kids);
    if (!out.length && childBlocks(block).length === 0) return visibleTextFallback(block);
    return out.length ? out : null;
  }

  async function extractBlock(block, opts, opened) {
    if (!block || !isVisible(block)) return null;
    if (widenedRoots.has(block)) {
      await prepareDatabase(block);
      const table = extractDatabase(block);
      if (table) return { ...table, dbTitle: "" };
      return { type: "placeholder", text: "This database's rows could not be read." };
    }
    const kind = blockKind(block);
    switch (kind) {
      case "skip":
        return null;
      case "paragraph": {
        const inlines = extractInlines(ownEditable(block), block);
        const kids = await mapChildren(block, opts, opened);
        if (!inlineText(inlines).trim() && kids.length === 0) return null;
        if (kids.length) {
          const out = [];
          if (inlineText(inlines).trim()) out.push({ type: "paragraph", inlines });
          out.push(...kids);
          return out;
        }
        return { type: "paragraph", inlines };
      }
      case "h1":
        return extractHeading(block, 1, opts, opened);
      case "h2":
        return extractHeading(block, 2, opts, opened);
      case "h3":
        return extractHeading(block, 3, opts, opened);
      case "bullet":
      case "numbered":
      case "todo": {
        const inlines = extractInlines(ownEditable(block), block);
        const children = groupLists(await mapChildren(block, opts, opened));
        return {
          type: kind,
          inlines,
          checked: kind === "todo" ? todoChecked(block) : null,
          children,
        };
      }
      case "toggle":
        return extractToggle(block, opts, opened);
      case "callout":
        return extractContainer(block, "callout", opts, opened);
      case "quote":
        return extractContainer(block, "quote", opts, opened);
      case "code":
        return extractCode(block);
      case "simple-table":
        return extractSimpleTable(block);
      case "image":
        return extractImage(block);
      case "bookmark":
      case "alias":
      case "child-page":
        return extractLinkCard(block);
      case "divider":
        return { type: "divider" };
      case "equation":
        return extractEquation(block);
      case "columns":
        return extractColumns(block, opts, opened);
      case "column":
        return mapChildren(block, opts, opened);
      case "database": {
        // A child database on a page shows only as a link; the export loads it separately.
        if (className(block).includes("notion-collection_view_page-block") && !block.querySelector(".notion-table-view, .notion-board-view, .notion-gallery-view, .notion-list-view, .notion-calendar-view, .notion-timeline-view")) {
          const card = extractLinkCard(block);
          if (card.type === "linkCard") return { type: "childDatabase", title: card.title.replace(/^\W+/, "") || "Database", url: card.url || (block.dataset.blockId ? `https://www.notion.so/${block.dataset.blockId.replace(/-/g, "")}` : "") };
          return card;
        }
        await prepareDatabase(block);
        return extractDatabase(block) || (isVisible(block) ? visibleTextFallback(block) : null);
      }
      case "synced":
        return extractSynced(block, opts, opened);
      case "toc":
        return extractToc(block);
      case "video":
      case "audio":
      case "file":
      case "form":
      case "embed":
        return placeholderFor(kind, block);
      default:
        return extractUnknown(block, opts, opened);
    }
  }

  function blockCount(doc) {
    return doc.querySelectorAll("[data-block-id]").length;
  }

  // Wait until Notion stops mounting blocks (count and height unchanged), up to maxMs.
  async function waitForMount(doc, scroller, maxMs) {
    const started = Date.now();
    let count = blockCount(doc);
    let height = scroller.scrollHeight;
    let quiet = 0;
    while (Date.now() - started < maxMs) {
      await sleep(80);
      const nextCount = blockCount(doc);
      const nextHeight = scroller.scrollHeight;
      if (nextCount === count && nextHeight === height) {
        quiet += 1;
        if (quiet >= 2) return;
      } else {
        quiet = 0;
        count = nextCount;
        height = nextHeight;
      }
    }
  }

  // Notion mounts blocks only near the visible area of a long page. Scroll
  // top to bottom in steps, letting each part mount, until the page stops
  // growing (cap: budgetMs). The extraction pass then reads every part.
  async function warmScroller(scroller, budgetMs = 15000) {
    if (!scroller) return;
    const doc = scroller.ownerDocument;
    const started = Date.now();
    const max = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = 0;
    await waitForMount(doc, scroller, 600);
    let stableAtBottom = 0;
    while (Date.now() - started < budgetMs) {
      const previous = scroller.scrollTop;
      scroller.scrollTop = Math.min(max(), previous + Math.max(320, scroller.clientHeight * 0.8));
      await waitForMount(doc, scroller, 700);
      if (scroller.scrollTop >= max() - 2) {
        const before = scroller.scrollHeight;
        await waitForMount(doc, scroller, 700);
        if (scroller.scrollHeight === before) stableAtBottom += 1;
        if (stableAtBottom >= 2) break;
      }
    }
    scroller.scrollTop = 0;
    await waitForMount(doc, scroller, 600);
  }

  async function extractFromDocument(doc, options) {
    const opts = {
      timeoutMs: 15000,
      settleMs: 120,
      pollMs: 80,
      scrollPass: true,
      expandToggles: true,
      ...(options || {}),
    };
    await waitForMain(doc, opts);
    const scroller = findScroller(doc);
    const saved = saveScroll(scroller);
    const opened = [];
    try {
      // Read the page facts while the top of the page is mounted: Notion
      // unmounts the top of a long page once it is scrolled to the bottom,
      // which dropped "Workout Plan - Dallin's" from the child pages (v0.3.4).
      const facts = { title: findTitle(doc), icon: findPageIcon(doc), font: pageFont(doc) };
      const childPages = [];
      const childSeen = new Set();
      const collectChildren = () => {
        for (const child of findChildPages(doc)) {
          if (childSeen.has(child.url)) continue;
          childSeen.add(child.url);
          childPages.push(child);
        }
      };
      collectChildren();
      if (opts.scrollPass) await warmScroller(scroller);
      const pieces = [];
      const seen = new Set();
      const steps = opts.scrollPass ? 200 : 1;
      const passStarted = Date.now();
      for (let step = 0; step < steps; step += 1) {
        for (const el of findTopBlocks(doc)) {
          const id = el.dataset ? el.dataset.blockId : "";
          if (id && seen.has(id)) continue;
          if (id) seen.add(id);
          // Remember where the block sits on the whole page, so blocks read
          // at different scroll positions come out in page order.
          const y = scroller && scroller.getBoundingClientRect
            ? el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
            : pieces.length;
          pieces.push({ y, order: pieces.length, items: asList(await extractBlock(el, opts, opened)) });
        }
        collectChildren();
        if (!opts.scrollPass || !scroller) break;
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (Date.now() - passStarted > 60000) break;
        if (scroller.scrollTop >= max - 2) {
          // At the bottom of what is mounted so far. Notion may still be adding
          // the rest of the page (Nutrition Standards stopped at "Step 2" in
          // v0.3.4), so wait for the page to grow before finishing.
          let grew = false;
          for (let tries = 0; tries < 3 && !grew; tries += 1) {
            await waitForMount(doc, scroller, 1000);
            grew = scroller.scrollHeight - scroller.clientHeight > max + 2;
          }
          if (!grew) break;
        }
        const previous = scroller.scrollTop;
        // Overlapping steps, and time for Notion to mount the next part.
        scroller.scrollTop = Math.min(max, previous + Math.max(280, scroller.clientHeight * 0.6));
        await waitForMount(doc, scroller, 700);
        if (scroller.scrollTop === previous) break;
      }
      pieces.sort((left, right) => (left.y - right.y) || (left.order - right.order));
      const blocks = groupLists(pieces.flatMap((piece) => piece.items));
      const title = facts.title || findTitle(doc);
      if (!title && blocks.length === 0) {
        throw new Error("Could not read this page. Open a Notion page and try again.");
      }
      let url = "";
      try {
        url = doc.location ? doc.location.href : "";
      } catch {
        url = "";
      }
      // Child pages in page order (by where their link sits among the blocks).
      const order = new Map(childPages.map((child, index) => [child.url, index]));
      const linkOrder = [];
      for (const block of allBlocksOf(blocks)) {
        if (block.type === "linkCard" && order.has(block.url) && !linkOrder.includes(block.url)) linkOrder.push(block.url);
      }
      const sortedChildren = [...childPages].sort((a, b) => {
        const ia = linkOrder.indexOf(a.url);
        const ib = linkOrder.indexOf(b.url);
        return (ia < 0 ? 1e6 + order.get(a.url) : ia) - (ib < 0 ? 1e6 + order.get(b.url) : ib);
      });
      return { title: title || "Untitled", url, blocks, icon: facts.icon || findPageIcon(doc), font: facts.font, childPages: sortedChildren };
    } finally {
      for (const block of opened.reverse()) {
        if (isToggleOpen(block)) await clickToggle(block);
      }
      restoreScroll(saved);
    }
  }

  function allBlocksOf(blocks, out = []) {
    for (const block of blocks || []) {
      if (!block) continue;
      out.push(block);
      allBlocksOf(block.children, out);
      for (const item of block.items || []) allBlocksOf(item.children, out);
    }
    return out;
  }

  async function preview() {
    const title = findTitle(document);
    let childCount = 0;
    try {
      childCount = findChildPages(document).length;
    } catch {
      childCount = 0;
    }
    return { ok: true, title: title || "Untitled", childCount };
  }

  // Debug snapshot: the page content root only, with scripts, styles, and
  // event attributes removed. Nothing else from the Notion app is included.
  function snapshotHtml(doc) {
    const root = findContentRoot(doc);
    if (!root) return "";
    const copy = root.cloneNode(true);
    for (const node of copy.querySelectorAll("script, style, noscript, iframe")) node.remove();
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      for (const attr of Array.from(node.attributes)) {
        if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
      }
    }
    const title = findTitle(doc);
    const icon = findPageIcon(doc);
    const base = (doc.location && doc.location.origin) || "https://www.notion.so";
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${base}/"><title>${title.replace(/</g, "&lt;")} | Notion</title></head><body>\n<!-- Notion Export debug snapshot. Icon: ${icon.replace(/-->/g, "")} -->\n<h1>${title.replace(/</g, "&lt;")}</h1>\n${copy.outerHTML}\n</body></html>`;
  }

  globalThis.NotionExportExtract = { extractFromDocument, snapshotHtml, findChildPages };

  if (globalThis.chrome && chrome.runtime && chrome.runtime.onMessage && !globalThis.__notionExportListener) {
    globalThis.__notionExportListener = true;
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || !["extract", "preview", "snapshot", "ready"].includes(message.type)) return undefined;
      const run = message.type === "ready"
        ? Promise.resolve({ ok: true, ready: Boolean(findContentRoot(document)) && !visibleLoader(document), visibility: document.visibilityState, url: location.href })
        : message.type === "snapshot"
        ? Promise.resolve({ ok: true, html: snapshotHtml(document) })
        : message.type === "preview"
        ? preview()
        : extractFromDocument(document).then((model) => {
          globalThis.__notionExportExtractCount = (globalThis.__notionExportExtractCount || 0) + 1;
          return { ok: true, model };
        });
      run.then(sendResponse).catch((error) => {
        sendResponse({ ok: false, error: error && error.message ? error.message : "Could not read this page." });
      });
      return true;
    });
  }
})();

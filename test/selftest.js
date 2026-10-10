import { buildDocx } from "../lib/docx.js";
import { renderCombinedDocument, renderPrintDocument } from "../lib/html.js";
import { collectPages, combineForWord, depthLimit, resolveChildDatabases } from "../lib/children.js";
import { createChildLoader } from "../lib/child-loader.js";
import { capDatabases, capModel } from "../lib/database.js";
import { loadFixturePage } from "./stub-loader.js";
import { normalizePrefs, normalizeToggles } from "../lib/prefs.js";
import { datedFilename, sanitizeFilename } from "../lib/text.js";
import { isNotionUrl } from "../lib/url.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const resultEl = document.getElementById("result");
const failures = [];
let finished = false;

let checksRun = 0;
function check(name, condition, detail) {
  checksRun += 1;
  if (!condition) failures.push({ name, detail: detail == null ? "" : String(detail) });
}

function finish(extra) {
  if (finished) return;
  finished = true;
  const payload = {
    ok: failures.length === 0 && !(extra && extra.length),
    id: chrome.runtime && chrome.runtime.id,
    checks: checksRun,
    failures: failures.concat(extra || []),
  };
  resultEl.textContent = JSON.stringify(payload);
  resultEl.dataset.done = "1";
  resultEl.dataset.ok = payload.ok ? "1" : "0";
}

window.addEventListener("error", (event) => {
  finish([{ name: "uncaught", detail: event.message || "error" }]);
});

function mount(html) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "fixture");
  document.body.appendChild(iframe);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("fixture did not load")), 5000);
    iframe.onload = () => {
      clearTimeout(timer);
      resolve(iframe);
    };
    iframe.srcdoc = html;
  });
}

function fixtureHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="https://www.notion.so/"><title>Fixture Page | Notion</title></head><body>
    <div class="notion-collection-item"><div class="notion-page-content"><div data-block-id="decoy">SHOULD_NOT_BE_ROOT</div></div></div>
    <div class="notion-scroller" style="height:100px;overflow:auto"><div style="height:2400px">
      <h1>Fixture Page</h1>
      <div class="notion-page-content">
        <div class="notion-header-block" data-block-id="h1"><div contenteditable="true">Section one</div></div>
        <div class="notion-sub_header-block" data-block-id="h2"><div contenteditable="true">Section two</div></div>
        <div class="notion-sub_sub_header-block" data-block-id="h3"><div contenteditable="true">Section three</div></div>
        <div class="notion-text-block" data-block-id="body"><div contenteditable="true">Body paragraph</div></div>
        <div class="notion-text-block" data-block-id="fmt"><div contenteditable="true">Start <strong>Bold</strong> <em>Italic</em> <u>Under</u> <s>Strike</s> <code>code</code> <a href="https://example.com/a">Link</a><span class="notion-comment">COMMENT_SECRET</span></div></div>
        <div class="notion-bulleted_list-block" data-block-id="b1"><div contenteditable="true">Bullet one</div></div>
        <div class="notion-bulleted_list-block" data-block-id="b2"><div contenteditable="true">Bullet two</div></div>
        <div class="notion-numbered_list-block" data-block-id="n1"><div contenteditable="true">Number one</div></div>
        <div class="notion-to_do-block" data-block-id="todo-1"><div role="checkbox" aria-checked="true"></div><div contenteditable="true">Done item</div></div>
        <div class="notion-to_do-block" data-block-id="todo-2"><div role="checkbox" aria-checked="false"></div><div contenteditable="true">Open item</div></div>
        <div class="notion-callout-block" data-block-id="call"><div contenteditable="true">Watch this</div></div>
        <div class="notion-quote-block" data-block-id="quote"><div contenteditable="true">A quote</div></div>
        <div class="notion-code-block" data-block-id="code"><div class="notion-code-language">JavaScript</div><pre><code>const n = 1;</code></pre></div>
        <div class="notion-image-block" data-block-id="img"><img alt="dot" src="${PNG}"><figcaption>Dot caption</figcaption></div>
        <div class="notion-table-block" data-block-id="table"><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></div>
        <div class="notion-collection_view-block" data-block-id="db"><div class="notion-table-view">
          <div class="notion-table-view-header-row" role="row"><div class="notion-table-view-header-cell" role="columnheader">Name</div><div class="notion-table-view-header-cell" role="columnheader">Status</div></div>
          <div class="notion-table-view-row" role="row"><div class="notion-table-view-cell" role="cell"><div contenteditable="true">Alpha</div></div><div class="notion-table-view-cell" role="cell"><div contenteditable="true">Open</div></div><span>ROW_SECRET</span></div>
        </div></div>
        <div class="notion-collection_view-block" data-block-id="hidden-view">
          <div class="notion-table-view" style="display:none"><div class="notion-table-view-row" role="row"><div class="notion-table-view-cell" role="cell">HIDDEN_VIEW_SECRET</div></div></div>
          <div class="notion-gallery-view"><div class="notion-gallery-card"><div class="notion-gallery-card-title">Visible card</div></div></div>
        </div>
        <div class="notion-page-block" data-block-id="child-1"><a href="https://www.notion.so/child-page">Child title</a><div class="notion-page-content"><div class="notion-text-block" data-block-id="child-body"><div contenteditable="true">CHILD_SECRET</div></div></div></div>
        <div class="notion-column_list-block" data-block-id="cols">
          <div class="notion-column-block" data-block-id="col-l"><div class="notion-text-block" data-block-id="left"><div contenteditable="true">LEFT_COL</div></div></div>
          <div class="notion-column-block" data-block-id="col-r"><div class="notion-text-block" data-block-id="right"><div contenteditable="true">RIGHT_COL</div></div></div>
        </div>
        <div class="notion-equation-block" data-block-id="eq"><span class="katex"><annotation>E=mc^2</annotation></span></div>
        <div class="notion-embed-block" data-block-id="embed"><iframe src="https://example.com/embed"></iframe></div>
        <div class="notion-video-block" data-block-id="video"></div>
        <div class="notion-divider-block" data-block-id="divider"></div>
        <div class="notion-transclusion_reference-block" data-block-id="sync"></div>
        <div class="notion-toggle-block" data-block-id="toggle-1">
          <div contenteditable="true">Details</div>
          <div role="button" aria-expanded="false">Open</div>
          <div class="notion-text-block" data-block-id="toggle-child" hidden><div contenteditable="true">TOGGLE_SECRET</div></div>
        </div>
      </div>
    </div></div>
  </body></html>`;
}

function wireToggle(doc) {
  const block = doc.querySelector(".notion-toggle-block");
  const button = block.querySelector("[role='button']");
  const secret = block.querySelector("[data-block-id='toggle-child']");
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", open ? "false" : "true");
    if (open) secret.setAttribute("hidden", "");
    else secret.removeAttribute("hidden");
  });
}

function flatText(value) {
  return JSON.stringify(value).replace(/data:image\/[^"]+/g, "data:image");
}

function walk(blocks, visit) {
  for (const block of blocks || []) {
    visit(block);
    if (block.children) walk(block.children, visit);
    if (block.items) {
      for (const item of block.items) walk(item.children, visit);
    }
  }
}

function checkUrls() {
  const cases = [
    ["https://www.notion.so/page", true],
    ["https://notion.so/page", true],
    ["https://foo.notion.site/page", true],
    ["https://a.b.notion.site/x", true],
    ["https://app.notion.com/p/riversideauthor/Fire-Blocking-Basics-3f09edbe4552819bb7f4f1d245946c50", true],
    ["https://www.notion.com/p/page", true],
    ["https://notion.com/p/page", true],
    ["https://notion.site/page", false],
    ["http://www.notion.so/page", false],
    ["http://app.notion.com/p/page", false],
    ["https://evilnotion.so/", false],
    ["https://www.notion.so.evil.com/", false],
    ["https://notion.so.evil.com/", false],
    ["https://notnotion.site/", false],
    ["https://evilnotion.com/", false],
    ["https://notion.com.evil.com/", false],
    ["", false],
  ];
  for (const [url, expected] of cases) {
    check(`url ${url || "(empty)"}`, isNotionUrl(url) === expected, isNotionUrl(url));
  }
}

function checkPrefs() {
  const low = normalizePrefs({ marginInches: 0.2, pageNumbers: 1, pageSize: "nope" });
  check("margin floor", low.marginInches === 0.4, low.marginInches);
  check("page size fallback", low.pageSize === "letter");
  check("page numbers only true", low.pageNumbers === false);
  const high = normalizePrefs({ marginInches: 2, pageSize: "a4", pageNumbers: true });
  check("margin ceiling", high.marginInches === 1);
  check("a4 kept", high.pageSize === "a4");
  check("page numbers on", high.pageNumbers === true);
  check("ask where to save defaults on", normalizePrefs({}).askWhereToSave === true);
  check("ask where to save can be off", normalizePrefs({ askWhereToSave: false }).askWhereToSave === false);
  const toggles = normalizeToggles({ pdf: false, word: false });
  check("one format stays on", toggles.pdf === true && toggles.word === false);
  check("filename strips", sanitizeFilename("My: Page") === "My Page");
  check("filename reserved", sanitizeFilename("CON") === "CON page");
  check("filename empty", sanitizeFilename("   ") === "Untitled");
  check("filename length", sanitizeFilename("a".repeat(100)).length === 80);
  check("filename has date", datedFilename("My: Page", new Date(2026, 9, 9)) === "My Page 2026-10-09");
  check("wide tables default shrink", normalizePrefs({}).wideTables === "shrink");
  check("wide tables shrink kept", normalizePrefs({ wideTables: "shrink" }).wideTables === "shrink");
  check("wide tables bad value", normalizePrefs({ wideTables: "huge" }).wideTables === "shrink");
}

async function checkExtract() {
  const iframe = await mount(fixtureHtml());
  const doc = iframe.contentDocument;
  wireToggle(doc);
  const scroller = doc.querySelector(".notion-scroller");
  scroller.scrollTop = 55;
  const collapsed = await globalThis.NotionExportExtract.extractFromDocument(doc, {
    timeoutMs: 3000,
    settleMs: 0,
    pollMs: 20,
    scrollPass: true,
    expandToggles: false,
  });
  check("scroll restored", scroller.scrollTop === 55, scroller.scrollTop);
  check("title", collapsed.title === "Fixture Page", collapsed.title);
  const collapsedText = flatText(collapsed);
  check("no root decoy", !collapsedText.includes("SHOULD_NOT_BE_ROOT"));
  check("no comment", !collapsedText.includes("COMMENT_SECRET"));
  check("no child body", !collapsedText.includes("CHILD_SECRET"));
  check("no row secret", !collapsedText.includes("ROW_SECRET"));
  check("no hidden view", !collapsedText.includes("HIDDEN_VIEW_SECRET"));
  check("collapsed marker data", collapsedText.includes("Details") && !collapsedText.includes("TOGGLE_SECRET"));
  check("section one", collapsedText.includes("Section one"));
  check("section two", collapsedText.includes("Section two"));
  check("body", collapsedText.includes("Body paragraph"));
  check("columns order", collapsedText.indexOf("LEFT_COL") !== -1 && collapsedText.indexOf("LEFT_COL") < collapsedText.indexOf("RIGHT_COL"));
  check("visible card", collapsedText.includes("Visible card"));
  check("child title", collapsedText.includes("Child title"));
  check("equation", collapsedText.includes("E=mc^2"));
  check("embed placeholder", collapsedText.includes("Embed"));
  check("video placeholder", collapsedText.includes("Video"));
  check("synced placeholder", collapsedText.includes("Synced block (content not loaded)"));

  const headings = [];
  const lists = [];
  const found = {};
  walk(collapsed.blocks, (block) => {
    found[block.type] = true;
    if (block.type === "heading") headings.push(block.level);
    if (block.type === "list") lists.push(block);
    if (block.type === "paragraph" && flatText(block.inlines).includes("Bold")) {
      found.marks = true;
      const marks = block.inlines || [];
      check("bold", marks.some((run) => run.bold && run.text.includes("Bold")));
      check("italic", marks.some((run) => run.italic && run.text.includes("Italic")));
      check("underline", marks.some((run) => run.underline && run.text.includes("Under")));
      check("strike", marks.some((run) => run.strike && run.text.includes("Strike")));
      check("inline code", marks.some((run) => run.code && run.text.includes("code")));
      check("link", marks.some((run) => run.href && run.href.includes("https://example.com/a") && run.text.includes("Link")));
    }
    if (block.type === "code") {
      check("code language", block.language === "JavaScript", block.language);
      check("code text", (block.text || "").includes("const n = 1"));
    }
    if (block.type === "image") {
      check("image data", String(block.dataUrl || "").startsWith("data:image/png"));
      check("caption", flatText(block.caption).includes("Dot caption"));
    }
    if (block.type === "table" && (block.headers || []).length && flatText(block.headers).includes("Name")) {
      found.database = true;
      check("database header", flatText(block.headers).includes("Status"));
      check("database row", flatText(block.rows).includes("Alpha") && flatText(block.rows).includes("Open"));
    }
    if (block.type === "table" && flatText(block.headers || []).includes("\"A\"")) {
      found.simpleTable = true;
      check("simple table", flatText(block.rows).includes("1") && flatText(block.rows).includes("2"));
    }
    if (block.type === "callout") check("callout", flatText(block).includes("Watch this"));
    if (block.type === "quote") check("quote", flatText(block).includes("A quote"));
    if (block.type === "toggle") check("toggle collapsed", block.collapsed === true, block.collapsed);
    if (block.type === "linkCard") check("child link", block.title === "Child title" && String(block.url || "").includes("child-page"), flatText(block));
  });
  check("heading levels", headings.join(",") === "1,2,3", headings.join(","));
  for (const kind of ["callout", "quote", "code", "image", "divider", "toggle", "linkCard", "marks", "database", "simpleTable"]) {
    check(`found ${kind}`, Boolean(found[kind]), Object.keys(found).join(","));
  }
  const bullets = lists.find((list) => !list.ordered && !list.todo);
  const numbers = lists.find((list) => list.ordered);
  const todos = lists.find((list) => list.todo);
  check("bullets", bullets && bullets.items.length === 2, bullets && bullets.items.length);
  check("numbers", numbers && numbers.items.length === 1);
  check("todos", todos && todos.items.length === 2 && todos.items[0].checked === true && todos.items[1].checked === false, flatText(todos));

  const button = doc.querySelector(".notion-toggle-block [role='button']");
  const expanded = await globalThis.NotionExportExtract.extractFromDocument(doc, {
    timeoutMs: 3000,
    settleMs: 0,
    pollMs: 20,
    scrollPass: false,
    expandToggles: true,
  });
  const expandedText = flatText(expanded);
  check("toggle expanded", expandedText.includes("TOGGLE_SECRET"));
  check("toggle restored", button.getAttribute("aria-expanded") === "false", button.getAttribute("aria-expanded"));
  check("toggle child hidden again", doc.querySelector("[data-block-id='toggle-child']").hasAttribute("hidden"));
  return collapsed;
}

async function checkLoading() {
  const iframe = await mount(`<!DOCTYPE html><html><head><title>Loading | Notion</title></head><body><div class="notion-loading-spinner" style="display:block"></div></body></html>`);
  let message = "";
  try {
    await globalThis.NotionExportExtract.extractFromDocument(iframe.contentDocument, {
      timeoutMs: 200,
      settleMs: 0,
      pollMs: 20,
      scrollPass: false,
      expandToggles: false,
    });
  } catch (error) {
    message = error.message || "";
  }
  check("still loading", message.includes("still loading"), message);
}

async function checkHtml() {
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const prefs = { pageSize: "letter", marginInches: 0.6, pageNumbers: false };
  const html = renderPrintDocument({
    title: "Sample",
    blocks: [
      { type: "heading", level: 1, inlines: [{ text: "H1 keep" }] },
      { type: "paragraph", inlines: [{ text: "Short para" }] },
      { type: "paragraph", inlines: [{ text: "x".repeat(2000) }] },
      { type: "heading", level: 1, inlines: [{ text: "Second H1" }] },
      { type: "paragraph", inlines: [{ text: "After second" }] },
    ],
  }, prefs, css);
  check("letter margin", html.includes("margin: 0.60in"));
  check("letter size", html.includes("size: letter"));
  check("orphans", html.includes("orphans: 3") && html.includes("widows: 3"));
  check("keep heading wrapper", html.includes("keep-heading") && html.includes("H1 keep") && html.includes("Short para"));
  check("short class", html.includes('class="short"'));
  check("long paragraph can split", html.includes(`>${"x".repeat(2000)}<`) && !html.includes(`class="short">${"x".repeat(40)}`));
  // Only child-page sections (v0.3.0) force a new page.
  const forced = html.replace(/\.child-page\s*\{[^}]*\}/g, "");
  check("no forced page break", !/break-before:\s*page|page-break-before:\s*always/.test(forced) && !html.includes('class="child-page'));
  check("page numbers off", !html.includes("@bottom-center"));
  const numbered = renderPrintDocument({
    title: "A4 sample",
    blocks: [{ type: "paragraph", inlines: [{ text: "Page" }] }],
  }, { pageSize: "a4", marginInches: 0.4, pageNumbers: true }, css);
  check("a4 size", numbered.includes("size: A4"));
  check("narrow margin", numbered.includes("margin: 0.40in"));
  check("page numbers on", numbered.includes("@bottom-center") && numbered.includes("counter(page)"));
}

function latin1(bytes) {
  let text = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    text += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return text;
}

async function checkDocx() {
  const prefs = { pageSize: "letter", marginInches: 0.6, pageNumbers: false };
  const bytes = await buildDocx({
    title: "Doc title",
    blocks: [
      { type: "heading", level: 1, inlines: [{ text: "Kept heading" }] },
      { type: "paragraph", inlines: [{ text: "Short paragraph" }] },
      {
        type: "table",
        headers: [[{ text: "Name" }], [{ text: "Status" }]],
        rows: [[[{ text: "Alpha" }], [{ text: "Open" }]]],
      },
      {
        type: "image",
        dataUrl: PNG,
        width: 5000,
        height: 100,
        alt: "wide",
        caption: [{ text: "cap" }],
      },
      {
        type: "list",
        ordered: true,
        items: [
          { inlines: [{ text: "One" }], children: [] },
          {
            inlines: [{ text: "Two" }],
            children: [{
              type: "list",
              ordered: true,
              items: [{ inlines: [{ text: "Two A" }], children: [] }],
            }],
          },
          { inlines: [{ text: "Three" }], children: [] },
        ],
      },
    ],
  }, prefs);
  check("docx bytes", bytes && bytes[0] === 0x50 && bytes[1] === 0x4b, bytes && bytes.length);
  const xml = latin1(bytes);
  check("keepNext", xml.includes("<w:keepNext/>"));
  check("keepLines", xml.includes("<w:keepLines/>"));
  check("tblHeader", xml.includes("<w:tblHeader/>"));
  check("cantSplit", xml.includes("<w:cantSplit/>"));
  check("heading style", xml.includes('w:val="Heading1"'));
  check("letter margin twips", xml.includes('w:left="864"'));
  check("no page break before", !xml.includes("pageBreakBefore"));
  check("no secrets", !xml.includes("CHILD_SECRET") && !xml.includes("ROW_SECRET"));
  const extents = Array.from(xml.matchAll(/cx="(\d+)"/g)).map((match) => Number(match[1]));
  check("image scaled", extents.length > 0 && extents.every((value) => value < 8000000 && value > 100000), extents.join(","));
  const parentIds = (xml.match(/<w:numId w:val="2"\/>/g) || []).length;
  const nestedIds = (xml.match(/<w:numId w:val="3"\/>/g) || []).length;
  check("ordered list restarts per list", parentIds === 3 && nestedIds === 1, `${parentIds} / ${nestedIds}`);

  const a4 = latin1(await buildDocx({
    title: "A4",
    blocks: [{ type: "paragraph", inlines: [{ text: "Margin" }] }],
  }, { pageSize: "a4", marginInches: 0.4, pageNumbers: true }));
  check("a4 page", a4.includes('w:w="11906"') && a4.includes('w:h="16838"'));
  check("narrow twips", a4.includes('w:left="576"'));
  check("page field", a4.includes("PAGE") && a4.includes("footer1.xml"));
}

// v0.2.0 fixes, checked against the small Notion-shaped fixtures in test/fixtures/.
async function extractFixture(name) {
  const html = await (await fetch(chrome.runtime.getURL(`test/fixtures/${name}.html`))).text();
  const iframe = await mount(html);
  const model = await globalThis.NotionExportExtract.extractFromDocument(iframe.contentDocument, {
    timeoutMs: 2000, settleMs: 0, pollMs: 20, scrollPass: false, expandToggles: false,
  });
  iframe.remove();
  return model;
}

function allBlocks(blocks, out = []) {
  for (const block of blocks || []) {
    out.push(block);
    allBlocks(block.children, out);
    for (const item of block.items || []) allBlocks(item.children, out);
  }
  return out;
}

async function checkLayoutFixes() {
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const model = await extractFixture("workout");
  const flat = allBlocks(model.blocks);
  const tables = flat.filter((block) => block.type === "table");
  check("simple table read (div rows)", tables.some((t) => t.rows.length >= 5 && JSON.stringify(t).includes("Full-body A")), JSON.stringify(tables).slice(0, 300));
  check("no Table placeholder", !flat.some((block) => block.type === "placeholder" && block.text === "Table"));
  const log = tables.find((t) => t.headers.length === 9);
  check("database rows not duplicated", log && log.rows.length === 4, log && log.rows.length);
  const items = flat.filter((block) => block.type === "list").flatMap((list) => list.items);
  check("no empty list items", items.length > 0 && items.every((item) => item.inlines.map((r) => r.text).join("").trim()));
  check("page icon read", model.icon === "\u{1F3CB}\uFE0F", model.icon);
  check("callout icon read", flat.some((block) => block.type === "callout" && block.icon === "\u{1F3AF}"));
  const prefs = normalizePrefs({});
  const html = renderPrintDocument(model, prefs, css);
  check("default is shrink, portrait", html.includes("wide-shrink") && !html.includes('class="landscape"'));
  check("log heading + intro kept with table", /<div class="keep-heading before-table"><h2>[^<]*Log<\/h2><p[^>]*>One row per session[^<]*<\/p><\/div><table/.test(html));
  const land = renderPrintDocument(model, normalizePrefs({ wideTables: "landscape" }), css);
  check("landscape named page", land.includes("@page wide") && land.includes('class="landscape"'));
  check("log heading + intro on landscape sheet", /<div class="landscape"><h2>[^<]*Log<\/h2><p[^>]*>One row per session[^<]*<\/p><table/.test(land));
  const snap = globalThis.NotionExportExtract.snapshotHtml;
  check("snapshot exported", typeof snap === "function");
  check("no placeholder words", !/class="placeholder/.test(html), html.match(/class="placeholder[^<]*/));
  check("page icon in title", html.includes('class="page-icon"'));
  const shrink = renderPrintDocument(model, normalizePrefs({ wideTables: "shrink" }), css);
  check("shrink mode", shrink.includes("wide-shrink") && !shrink.includes('class="landscape"'));
  check("classless table cells read", allBlocks(model.blocks).some((b) => b.type === "table" && b.rows.some((r) => r.length === 3)));
  const asis = renderPrintDocument(model, normalizePrefs({ wideTables: "asis" }), css);
  check("as-is mode", asis.includes("wide-asis") && !asis.includes('class="landscape"'));
  check("heading glued to first rule only", /<div class="keep-heading"><h2>[^<]*Rules<\/h2><ul><li[^>]*>(?:(?!<\/li>).)*<\/li><\/ul><\/div><ul>/.test(html));
  const html2 = (await extractFixture("toggles"));
  check("html table header row", allBlocks(html2.blocks).some((b) => b.type === "table" && b.rows.length >= 2));
  check("default font", (await extractFixture("longtext")).font === "default");
  check("serif font", (await extractFixture("serif")).font === "serif");
  const mono = await extractFixture("mono");
  check("mono font", mono.font === "mono" && renderPrintDocument(mono, prefs, css).includes('class="font-mono"'));
}

// v0.3.0 child pages, with tab loading stubbed by test/stub-loader.js.
async function checkChildren() {
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const parent = await extractFixture("parent");
  const links = parent.childPages || [];
  check("child pages found in order", links.map((l) => l.title).join("|") === "Child A|Child B|Old Notes", JSON.stringify(links));
  check("no mention or database row pages", !links.some((l) => /f{32}|e{32}/.test(l.url)));
  check("toggle children default off", normalizeToggles({}).children === false && normalizeToggles({ children: true }).children === true);
  check("child prefs defaults", normalizePrefs({}).childDepth === "one" && normalizePrefs({}).fileStyle === "combined");
  check("depth limits", depthLimit(normalizePrefs({})) === 1 && depthLimit(normalizePrefs({ childDepth: "all" })) === 3);
  const one = await collectPages(parent, loadFixturePage, { maxDepth: 1 });
  check("one level", one.map((e) => e.title).join("|") === "Project Hub|Child A|Child B|Old Notes", one.map((e) => e.title));
  check("failed page skipped with note", one[3].error && !one[3].model);
  const all = await collectPages(parent, loadFixturePage, { maxDepth: 3 });
  check("all levels depth-first", all.map((e) => `${e.depth}:${e.title}`).join("|") === "0:Project Hub|1:Child A|2:Grandchild A1|1:Child B|1:Old Notes", all.map((e) => `${e.depth}:${e.title}`));
  const capped = await collectPages(parent, loadFixturePage, { maxDepth: 3, maxPages: 2 });
  check("page cap", capped.length === 3 && capped[2].note === true, capped.map((e) => e.title));
  const html = renderCombinedDocument(all, normalizePrefs({}), css);
  check("combined: contents", html.includes('class="contents') && html.includes("Grandchild A1"));
  check("combined: child sections", (html.match(/class="child-page/g) || []).length === 4);
  check("combined: skip note", html.includes("Skipped: The page did not load in time."));
  check("combined: new page per child", css.includes(".child-page") && /break-before:\s*page/.test(css));
  const word = combineForWord(all);
  check("word combined headings", word.blocks.filter((b) => b.type === "heading" && b.level === 1).length >= 4);
}

// v0.3.1 databases: first N rows, note, child databases, buttons.
async function checkDatabases() {
  const raw = await extractFixture("parent");
  const flat = allBlocks(raw.blocks);
  const lib = flat.find((b) => b.type === "table" && b.database && b.rows.length === 14);
  check("inline database read", Boolean(lib), flat.filter((b) => b.type === "table").map((t) => t.rows.length));
  check("database total from Count", lib && lib.total === 37, lib && lib.total);
  check("button block skipped", !JSON.stringify(raw.blocks).includes("Add new project"));
  const list = flat.find((b) => b.type === "table" && JSON.stringify(b).includes("Project 1"));
  check("button text not in list titles", list && !JSON.stringify(list).includes("Reposition"), list && JSON.stringify(list.rows));
  check("child database found", flat.some((b) => b.type === "childDatabase" && b.title === "Weigh-ins"));
  check("database rows default 10", normalizePrefs({}).databaseRows === 10 && normalizePrefs({ databaseRows: "20" }).databaseRows === 20 && normalizePrefs({ databaseRows: 50 }).databaseRows === 10);
  const tableOf = (list) => list.find((b) => b.type === "table");
  const noteOf = (list) => (list.find((b) => b.type === "table") || {}).note || "";
  const capped = capDatabases([lib], 10);
  check("cut to 10 with total note", tableOf(capped).rows.length === 10 && noteOf(capped) === "Showing 10 of 37 rows");
  check("database name shown", capped[0].type === "heading" && capped[0].inlines[0].text === "Exercise Library");
  const noTotal = capDatabases([{ ...lib, total: null }], 5);
  check("note without total", noteOf(noTotal) === "Showing first 5 rows");
  const small = capDatabases([{ ...lib, rows: lib.rows.slice(0, 3), total: null }], 10);
  check("no note when not cut", !small.some((b) => b.note));
  const exact = capDatabases([{ ...lib, rows: lib.rows.slice(0, 5), total: null }], 5);
  check("note when rows reach the cap", noteOf(exact) === "Showing first 5 rows");
  const exactKnown = capDatabases([{ ...lib, rows: lib.rows.slice(0, 5), total: 5 }], 5);
  check("no note when total equals shown", noteOf(exactKnown) === "");
  const css0 = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const land = renderPrintDocument({ title: "L", blocks: capDatabases([{ ...lib, headers: Array(7).fill([{ text: "H" }]), rows: lib.rows.map((r) => [...r, ...Array(5).fill([{ text: "x" }])]) }], 5) }, normalizePrefs({ wideTables: "landscape" }), css0);
  check("note inside landscape sheet", /<div class="landscape">(?:(?!<\/div>).)*<\/table><p class="note db-note[^"]*">Showing 5 of 37 rows<\/p><\/div>/.test(land));
  const resolved = capModel(await resolveChildDatabases(raw, loadFixturePage), 5);
  const rf = allBlocks(resolved.blocks);
  const weigh = rf.find((b) => b.type === "table" && JSON.stringify(b).includes("2026-10-01"));
  check("child database shown as table", weigh && weigh.rows.length === 5, weigh && weigh.rows.length);
  check("child database note", rf.some((b) => b.type === "table" && b.note === "Showing first 5 rows"));
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const html = renderPrintDocument(resolved, normalizePrefs({}), css);
  check("note rendered", html.includes('class="note db-note') && html.includes("Showing 5 of 37 rows"));
  const failed = await resolveChildDatabases({ blocks: [{ type: "childDatabase", title: "Gone", url: "https://www.notion.so/x-" + "d".repeat(32) }] }, loadFixturePage);
  check("child database failure note", failed.blocks.some((b) => b.note && /Database not included/.test(b.inlines[0].text)) && !failed.blocks.some((b) => b.type === "heading"));
}

// v0.3.1 loader: a fake browser where a page in a hidden tab never renders.
function fakeBrowser({ rendersWhen }) {
  const calls = { create: [], update: [], focus: [], remove: 0 };
  const tab = { id: 7, url: "", status: "loading", visible: false, loadedAt: 0 };
  const api = {
    windows: {
      create: async (opts) => {
        calls.create.push(opts);
        tab.url = opts.url; tab.status = "complete"; tab.loadedAt = Date.now();
        tab.visible = opts.state !== "minimized" && opts.type === "popup";
        return { id: 3, tabs: [{ id: tab.id }] };
      },
      update: async (id, opts) => { if (opts.focused) calls.focus.push(id); if (id === 3 && opts.focused) tab.nudged = true; },
      remove: async () => { calls.remove += 1; },
    },
    tabs: {
      update: async (id, opts) => { calls.update.push(opts.url); tab.url = opts.url; tab.loadedAt = Date.now(); },
      get: async () => ({ id: tab.id, url: tab.url, status: tab.status }),
      sendMessage: async (_id, message) => {
        const rendered = rendersWhen(tab);
        if (message.type === "ready") return { ok: true, ready: rendered, url: tab.url };
        if (!rendered) return { ok: false, error: "still loading" };
        return { ok: true, model: { title: tab.url.split("/").pop(), url: tab.url, blocks: [] } };
      },
    },
    scripting: { executeScript: async () => {} },
  };
  return { api, calls, tab };
}

async function checkLoader() {
  const urlA = "https://www.notion.so/A-" + "a".repeat(32);
  const urlB = "https://www.notion.so/B-" + "b".repeat(32);
  // Visible (unfocused) window renders: both pages load, one window reused.
  const ok = fakeBrowser({ rendersWhen: (t) => t.visible });
  const loader = createChildLoader(ok.api, { pollMs: 10, timeoutMs: 400, nudgeAfterMs: 1000, returnWindowId: 1 });
  const a = await loader.load(urlA);
  const b = await loader.load(urlB);
  await loader.close();
  check("loader: pages load in unfocused visible window", a && b && ok.calls.create.length === 1 && ok.calls.create[0].focused === false && ok.calls.create[0].type === "popup");
  check("loader: one window reused, then closed", ok.calls.update.length === 1 && ok.calls.remove === 1);
  // Hidden page that renders only after being brought to the front: nudge works, focus returns.
  const shy = fakeBrowser({ rendersWhen: (t) => Boolean(t.nudged) });
  const nudger = createChildLoader(shy.api, { pollMs: 10, timeoutMs: 600, nudgeAfterMs: 50, nudgeMs: 10, returnWindowId: 1 });
  const c = await nudger.load(urlA);
  await nudger.close();
  check("loader: nudge renders a stalled page", Boolean(c) && shy.calls.focus.includes(3) && shy.calls.focus[shy.calls.focus.length - 1] === 1);
  // Never renders (visibilityState stays hidden): skipped after the timeout.
  const never = fakeBrowser({ rendersWhen: () => false });
  const stuck = createChildLoader(never.api, { pollMs: 10, timeoutMs: 120, nudgeAfterMs: 40, nudgeMs: 5 });
  let message = "";
  try {
    await stuck.load(urlA);
  } catch (error) {
    message = error.message;
  }
  check("loader: times out with skip message", message === "The page did not load in time.", message);
}

// v0.3.2: long pages mount blocks only near the viewport.
async function checkLazy() {
  const html = await (await fetch(chrome.runtime.getURL("test/fixtures/lazy.html"))).text();
  const iframe = await mount(html);
  iframe.style.height = "420px";
  await new Promise((r) => setTimeout(r, 800));
  const doc = iframe.contentDocument;
  const mountedAtStart = doc.querySelectorAll("[data-block-id]").length;
  const model = await globalThis.NotionExportExtract.extractFromDocument(doc, { timeoutMs: 3000, settleMs: 0, pollMs: 20, scrollPass: true, expandToggles: false });
  iframe.remove();
  const texts = model.blocks.filter((b) => b.type === "paragraph").map((b) => b.inlines.map((r) => r.text).join(""));
  check("lazy: only part mounted at start", mountedAtStart > 0 && mountedAtStart < 40, mountedAtStart);
  // 39 paragraphs + 10 added late at the bottom; block 1 is a child-page link.
  check("lazy: all blocks read, in order, incl. late additions", texts.length === 49 && /^Lazy paragraph 2 of/.test(texts[0]) && /Lazy paragraph 50 of/.test(texts[48]), `${texts.length}: ${texts.slice(-2).join(" | ")}`);
  check("lazy: child link at top kept after scrolling away", (model.childPages || []).length === 1 && model.childPages[0].title === "Lazy Child", JSON.stringify(model.childPages));
  window.__lazyCounts = { before: mountedAtStart, after: texts.length };
}

// v0.3.3: trimmed from the owner's real Notion snapshot.
async function checkRealDom() {
  const model = await extractFixture("real-db");
  const flat = allBlocks(model.blocks);
  const table = flat.find((b) => b.type === "table" && b.database);
  check("real: database read", table && table.rows.length === 3 && table.headers.length === 8, table && [table.rows.length, table.headers.length]);
  check("real: database name found", table && table.dbTitle === "Workout Log", table && table.dbTitle);
  check("real: view tabs not printed", !JSON.stringify(model.blocks).includes("Default view") && !JSON.stringify(model.blocks).includes("Latest first"));
  check("real: child database found", flat.some((b) => b.type === "childDatabase" && b.title === "Weigh-ins"), JSON.stringify(flat.map((b) => [b.type, b.title || ""])));
  check("real: row pages are not child pages", (model.childPages || []).length === 1 && model.childPages[0].title.includes("Workout Plan"), JSON.stringify(model.childPages));
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  const capped = capModel(model, 10);
  const shrink = renderPrintDocument(capped, normalizePrefs({}), css);
  check("real: name glued to table (portrait)", /<div class="keep-heading before-table"><h3>Workout Log<\/h3><\/div><table/.test(shrink));
  const land = renderPrintDocument(capped, normalizePrefs({ wideTables: "landscape" }), css);
  check("real: name on landscape sheet", /<div class="landscape"><h3>Workout Log<\/h3><table/.test(land));
}

// v0.3.4: a database opened as its own page (title block + sibling view).
async function checkFullPageDatabase() {
  const model = await extractFixture("fullpage-db");
  const table = allBlocks(model.blocks).find((b) => b.type === "table");
  check("full-page db: title", model.title === "Weigh-ins", model.title);
  check("full-page db: rows read", table && table.rows.length === 3 && table.headers.length === 3, JSON.stringify(model.blocks).slice(0, 200));
  check("full-page db: tabs not printed", !JSON.stringify(model.blocks).includes("Default view"));
  const resolved = await resolveChildDatabases({ blocks: [{ type: "childDatabase", title: "Weigh-ins", url: "x" }] }, async () => model);
  check("child db from full page", resolved.blocks.some((b) => b.type === "table" && b.rows.length === 3));
  const empty = await extractFixture("fullpage-empty-db");
  const emptyTable = capModel(empty, 10).blocks.find((b) => b.type === "table");
  check("empty db: neutral note", emptyTable && emptyTable.rows.length === 0 && emptyTable.note === "This database has no rows yet.", JSON.stringify(empty.blocks).slice(0, 200));
  const html = await (await fetch(chrome.runtime.getURL("test/fixtures/fullpage-db.html"))).text();
  const iframe = await mount(html);
  const snap = globalThis.NotionExportExtract.snapshotHtml(iframe.contentDocument);
  iframe.remove();
  check("snapshot has full-page db rows", snap.includes("189.5 lb") && snap.includes("notion-table-view") && !/<script/i.test(snap));
}

// v0.3.5: section heading travels with what follows; empty wide tables stay portrait.
function checkLandscapeRules() {
  const prefs = normalizePrefs({ wideTables: "landscape" });
  const cols = (n, text) => Array.from({ length: n }, (_, i) => [{ text: `${text}${i}` }]);
  const wide = { type: "table", database: true, headers: cols(7, "H"), rows: [cols(7, "a"), cols(7, "b")] };
  const empty = { type: "table", database: true, headers: cols(9, "F"), rows: [], note: "This database has no rows yet." };
  const html = renderPrintDocument({ title: "T", blocks: [
    { type: "paragraph", inlines: [{ text: "Intro" }] },
    { type: "heading", level: 1, inlines: [{ text: "Body & nutrition" }] },
    { type: "divider" },
    { type: "heading", level: 3, inlines: [{ text: "Weigh-ins" }] },
    wide,
    { type: "heading", level: 3, inlines: [{ text: "Food Log" }] },
    empty,
  ] }, prefs, "");
  check("section heading + divider + name on landscape sheet", /<div class="landscape"><h1>Body &amp; nutrition<\/h1><hr class="divider"><h3>Weigh-ins<\/h3><table/.test(html), html.slice(0, 400));
  check("empty wide table stays portrait", (html.match(/class="landscape"/g) || []).length === 1 && html.includes("This database has no rows yet."));
}

async function main() {
  check("extractor installed", Boolean(globalThis.NotionExportExtract && globalThis.NotionExportExtract.extractFromDocument));
  checkUrls();
  checkPrefs();
  await checkExtract();
  await checkLoading();
  await checkHtml();
  await checkLayoutFixes();
  await checkChildren();
  await checkDatabases();
  await checkLoader();
  await checkLazy();
  await checkRealDom();
  await checkFullPageDatabase();
  checkLandscapeRules();
  await checkDocx();
  finish();
}

main().catch((error) => {
  failures.push({ name: "main", detail: error && error.stack ? error.stack : String(error) });
  finish();
});

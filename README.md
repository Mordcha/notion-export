# Notion Export

Unpacked Manifest V3 extension for Brave and other Chromium browsers. It exports the Notion page you have open to PDF, Word, or both. It reads the rendered page in the browser. It does not use a Notion integration token, the Notion API, or a server.

Version 0.3.2. For a plain-language guide, see [HOW-TO.md](HOW-TO.md). Chrome and Brave 131 or newer.

## Load it in Brave

1. Open `brave://extensions`.
2. Turn on Developer mode.
3. Choose Load unpacked.
4. Select the `notion-export` folder (the folder that contains `manifest.json`).

Pin Notion Export if you want it in the toolbar. Open a page on `app.notion.com`, `notion.com`, `notion.so`, or a `*.notion.site` host, then click the icon.

The popup shows the page title. Leave PDF, Word, or both selected and choose Export. On any other site the button is disabled and the popup says `This page is not a Notion page.`

Settings are in the popup: open **Settings** under the Export button (paper, margins, child page depth and files, wide tables, page numbers, ask where to save). Changes save right away and are reused. The same settings are also on the extension's Options page. **Save debug snapshot** (in Settings) saves the open page's Notion content HTML, with scripts removed, to Downloads, for diagnosing export problems. PDF is the default format until you change it. Asking where to save is on until you turn it off; then files go to the Downloads folder.

Export opens a small window so the page can be printed. A PDF export attaches Brave’s debugger to that window, so Brave may show “started debugging this browser” until the file is saved. It does not debug the Notion tab. A Word-only export does not attach the debugger.

Word files are real `.docx` documents written in the extension (Office Open XML). Nothing is downloaded from a package registry at runtime.

## What an export contains

The export is the current page only: title, headings, paragraphs, lists, to-dos, toggles, callouts, quotes, code, simple tables, the visible database view, and loaded images. Child pages become links unless **Child pages** is ticked in the popup; then each sub-page (not inline mentions, not database row pages) is loaded in an inactive tab, read with the same extractor, and closed. Depth is one level or all levels (max 3 levels, 25 pages). Output is one combined file (contents list, each child on a new page, depth-first) or a .zip with one file per page. A page that does not load in 20 s is skipped with a note. Code: `lib/children.js`. Pages load in one small unfocused popup window that is reused and closed at the end (`lib/child-loader.js`); Notion does not render in hidden background tabs. A stalled page gets its window brought forward briefly, then focus returns to the export window.

Databases (inline views and child databases) print as tables capped at the first 5/10/20 rows (Settings > Database rows, default 10) with a note such as "Showing 10 of 37 rows" (`lib/database.js`). Rows come from the page as rendered, so only rows Notion has drawn are available. Button blocks and button properties are left out. The note follows one rule for every database: it appears when more rows exist than are shown, or when the shown rows reach the cap and Notion shows no total; it stays with its table (same page, same landscape sheet).

Long pages: before reading any page, the extension scrolls it top to bottom and waits for Notion to finish mounting each part (up to 15 s), then reads it in overlapping steps and puts blocks back in page order. The scroll position is restored afterwards. Hidden database views are skipped. Comments, videos, embeds, forms, and unloaded synced blocks become a single placeholder line when that block is on the page.

Page size is Letter or A4. Margins are 0.6 in by default and can be set from 0.4 in to 1 in. Fonts follow the page’s Notion style: Default (system font such as Segoe UI), Serif, or Mono, at 11 pt (Mono 10 pt). Files are named with the page title and the date, for example `Workout Plan 2026-10-09.pdf`. Headers are off. Page numbers in the footer are off until you turn them on.

Headings stay with the start of the following block (the first list item or a short paragraph), so long sections can start mid-page and pages fill up. A heading is never left alone at the bottom of a page, and lines are never cut. Short paragraphs, list items, table rows, and short callouts, quotes, and code blocks stay whole; longer ones may continue on the next page. Simple tables print as tables, database rows print once, and empty list items are dropped. Callout icons sit beside the text, and the page icon shows before the title.

Wide tables (6 or more columns) follow the Wide tables preference: Shrink to fit (default; stays portrait, no forced page breaks), Landscape page (the table, its heading, and its short description go on a landscape sheet; this forces page breaks before and after), or As is. A heading and a short description before a table stay with the start of the table. A table that cannot be read as rows prints its visible text instead of a placeholder word. Tables may split between rows and repeat the header row. Images stay with their captions. Dividers stay in the text; they are not page breaks.

## Checks

Quick checks on any machine with Chrome (no Brave needed), from this folder:

- `python3 -m http.server 8765`, then open `http://127.0.0.1:8765/test/selftest-http.html` (or headless `--dump-dom`); it shows `{"ok":true}`.
- `test/render_fixtures.sh OUTDIR` prints each fixture in `test/fixtures/` through the real extractor, `lib/html.js`, and `print/print.css` to PDF and PNG. Add `"&wide=shrink"` as a second argument to try another wide-table mode.

The fixtures are small, Notion-shaped pages modeled on real exports: `workout` (simple table, database view, callouts, nested bullets, long sections), `longtext`, `toggles`, `serif`, and `mono`.


The acceptance checks live in `test/run_tests.py`. They load the unpacked extension in a temporary Brave profile (not your Brave profile) and cover:

- Fixture extraction: title, H1–H3, paragraphs, lists, callout, code, image, simple table, visible database rows, and no child-page body.
- PDF and Word built from one extraction, including a PDF-only and a Word-only choice in the popup toggles.
- Heading kept with the next block, a short paragraph kept intact, and two H1s on the same page when the page is short.
- Saved margins (0.6 in and 0.4 in) and preferences that survive a second Brave launch.
- Export disabled off Notion, with the exact sentence above.

Run them with `python test/run_tests.py` from this folder. A logged-in Notion workspace is not part of the automated run. The fixture uses Notion’s rendered class names; a private page still has to be checked once in your own Brave window.

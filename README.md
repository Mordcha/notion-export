# Notion Export

Unpacked Manifest V3 extension for Brave and other Chromium browsers. It exports the Notion page you have open to PDF, Word, or both. It reads the rendered page in the browser. It does not use a Notion integration token, the Notion API, or a server.

Version 0.1.1. Chrome and Brave 131 or newer.

## Load it in Brave

1. Open `brave://extensions`.
2. Turn on Developer mode.
3. Choose Load unpacked.
4. Select the `notion-export` folder (the folder that contains `manifest.json`).

Pin Notion Export if you want it in the toolbar. Open a page on `app.notion.com`, `notion.com`, `notion.so`, or a `*.notion.site` host, then click the icon.

The popup shows the page title. Leave PDF, Word, or both selected and choose Export. On any other site the button is disabled and the popup says `This page is not a Notion page.`

Preferences (page size, margins, page numbers, and whether to ask where to save) are kept in the browser and reused. PDF is the default format until you change it. Asking where to save is on until you turn it off; then files go to the Downloads folder.

Export opens a small window so the page can be printed. A PDF export attaches Brave’s debugger to that window, so Brave may show “started debugging this browser” until the file is saved. It does not debug the Notion tab. A Word-only export does not attach the debugger.

Word files are real `.docx` documents written in the extension (Office Open XML). Nothing is downloaded from a package registry at runtime.

## What an export contains

The export is the current page only: title, headings, paragraphs, lists, to-dos, toggles, callouts, quotes, code, simple tables, the visible database view, and loaded images. Child pages become links. Their bodies are not included. Hidden database views are skipped. Comments, videos, embeds, forms, and unloaded synced blocks become a single placeholder line when that block is on the page.

Page size is Letter or A4. Margins are 0.6 in by default and can be set from 0.4 in to 1 in. Body text is Georgia 11 pt. Headings are Calibri and smaller than Notion’s on-screen sizes. Headers are off. Page numbers in the footer are off until you turn them on.

Headings stay with the start of the following block. Short paragraphs, list items, table rows, callouts, quotes, and code blocks stay intact when they fit on one page. Tables may split between rows and repeat the header row. Images stay with their captions. Dividers stay in the text; they are not page breaks.

## Checks

The acceptance checks live in `test/run_tests.py`. They load the unpacked extension in a temporary Brave profile (not your Brave profile) and cover:

- Fixture extraction: title, H1–H3, paragraphs, lists, callout, code, image, simple table, visible database rows, and no child-page body.
- PDF and Word built from one extraction, including a PDF-only and a Word-only choice in the popup toggles.
- Heading kept with the next block, a short paragraph kept intact, and two H1s on the same page when the page is short.
- Saved margins (0.6 in and 0.4 in) and preferences that survive a second Brave launch.
- Export disabled off Notion, with the exact sentence above.

Run them with `python test/run_tests.py` from this folder. A logged-in Notion workspace is not part of the automated run. The fixture uses Notion’s rendered class names; a private page still has to be checked once in your own Brave window.

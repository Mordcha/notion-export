# Notion Export: how to use it

Notion Export saves the Notion page you are looking at as a PDF (and Word, which is still being checked). It reads the page you have open in Brave. It does not need a Notion password or key.

## Install (once)

1. In Brave, go to `brave://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `notion-export` folder (the one with `manifest.json` in it).
4. Click the puzzle-piece icon in the toolbar and pin **Notion Export** so it is always visible.

## After an update

When the folder is updated, go to `brave://extensions` and click the round **Reload** arrow on Notion Export. Without this, Brave keeps using the old version.

## Export a page

1. Open the Notion page and wait until it has finished loading.
2. Click the Notion Export icon.
3. Tick **PDF** and/or **Word**. Tick **Child pages** if you also want the pages inside this one.
4. Click **Export**. A small window opens while the file is made, then closes.

Your choices are remembered for next time.

## Settings

Click **Settings** under the Export button. Changes save right away.

- **Paper**: Letter or A4.
- **Margins**: how much white space is around the edge of each page (0.4 to 1 inch; default 0.6).
- **Child page depth**: *One level down* exports only the pages directly inside this page. *All levels* also goes into their sub-pages, up to 3 levels and 25 pages in total.
- **Child page files**: *One combined file* puts everything in one file, with a short contents list at the top; each child page starts on a new page. *One file per page* saves a .zip with a separate file for each page.
- **Database rows**: databases on the page print as a table with only their first 5, 10 (default), or 20 rows. A small note under the table says how many were left out, for example "Showing 10 of 37 rows" (or "Showing first 10 rows" when Notion does not show the total).
- **Wide tables** (6 or more columns): *Shrink to fit* (default) makes the text smaller so the table fits the page. *Landscape page* puts the table on a sideways page; this adds page breaks before and after it. *As is* leaves it alone.
- **Page numbers**: adds a page number at the bottom of each page.
- **Ask where to save**: when on, Brave asks where to save each file. When off, files go to your Downloads folder.

Files are named with the page title and today's date, for example `Workout Plan 2026-10-09.pdf`. Fonts follow the page's Notion style (Default, Serif, or Mono).

## Child pages

Only real sub-pages count (the page links Notion shows inside the page). Links you typed inside a sentence, and pages that are rows of a database, are not exported. Each child page is opened, one after another, in a small extra window that appears next to the export window and closes by itself at the end. Leave it open; Notion only draws pages that are on screen. The export window shows progress such as "Loading child page 2 of 5". If a page does not load within about 20 seconds, it is skipped, and the export says so where that page would have been.

Databases that sit on the page as their own sub-page (child databases) are opened the same way and printed as a table, even when Child pages is off.

## If something looks wrong

Open Settings and click **Save debug snapshot**. It saves the page's content (text and layout only, no scripts) as an HTML file in Downloads. Send that file along with the PDF so the problem can be fixed.

## Known limits

- During a PDF export Brave shows a bar saying an extension "started debugging this browser". That is how the PDF gets made; it goes away when the file is saved.
- Word export is still being checked and may not match the PDF.
- Pages that are rows in a database are not exported as child pages.
- Collapsed toggles are opened for the export and closed again; comments, videos and embeds are left out.

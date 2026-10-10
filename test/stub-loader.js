// Test stand-in for build.js loadChildPage(): instead of opening a Notion tab,
// load the matching local fixture in an iframe and run the same extractor.
const FIXTURE_BY_ID = {
  ["a".repeat(32)]: "child-a",
  ["b".repeat(32)]: "child-b",
  ["c".repeat(32)]: "grandchild",
  ["9".repeat(32)]: "childdb",
  // "d…d" (Old Notes) has no fixture: it stands for a page that fails to load.
};

export async function loadFixturePage(url) {
  const id = (String(url).match(/[0-9a-f]{32}/i) || [""])[0].toLowerCase();
  let name = FIXTURE_BY_ID[id];
  if (!name) {
    // Optional local map for private snapshots (test/fixtures/local-index.json, gitignored).
    try {
      const local = await (await fetch(new URL("fixtures/local-index.json", import.meta.url))).json();
      name = local[id];
    } catch {
      name = undefined;
    }
  }
  if (!name) throw new Error("The page did not load in time.");
  const html = await (await fetch(new URL(`fixtures/${name}.html`, import.meta.url))).text();
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "width:1000px;height:700px;position:absolute;left:-2000px";
  document.body.appendChild(iframe);
  await new Promise((resolve) => { iframe.onload = resolve; iframe.srcdoc = html; });
  try {
    return await globalThis.NotionExportExtract.extractFromDocument(iframe.contentDocument, { scrollPass: false, expandToggles: false, settleMs: 0, timeoutMs: 2000 });
  } finally {
    iframe.remove();
  }
}

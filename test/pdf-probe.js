import { printTabToPdfBase64 } from "../lib/print-pdf.js";

const params = new URLSearchParams(location.search);
const port = params.get("port");
const margin = params.get("margin") || "0.60";
const size = params.get("size") === "a4" ? "A4" : "letter";

async function report(body) {
  await fetch(`http://127.0.0.1:${port}/result`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function main() {
  const css = await (await fetch(chrome.runtime.getURL("print/print.css"))).text();
  document.getElementById("page-style").textContent = `@page { size: ${size}; margin: ${margin}in; }\n${css}`;
  document.getElementById("root").innerHTML = "<p>MARGIN_PROBE</p>";
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const tab = await chrome.tabs.getCurrent();
  const data = await printTabToPdfBase64(tab.id, {
    pageSize: size === "A4" ? "a4" : "letter",
    marginInches: Number(margin),
    pageNumbers: false,
  });
  await report({ ok: true, data });
}

main().catch(async (error) => {
  const message = error && error.message ? error.message : String(error);
  try {
    await report({ ok: false, error: message });
  } catch {
    document.documentElement.dataset.error = message;
  }
});

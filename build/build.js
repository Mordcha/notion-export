import { idbGet, idbSet } from "../lib/idb.js";
import { buildDocx } from "../lib/docx.js";
import { renderCombinedDocument, renderPrintDocument } from "../lib/html.js";
import { collectPages, combineForWord, depthLimit, MAX_PAGES, resolveChildDatabases } from "../lib/children.js";
import { createChildLoader } from "../lib/child-loader.js";
import { capModel, notesAsParagraphs } from "../lib/database.js";
import { zipStore } from "../lib/zip.js";
import { printTabToPdfBase64 } from "../lib/print-pdf.js";
import { publishStatus } from "../lib/status.js";
import { datedFilename, sanitizeFilename } from "../lib/text.js";

const messageEl = document.getElementById("message");
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME = "application/pdf";
const ZIP_MIME = "application/zip";
const CHILD_TIMEOUT_MS = 20000;
const retainedUrls = new Map();

chrome.downloads.onChanged.addListener((delta) => {
  if (!retainedUrls.has(delta.id)) return;
  const state = delta.state && delta.state.current;
  if (!state || state === "in_progress") return;
  const url = retainedUrls.get(delta.id);
  retainedUrls.delete(delta.id);
  URL.revokeObjectURL(url);
});

function failText(error) {
  const text = error && error.message ? error.message : "Could not export this page.";
  if (/maximum allowed length|message length|too large/i.test(text)) return "This page is too large to export.";
  return text;
}

function wantsPrompt(prefs) {
  return !prefs || prefs.askWhereToSave !== false;
}

function errorText(error) {
  return error && error.message ? error.message : String(error || "");
}

function canceled(error) {
  return /cancel/i.test(errorText(error));
}

function needsGesture(error) {
  return /gesture|user activation/i.test(errorText(error));
}

function asSaveError(error) {
  if (canceled(error)) return new Error("Save was canceled.");
  if (error instanceof Error && error.message) return error;
  return new Error("Could not save the file.");
}

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response || response.ok === false) {
    throw new Error((response && response.error) || "Export failed.");
  }
  return response;
}

async function readJob() {
  const jobId = new URLSearchParams(location.search).get("job");
  if (!jobId) throw new Error("This export job is no longer available.");
  const job = await idbGet(`job:${jobId}`);
  if (!job || !job.tabId) throw new Error("This export job is no longer available.");
  return job;
}

async function extract(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: "extract" });
  } catch (first) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content/extract.js"] });
      return await chrome.tabs.sendMessage(tabId, { type: "extract" });
    } catch (second) {
      const text = (second && second.message) || (first && first.message) || "Could not read this page.";
      throw new Error(text);
    }
  }
}

function base64ToBytes(data) {
  const clean = String(data || "").replace(/\s/g, "");
  if (!clean) return new Uint8Array();
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function currentTab() {
  const tab = await chrome.tabs.getCurrent();
  if (!tab || tab.id == null) throw new Error("The export window is no longer open.");
  return tab;
}

async function focusExportWindow() {
  const tab = await currentTab();
  if (tab.windowId != null) {
    try {
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      // The window can still print and save if it is already open.
    }
  }
  return tab;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForPaint() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, 300);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(timer);
      finish();
    }));
  });
}

async function announce(job, phase, message) {
  messageEl.textContent = message;
  await publishStatus({ phase, jobId: job.id, message });
}

function downloadName(filename, extension) {
  const base = sanitizeFilename(String(filename || "Untitled").replace(/\.(pdf|docx|zip)$/i, ""));
  return `${base}.${extension}`;
}

async function waitUntilSettled(id) {
  const existing = await chrome.downloads.search({ id });
  const found = existing && existing[0];
  if (found && found.state && found.state !== "in_progress") {
    if (found.state === "interrupted") {
      throw new Error(found.error === "USER_CANCELED" ? "Save was canceled." : "Could not save the file.");
    }
    return;
  }
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.downloads.onChanged.removeListener(onChanged);
      reject(new Error("Saving the file took too long."));
    }, 10 * 60 * 1000);
    function onChanged(delta) {
      if (delta.id !== id) return;
      const state = delta.state && delta.state.current;
      if (!state || state === "in_progress") return;
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(onChanged);
      if (state === "interrupted") {
        const reason = delta.error && delta.error.current;
        reject(new Error(reason === "USER_CANCELED" ? "Save was canceled." : "Could not save the file."));
        return;
      }
      resolve();
    }
    chrome.downloads.onChanged.addListener(onChanged);
    chrome.downloads.search({ id }).then((items) => {
      const item = items && items[0];
      if (!item || !item.state || item.state === "in_progress") return;
      onChanged({ id, state: { current: item.state }, error: { current: item.error } });
    }).catch(() => {});
  });
}

async function downloadBlob(bytes, filename, mime, ask) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  let id = null;
  try {
    id = await chrome.downloads.download({
      url,
      filename,
      conflictAction: "uniquify",
      saveAs: Boolean(ask),
    });
    if (id == null) throw new Error("Could not save the file.");
    retainedUrls.set(id, url);
    await waitUntilSettled(id);
  } catch (error) {
    if (id == null) URL.revokeObjectURL(url);
    throw asSaveError(error);
  }
}

function chooseLabel(filename) {
  const lower = String(filename).toLowerCase();
  if (lower.endsWith(".pdf")) return "Choose where to save the PDF.";
  if (lower.endsWith(".zip")) return "Choose where to save the zip file.";
  return "Choose where to save the Word file.";
}

async function saveFile(bytes, filename, mime, ask) {
  try {
    await focusExportWindow();
  } catch {
    // A focused window is preferred. The download can still be offered.
  }
  try {
    await downloadBlob(bytes, filename, mime, ask);
    return;
  } catch (error) {
    if (!ask || canceled(error) || !needsGesture(error)) throw error;
  }
  messageEl.replaceChildren();
  const text = document.createElement("span");
  text.textContent = chooseLabel(filename);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Choose a folder";
  messageEl.append(text, document.createElement("br"), button);
  await new Promise((resolve, reject) => {
    button.addEventListener("click", () => {
      button.disabled = true;
      downloadBlob(bytes, filename, mime, true).then(resolve, reject);
    }, { once: true });
  });
}

async function saveWord(job, model, base) {
  const ask = wantsPrompt(job.prefs);
  await announce(job, "word", "Saving Word…");
  const bytes = await buildDocx({ ...model, blocks: notesAsParagraphs(model.blocks) }, job.prefs || {});
  if (!bytes || bytes.byteLength < 64) throw new Error("The export was empty, so nothing was saved.");
  if (ask) await announce(job, "word", "Choose where to save the Word file.");
  await saveFile(bytes, downloadName(base, "docx"), DOCX_MIME, ask);
}

async function printCss() {
  return (await fetch(chrome.runtime.getURL("print/print.css"))).text();
}

async function showPrintDocument(model, prefs) {
  await showPrintHtml(renderPrintDocument(model, prefs, await printCss()));
}

async function showPrintHtml(html) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const style = parsed.querySelector("style");
  document.getElementById("page-style").textContent = style ? style.textContent : "";
  document.getElementById("root").innerHTML = parsed.body ? parsed.body.innerHTML : "";
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, delay(2000)]);
  }
  const images = Array.from(document.images);
  await Promise.race([
    Promise.all(images.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()))),
    delay(4000),
  ]);
  await waitForPaint();
}

function printCurrentTab(tabId, prefs) {
  const target = { tabId };
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      chrome.debugger.detach(target).catch(() => {});
      reject(new Error("PDF export took too long."));
    }, 60000);
    printTabToPdfBase64(tabId, prefs).then(
      (data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(data);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function pdfBytes(html, prefs) {
  await focusExportWindow();
  await showPrintHtml(html);
  const tab = await currentTab();
  const bytes = base64ToBytes(await printCurrentTab(tab.id, prefs));
  if (bytes.byteLength < 64) throw new Error("The export was empty, so nothing was saved.");
  return bytes;
}

// One loader per export: pages open in one small unfocused window (see lib/child-loader.js).
let loader = null;

async function pageLoader() {
  if (loader) return loader;
  const tab = await currentTab();
  loader = createChildLoader(chrome, { timeoutMs: CHILD_TIMEOUT_MS, returnWindowId: tab.windowId });
  return loader;
}

async function closeLoader() {
  if (loader) await loader.close();
  loader = null;
}

// Child databases on the page are loaded and shown as tables (first N rows).
async function withDatabases(job, model) {
  const hasChildDb = JSON.stringify(model.blocks || []).includes('"childDatabase"');
  let resolved = model;
  if (hasChildDb) {
    const load = await pageLoader();
    resolved = await resolveChildDatabases(model, (url) => load.load(url), (title) => {
      announce(job, "reading", `Loading database: ${title}…`);
    });
  }
  return capModel(resolved, (job.prefs && job.prefs.databaseRows) || 10);
}

function uniqueName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  for (let n = 2; ; n += 1) {
    const next = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
    if (!used.has(next)) {
      used.add(next);
      return next;
    }
  }
}

async function exportWithChildren(job, model, wantPdf, wantWord) {
  const prefs = job.prefs || {};
  await announce(job, "reading", "Reading child pages…");
  const load = await pageLoader();
  const entries = await collectPages(model, async (url) => withDatabases(job, await load.load(url)), {
    maxDepth: depthLimit(prefs),
    maxPages: MAX_PAGES,
    onProgress: ({ index, found, title }) => announce(job, "reading", `Loading child page ${index} of ${Math.max(index, found)}: ${title || "Untitled"}…`),
  });
  await closeLoader();
  const ask = wantsPrompt(prefs);
  const base = datedFilename(model.title);
  if (prefs.fileStyle === "zip") {
    const files = [];
    const used = new Set();
    const css = await printCss();
    for (const entry of entries) {
      if (entry.error) continue;
      const name = datedFilename(entry.title);
      if (wantWord) {
        await announce(job, "word", `Building Word: ${entry.title}…`);
        files.push({ name: uniqueName(`${name}.docx`, used), data: await buildDocx({ ...entry.model, blocks: notesAsParagraphs(entry.model.blocks) }, prefs) });
      }
      if (wantPdf) {
        await announce(job, "pdf", `Building PDF: ${entry.title}…`);
        files.push({ name: uniqueName(`${name}.pdf`, used), data: await pdfBytes(renderPrintDocument(entry.model, prefs, css), prefs) });
      }
    }
    const skipped = entries.filter((entry) => entry.error);
    if (skipped.length) {
      const text = skipped.map((entry) => `${entry.title}: ${entry.error}`).join("\r\n");
      files.push({ name: uniqueName("Skipped pages.txt", used), data: new TextEncoder().encode(text) });
    }
    if (ask) await announce(job, "pdf", "Choose where to save the zip file.");
    await saveFile(zipStore(files), downloadName(base, "zip"), ZIP_MIME, ask);
    return;
  }
  if (wantWord) await saveWord(job, combineForWord(entries), base);
  if (wantPdf) {
    await announce(job, "pdf", "Saving PDF…");
    const bytes = await pdfBytes(renderCombinedDocument(entries, prefs, await printCss()), prefs);
    if (ask) await announce(job, "pdf", "Choose where to save the PDF.");
    await saveFile(bytes, downloadName(base, "pdf"), PDF_MIME, ask);
  }
}

async function savePdf(job, model, base) {
  const ask = wantsPrompt(job.prefs);
  await announce(job, "pdf", "Saving PDF…");
  await focusExportWindow();
  await showPrintDocument(model, job.prefs || {});
  const tab = await currentTab();
  const data = await printCurrentTab(tab.id, job.prefs || {});
  const bytes = base64ToBytes(data);
  if (bytes.byteLength < 64) throw new Error("The export was empty, so nothing was saved.");
  if (ask) await announce(job, "pdf", "Choose where to save the PDF.");
  await saveFile(bytes, downloadName(base, "pdf"), PDF_MIME, ask);
}

function savedMessage(pdf, word) {
  if (pdf && word) return "Saved PDF and Word";
  if (pdf) return "Saved PDF";
  return "Saved Word";
}

async function main() {
  let job = null;
  let wordSaved = false;
  try {
    job = await readJob();
    await announce(job, "reading", "Reading the page…");
    const extracted = await extract(job.tabId);
    if (!extracted || extracted.ok === false) {
      throw new Error((extracted && extracted.error) || "Could not read this page.");
    }
    const model = await withDatabases(job, extracted.model);
    const blocks = (model && model.blocks) || [];
    if (!model || (!model.title && blocks.length === 0)) {
      throw new Error("Could not read this page. Open a Notion page and try again.");
    }
    job = { ...job, title: model.title || "Untitled" };
    await idbSet(`job:${job.id}`, job);
    const base = datedFilename(model.title);
    const wantWord = Boolean(job.toggles && job.toggles.word);
    const wantPdf = Boolean(job.toggles && job.toggles.pdf);
    const wantChildren = Boolean(job.toggles && job.toggles.children) && (model.childPages || []).length > 0;
    if (wantChildren) {
      await exportWithChildren(job, model, wantPdf, wantWord);
    } else {
      if (wantWord) {
        await saveWord(job, model, base);
        wordSaved = true;
      }
      if (wantPdf) await savePdf(job, model, base);
    }
    await closeLoader();
    await send({ type: "buildDone", jobId: job.id, message: savedMessage(wantPdf, wantWord) });
    window.close();
  } catch (error) {
    await closeLoader().catch(() => {});
    let text = failText(error);
    if (wordSaved) text = `Word was saved. ${text}`;
    messageEl.textContent = text;
    if (!job) {
      await publishStatus({ phase: "error", message: text });
      return;
    }
    try {
      await send({ type: "buildFailed", jobId: job.id, error: text });
    } catch {
      await publishStatus({ phase: "error", jobId: job.id, message: text });
    }
  }
}

main();

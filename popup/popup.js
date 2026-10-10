import { loadPrefs, loadToggles, savePrefs, saveToggles } from "../lib/prefs.js";
import { sanitizeFilename } from "../lib/text.js";
import { isNotionUrl, pageTitleFromTab } from "../lib/url.js";

const RECENT_MS = 20000;
const BUSY_MS = 10 * 60 * 1000;
const titleEl = document.getElementById("page-title");
const pdfInput = document.getElementById("pdf");
const wordInput = document.getElementById("word");
const childrenInput = document.getElementById("children");
const childCountEl = document.getElementById("child-count");
const hintEl = document.getElementById("hint");
const exportBtn = document.getElementById("export");
const statusEl = document.getElementById("status");

let notion = false;
let tabId = null;
let busy = false;

function showStatus(status) {
  if (!status || !status.message) return;
  const phase = status.phase || "";
  const busyPhase = phase === "reading" || phase === "word" || phase === "pdf";
  const at = status.at || 0;
  if (Date.now() - at > (busyPhase ? BUSY_MS : RECENT_MS)) return;
  statusEl.textContent = status.message;
  statusEl.className = phase === "error" ? "status error" : phase === "done" ? "status ok" : "status";
  busy = busyPhase;
  exportBtn.disabled = !notion || busy;
}

async function loadRecentStatus() {
  let stored;
  try {
    stored = await chrome.storage.session.get("lastStatus");
  } catch {
    stored = await chrome.storage.local.get("lastStatus");
  }
  showStatus(stored && stored.lastStatus);
}

function bindToggle(input) {
  input.addEventListener("change", async () => {
    if (!pdfInput.checked && !wordInput.checked) {
      input.checked = true;
      hintEl.hidden = false;
      return;
    }
    hintEl.hidden = true;
    try {
      await saveToggles({ pdf: pdfInput.checked, word: wordInput.checked, children: childrenInput.checked });
    } catch (error) {
      statusEl.textContent = error && error.message ? error.message : "Could not save the format choice.";
      statusEl.className = "status error";
    }
  });
}

let childCount = null;

function showChildCount() {
  if (childCount == null || !childrenInput.checked) {
    childCountEl.hidden = true;
    return;
  }
  const deep = depthInput.value === "all";
  childCountEl.textContent = childCount === 0
    ? "No child pages found on this page."
    : `${childCount} child page${childCount === 1 ? "" : "s"} found${deep ? " (more may be inside them; up to 25 pages)" : ""}.`;
  childCountEl.hidden = false;
}

async function previewTitle(tab) {
  const take = (response) => {
    if (response && typeof response.childCount === "number") childCount = response.childCount;
    showChildCount();
    return response.title;
  };
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "preview" });
    if (response && response.ok && response.title) return take(response);
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/extract.js"] });
      const response = await chrome.tabs.sendMessage(tab.id, { type: "preview" });
      if (response && response.ok && response.title) return take(response);
    } catch {
      return pageTitleFromTab(tab);
    }
  }
  return pageTitleFromTab(tab);
}

async function init() {
  const [toggles, tabs] = await Promise.all([
    loadToggles(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  pdfInput.checked = toggles.pdf;
  wordInput.checked = toggles.word;
  childrenInput.checked = toggles.children === true;
  const tab = tabs && tabs[0];
  notion = Boolean(tab && isNotionUrl(tab.url));
  tabId = notion ? tab.id : null;
  if (!notion) {
    titleEl.textContent = "This page is not a Notion page.";
    exportBtn.disabled = true;
  } else {
    titleEl.textContent = pageTitleFromTab(tab);
    exportBtn.disabled = busy;
    const detected = await previewTitle(tab);
    if (detected) titleEl.textContent = detected;
  }
  await loadRecentStatus();
  document.documentElement.dataset.ready = "1";
  document.documentElement.dataset.notion = notion ? "1" : "0";
  document.documentElement.dataset.exportDisabled = exportBtn.disabled ? "1" : "0";
}

bindToggle(pdfInput);
bindToggle(wordInput);
childrenInput.addEventListener("change", async () => {
  showChildCount();
  try {
    await saveToggles({ pdf: pdfInput.checked, word: wordInput.checked, children: childrenInput.checked });
  } catch {
    // The choice still applies to this export.
  }
});

exportBtn.addEventListener("click", async () => {
  if (!notion || !tabId || busy) return;
  busy = true;
  exportBtn.disabled = true;
  statusEl.textContent = "Reading the page…";
  statusEl.className = "status";
  try {
    const response = await chrome.runtime.sendMessage({
      type: "export",
      tabId,
      toggles: { pdf: pdfInput.checked, word: wordInput.checked, children: childrenInput.checked },
    });
    if (!response || response.ok === false) {
      busy = false;
      statusEl.textContent = (response && response.error) || "Export failed.";
      statusEl.className = "status error";
      exportBtn.disabled = !notion;
    }
  } catch (error) {
    busy = false;
    statusEl.textContent = error && error.message ? error.message : "Export failed.";
    statusEl.className = "status error";
    exportBtn.disabled = !notion;
  }
});

// Settings live in the popup and save on every change.
const settingsEl = document.getElementById("settings");
const savedEl = document.getElementById("saved");
const sizeInput = document.getElementById("pageSize");
const marginInput = document.getElementById("margin");
const marginValue = document.getElementById("margin-value");
const wideInput = document.getElementById("wideTables");
const depthInput = document.getElementById("childDepth");
const rowsInput = document.getElementById("databaseRows");
const styleInput = document.getElementById("fileStyle");
const numbersInput = document.getElementById("page-numbers");
const askInput = document.getElementById("ask-where");

function applyPrefs(prefs) {
  sizeInput.value = prefs.pageSize;
  marginInput.value = prefs.marginInches.toFixed(2);
  marginValue.textContent = `${prefs.marginInches.toFixed(2)} in`;
  wideInput.value = prefs.wideTables;
  depthInput.value = prefs.childDepth;
  rowsInput.value = String(prefs.databaseRows);
  styleInput.value = prefs.fileStyle;
  showChildCount();
  numbersInput.checked = prefs.pageNumbers === true;
  askInput.checked = prefs.askWhereToSave !== false;
}

async function persistPrefs() {
  try {
    const prefs = await savePrefs({
      pageSize: sizeInput.value,
      marginInches: Number(marginInput.value),
      wideTables: wideInput.value,
      childDepth: depthInput.value,
      databaseRows: Number(rowsInput.value),
      fileStyle: styleInput.value,
      pageNumbers: numbersInput.checked,
      askWhereToSave: askInput.checked,
    });
    applyPrefs(prefs);
    savedEl.textContent = "Saved";
  } catch (error) {
    savedEl.textContent = error && error.message ? error.message : "Could not save settings.";
  }
}

marginInput.addEventListener("input", () => {
  marginValue.textContent = `${Number(marginInput.value).toFixed(2)} in`;
});
for (const input of [sizeInput, marginInput, wideInput, depthInput, styleInput, rowsInput, numbersInput, askInput]) {
  input.addEventListener("change", persistPrefs);
}
settingsEl.addEventListener("toggle", () => {
  chrome.storage.local.set({ settingsOpen: settingsEl.open }).catch(() => {});
});

async function initSettings() {
  applyPrefs(await loadPrefs());
  const stored = await chrome.storage.local.get("settingsOpen");
  if (stored && stored.settingsOpen) settingsEl.open = true;
}

// Saves the Notion page content (HTML only, scripts removed) for diagnosis.
document.getElementById("snapshot").addEventListener("click", async () => {
  if (!notion || !tabId) {
    savedEl.textContent = "Open a Notion page first.";
    return;
  }
  try {
    let response;
    try {
      response = await chrome.tabs.sendMessage(tabId, { type: "snapshot" });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content/extract.js"] });
      response = await chrome.tabs.sendMessage(tabId, { type: "snapshot" });
    }
    if (!response || !response.ok || !response.html) throw new Error("Could not read the page content.");
    const url = `data:text/html;charset=utf-8,${encodeURIComponent(response.html)}`;
    const title = (titleEl.textContent || "Notion page").slice(0, 60);
    await chrome.downloads.download({ url, filename: `${sanitizeFilename(title)} debug snapshot.html`, saveAs: false });
    savedEl.textContent = "Snapshot saved to Downloads.";
  } catch (error) {
    savedEl.textContent = error && error.message ? error.message : "Could not save the snapshot.";
  }
});

initSettings().catch(() => {});

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "status") showStatus(message);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === "session" || area === "local") && changes.lastStatus) showStatus(changes.lastStatus.newValue);
});

init().catch((error) => {
  titleEl.textContent = error && error.message ? error.message : "Could not open Notion Export.";
  exportBtn.disabled = true;
  document.documentElement.dataset.ready = "1";
  document.documentElement.dataset.notion = "0";
  document.documentElement.dataset.exportDisabled = "1";
});

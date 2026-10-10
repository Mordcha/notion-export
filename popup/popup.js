import { loadToggles, saveToggles } from "../lib/prefs.js";
import { isNotionUrl, pageTitleFromTab } from "../lib/url.js";

const RECENT_MS = 20000;
const BUSY_MS = 10 * 60 * 1000;
const titleEl = document.getElementById("page-title");
const pdfInput = document.getElementById("pdf");
const wordInput = document.getElementById("word");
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
      await saveToggles({ pdf: pdfInput.checked, word: wordInput.checked });
    } catch (error) {
      statusEl.textContent = error && error.message ? error.message : "Could not save the format choice.";
      statusEl.className = "status error";
    }
  });
}

async function previewTitle(tab) {
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "preview" });
    if (response && response.ok && response.title) return response.title;
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/extract.js"] });
      const response = await chrome.tabs.sendMessage(tab.id, { type: "preview" });
      if (response && response.ok && response.title) return response.title;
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
      toggles: { pdf: pdfInput.checked, word: wordInput.checked },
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

document.getElementById("preferences").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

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

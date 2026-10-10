import { idbDelete, idbGet, idbSet } from "../lib/idb.js";
import { loadPrefs, saveToggles } from "../lib/prefs.js";
import { publishStatus } from "../lib/status.js";
import { isNotionUrl } from "../lib/url.js";

function fromExtension(sender) {
  const url = (sender && (sender.url || (sender.tab && sender.tab.url))) || "";
  return url.startsWith(chrome.runtime.getURL(""));
}

async function startExport(message) {
  let tab;
  try {
    tab = await chrome.tabs.get(message.tabId);
  } catch {
    const error = "The Notion tab is no longer open.";
    await publishStatus({ phase: "error", message: error });
    return { ok: false, error };
  }
  if (!isNotionUrl(tab.url)) {
    const error = "This page is not a Notion page.";
    await publishStatus({ phase: "error", message: error });
    return { ok: false, error };
  }
  const toggles = await saveToggles(message.toggles);
  const prefs = await loadPrefs();
  const id = crypto.randomUUID();
  await idbSet(`job:${id}`, { id, tabId: tab.id, toggles, prefs, created: Date.now() });
  const url = chrome.runtime.getURL(`build/build.html?job=${encodeURIComponent(id)}`);
  try {
    await chrome.windows.create({
      url,
      type: "popup",
      focused: true,
      width: 720,
      height: 900,
    });
  } catch {
    await chrome.tabs.create({ url, active: true });
  }
  return { ok: true, started: true };
}

async function buildDone(message, sender) {
  const job = message.jobId ? await idbGet(`job:${message.jobId}`) : null;
  await publishStatus({
    phase: "done",
    jobId: message.jobId,
    message: message.message || "Saved Word",
  });
  if (job) {
    await idbDelete(`job:${job.id}`);
    await idbDelete(`file:${job.id}:docx`);
  }
  return { ok: true, closeTabId: sender.tab && sender.tab.id };
}

async function buildFailed(message) {
  await publishStatus({
    phase: "error",
    jobId: message.jobId,
    message: message.error || "Could not export this page.",
  });
  if (message.jobId) {
    await idbDelete(`job:${message.jobId}`);
    await idbDelete(`file:${message.jobId}:docx`);
  }
  return { ok: true };
}

async function handleMessage(message, sender) {
  if (!fromExtension(sender)) return { ok: false, error: "Export failed." };
  if (message.type === "export") return startExport(message);
  if (message.type === "buildDone") return buildDone(message, sender);
  if (message.type === "buildFailed") return buildFailed(message);
  return { ok: false, error: "Unknown request." };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type === "status") return false;
  handleMessage(message, sender)
    .then(async (result) => {
      const closeTabId = result && result.closeTabId;
      const payload = { ...(result || { ok: true }) };
      delete payload.closeTabId;
      try {
        sendResponse(payload);
      } catch {
        // The popup or build tab is already gone.
      }
      if (closeTabId) {
        try {
          await chrome.tabs.remove(closeTabId);
        } catch {
          // The tab is already closed.
        }
      }
    })
    .catch((error) => {
      try {
        sendResponse({ ok: false, error: error && error.message ? error.message : "Export failed." });
      } catch {
        // The caller is already gone.
      }
    });
  return true;
});

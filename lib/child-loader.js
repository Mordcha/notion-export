// Loads Notion pages (child pages and child databases) for export.
//
// Notion does not render in a hidden background tab (v0.3.0 hung until the
// owner clicked the tab). So pages load in ONE small separate window that is
// visible but not focused; visible windows render. The same window is reused
// for every page and closed at the end. If a page still has not rendered after
// `nudgeAfterMs`, the window is brought to the front briefly, then focus goes
// back to the export window. Each page gets `timeoutMs` before it is skipped.
//
// `api` is the chrome API (or a test fake): windows.create/update/remove,
// tabs.get/update/sendMessage, scripting.executeScript.

import { normalizeUrl } from "./children.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createChildLoader(api, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000;
  const pollMs = options.pollMs ?? 500;
  const nudgeAfterMs = options.nudgeAfterMs ?? 6000;
  const nudgeMs = options.nudgeMs ?? 1200;
  const returnWindowId = options.returnWindowId ?? null;
  let win = null;
  let tabId = null;

  async function send(message) {
    try {
      return await api.tabs.sendMessage(tabId, message);
    } catch {
      try {
        await api.scripting.executeScript({ target: { tabId }, files: ["content/extract.js"] });
        return await api.tabs.sendMessage(tabId, message);
      } catch {
        return null;
      }
    }
  }

  async function open(url) {
    if (win) {
      try {
        await api.tabs.update(tabId, { url });
        return;
      } catch {
        win = null; // The window was closed; open a new one.
      }
    }
    win = await api.windows.create({ url, type: "popup", focused: false, width: 600, height: 900, left: 24, top: 24 });
    tabId = win.tabs && win.tabs[0] ? win.tabs[0].id : null;
    if (tabId == null) throw new Error("Could not open a window for the page.");
  }

  async function nudge() {
    try {
      await api.windows.update(win.id, { focused: true, state: "normal" });
      await sleep(nudgeMs);
    } finally {
      if (returnWindowId != null) {
        try {
          await api.windows.update(returnWindowId, { focused: true });
        } catch {
          // The export window will still finish.
        }
      }
    }
  }

  async function load(url) {
    const want = normalizeUrl(url);
    await open(url);
    const started = Date.now();
    let nudged = false;
    while (Date.now() - started < timeoutMs) {
      await sleep(pollMs);
      let tab;
      try {
        tab = await api.tabs.get(tabId);
      } catch {
        throw new Error("The page window was closed.");
      }
      const sameUrl = !tab.url || normalizeUrl(tab.url) === want;
      if (tab.status === "complete" && sameUrl) {
        const state = await send({ type: "ready" });
        if (state && state.ready && (!state.url || normalizeUrl(state.url) === want)) {
          const response = await send({ type: "extract" });
          if (response && response.ok && response.model) return response.model;
        }
      }
      if (!nudged && Date.now() - started >= nudgeAfterMs) {
        nudged = true;
        await nudge();
      }
    }
    throw new Error("The page did not load in time.");
  }

  async function close() {
    if (!win) return;
    const id = win.id;
    win = null;
    try {
      await api.windows.remove(id);
    } catch {
      // Already closed.
    }
  }

  return { load, close };
}

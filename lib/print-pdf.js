import { pageSizeInches } from "./prefs.js";

// CSS @page owns the paper size and margins. CDP margins stay 0 so they are not added twice.
export function printToPdfOptions(prefs) {
  const size = pageSizeInches(prefs.pageSize);
  return {
    landscape: false,
    displayHeaderFooter: false,
    printBackground: true,
    scale: 1,
    paperWidth: size.width,
    paperHeight: size.height,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
    preferCSSPageSize: true,
    transferMode: "ReturnAsBase64",
  };
}

async function attach(target) {
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (error) {
    const message = error && error.message ? error.message : "";
    if (!/already attached/i.test(message)) throw error;
    try {
      await chrome.debugger.detach(target);
    } catch {
      // The previous session is already gone.
    }
    await chrome.debugger.attach(target, "1.3");
  }
}

export async function printTabToPdfBase64(tabId, prefs) {
  const target = { tabId };
  await attach(target);
  try {
    await chrome.debugger.sendCommand(target, "Page.enable");
    const options = printToPdfOptions(prefs);
    let result;
    try {
      result = await chrome.debugger.sendCommand(target, "Page.printToPDF", options);
    } catch {
      delete options.transferMode;
      result = await chrome.debugger.sendCommand(target, "Page.printToPDF", options);
    }
    if (!result || !result.data) throw new Error("PDF export did not return a file.");
    return result.data;
  } finally {
    try {
      await chrome.debugger.detach(target);
    } catch {
      // The debugger is already detached.
    }
  }
}

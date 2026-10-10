export async function publishStatus(partial) {
  const lastStatus = { ...partial, at: Date.now() };
  try {
    await chrome.storage.session.set({ lastStatus });
  } catch {
    await chrome.storage.local.set({ lastStatus });
  }
  try {
    await chrome.runtime.sendMessage({ type: "status", ...lastStatus });
  } catch {
    // The popup is closed. The status remains in storage.
  }
  return lastStatus;
}

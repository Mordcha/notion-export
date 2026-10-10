export function isNotionUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname;
    if (host === "notion.so" || host === "www.notion.so") return true;
    if (host === "notion.com" || host.endsWith(".notion.com")) return true;
    return host.endsWith(".notion.site") && host !== "notion.site";
  } catch {
    return false;
  }
}

export function pageTitleFromTab(tab) {
  const raw = (tab && tab.title) || "";
  const cleaned = raw.replace(/\s*[|\u2013\u2014-]\s*Notion\s*$/i, "").trim();
  return cleaned || "Notion page";
}

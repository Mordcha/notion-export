export const PREF_KEY = "preferences";
export const TOGGLE_KEY = "toggles";

export const DEFAULT_PREFS = Object.freeze({
  pageSize: "letter",
  marginInches: 0.6,
  pageNumbers: false,
  askWhereToSave: true,
  wideTables: "shrink",
  childDepth: "one",
  fileStyle: "combined",
  databaseRows: 10,
});

export const WIDE_TABLE_MODES = ["landscape", "shrink", "asis"];

export const DEFAULT_TOGGLES = Object.freeze({
  pdf: true,
  word: false,
  children: false,
});

export function pageSizeInches(pageSize) {
  if (pageSize === "a4") return { width: 8.27, height: 11.69 };
  return { width: 8.5, height: 11 };
}

export function normalizePrefs(input) {
  const src = input || {};
  const pageSize = src.pageSize === "a4" ? "a4" : "letter";
  let margin = Number(src.marginInches);
  if (!Number.isFinite(margin)) margin = DEFAULT_PREFS.marginInches;
  margin = Math.min(1, Math.max(0.4, margin));
  margin = Math.round(margin * 100) / 100;
  return {
    pageSize,
    marginInches: margin,
    pageNumbers: src.pageNumbers === true,
    askWhereToSave: src.askWhereToSave !== false,
    wideTables: WIDE_TABLE_MODES.includes(src.wideTables) ? src.wideTables : DEFAULT_PREFS.wideTables,
    childDepth: src.childDepth === "all" ? "all" : "one",
    fileStyle: src.fileStyle === "zip" ? "zip" : "combined",
    databaseRows: [5, 10, 20].includes(Number(src.databaseRows)) ? Number(src.databaseRows) : 10,
  };
}

export function normalizeToggles(input) {
  const src = input || {};
  const pdf = Object.prototype.hasOwnProperty.call(src, "pdf") ? Boolean(src.pdf) : DEFAULT_TOGGLES.pdf;
  const word = Object.prototype.hasOwnProperty.call(src, "word") ? Boolean(src.word) : DEFAULT_TOGGLES.word;
  const children = src.children === true;
  if (!pdf && !word) return { pdf: true, word: false, children };
  return { pdf, word, children };
}

export async function loadPrefs() {
  const data = await chrome.storage.local.get(PREF_KEY);
  return normalizePrefs(data[PREF_KEY]);
}

export async function savePrefs(prefs) {
  const clean = normalizePrefs(prefs);
  await chrome.storage.local.set({ [PREF_KEY]: clean });
  return clean;
}

export async function loadToggles() {
  const data = await chrome.storage.local.get(TOGGLE_KEY);
  return normalizeToggles(data[TOGGLE_KEY]);
}

export async function saveToggles(toggles) {
  const clean = normalizeToggles(toggles);
  await chrome.storage.local.set({ [TOGGLE_KEY]: clean });
  return clean;
}

import { pageSizeInches } from "./prefs.js";

export function contentWidthIn(prefs) {
  return pageSizeInches(prefs.pageSize).width - 2 * prefs.marginInches;
}

export function contentHeightIn(prefs) {
  return pageSizeInches(prefs.pageSize).height - 2 * prefs.marginInches;
}

export function charsPerLine(prefs) {
  const charIn = (11 / 72) * 0.5;
  return Math.max(40, Math.floor(contentWidthIn(prefs) / charIn));
}

export function linesPerPage(prefs) {
  const lineIn = (11 / 72) * 1.35;
  return Math.max(8, Math.floor(contentHeightIn(prefs) / lineIn));
}

export function inlineText(inlines) {
  if (!inlines || !inlines.length) return "";
  return inlines.map((run) => run.text || "").join("");
}

export function textLineCount(text, prefs) {
  const width = charsPerLine(prefs);
  const parts = String(text || "").split(/\n/);
  let lines = 0;
  for (const part of parts) {
    lines += Math.max(1, Math.ceil((part.length || 1) / width));
  }
  return Math.max(1, lines);
}

export function isShortText(text, prefs) {
  return textLineCount(text, prefs) <= 12;
}

export function estimateBlock(block, prefs) {
  if (!block) return 0;
  switch (block.type) {
    case "heading":
      return 2;
    case "paragraph":
    case "equation":
    case "placeholder":
      return textLineCount(inlineText(block.inlines) || block.text || "", prefs);
    case "linkCard":
      return block.description ? 3 : 2;
    case "divider":
      return 1;
    case "image":
      return 10;
    case "code":
      return textLineCount(block.text || "", prefs) + (block.language ? 1 : 0);
    case "list":
      return Math.max(1, (block.items || []).reduce((sum, item) => {
        return sum + textLineCount(inlineText(item.inlines), prefs) + estimateBlocks(item.children, prefs);
      }, 0));
    case "toggle":
      return textLineCount(inlineText(block.summary), prefs) + (block.collapsed ? 0 : estimateBlocks(block.children, prefs));
    case "callout":
    case "quote":
      return Math.max(2, estimateBlocks(block.children, prefs));
    case "table": {
      const header = block.headers && block.headers.length ? 1 : 0;
      return Math.max(2, (header + (block.rows || []).length) * 2);
    }
    default:
      return 1;
  }
}

export function estimateBlocks(blocks, prefs) {
  if (!blocks || !blocks.length) return 0;
  return blocks.reduce((sum, block) => sum + estimateBlock(block, prefs), 0);
}

export function fitsOnPage(block, prefs) {
  return estimateBlock(block, prefs) <= linesPerPage(prefs) - 1;
}

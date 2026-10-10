import { contentWidthIn, contentHeightIn, fitsOnPage, inlineText, isShortText } from "./estimate.js";
import { pageSizeInches } from "./prefs.js";
import { escapeXml, isSafeUrl } from "./text.js";
import { zipStore } from "./zip.js";

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";

function twip(inches) {
  return Math.round(inches * 1440);
}

function contentWidthTwip(prefs) {
  return twip(contentWidthIn(prefs));
}

function pPr(opts) {
  const parts = [];
  if (opts.style) parts.push(`<w:pStyle w:val="${opts.style}"/>`);
  if (opts.keepNext) parts.push("<w:keepNext/>");
  if (opts.keepLines) parts.push("<w:keepLines/>");
  parts.push("<w:widowControl/>");
  if (opts.numId) {
    parts.push(`<w:numPr><w:ilvl w:val="${opts.ilvl || 0}"/><w:numId w:val="${opts.numId}"/></w:numPr>`);
  }
  if (opts.border) parts.push(opts.border);
  if (opts.shd) parts.push(opts.shd);
  parts.push(`<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 160}" w:line="${opts.line ?? 300}" w:lineRule="auto"/>`);
  if (opts.left || opts.hanging) {
    parts.push(`<w:ind w:left="${opts.left || 0}" w:hanging="${opts.hanging || 0}"/>`);
  }
  if (opts.align) parts.push(`<w:jc w:val="${opts.align}"/>`);
  return `<w:pPr>${parts.join("")}</w:pPr>`;
}

function paragraph(opts, runs) {
  return `<w:p>${pPr(opts)}${runs || '<w:r><w:t></w:t></w:r>'}</w:p>`;
}

function runXml(text, marks, options, ctx) {
  const code = Boolean(marks.code);
  const font = code ? "Consolas" : (options.font || "Georgia");
  const size = code ? 20 : (options.size || 22);
  const bold = marks.bold || options.bold;
  const italic = marks.italic || options.italic;
  const rPr = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`,
    bold ? "<w:b/>" : "",
    italic ? "<w:i/>" : "",
    marks.strike ? "<w:strike/>" : "",
    options.color ? `<w:color w:val="${options.color}"/>` : "",
    `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    marks.underline ? '<w:u w:val="single"/>' : "",
    code ? '<w:shd w:val="clear" w:color="auto" w:fill="F4F1EA"/>' : "",
  ].join("");
  const pieces = String(text ?? "").split("\n");
  let xml = "";
  pieces.forEach((piece, index) => {
    if (index > 0) xml += "<w:r><w:br/></w:r>";
    if (!piece && pieces.length > 1) return;
    const body = `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(piece)}</w:t></w:r>`;
    if (marks.href && isSafeUrl(marks.href)) {
      const id = ctx.linkId(marks.href);
      xml += `<w:hyperlink r:id="${id}">${body.replace("<w:rPr>", '<w:rPr><w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`;
    } else {
      xml += body;
    }
  });
  return xml;
}

function runs(inlines, ctx, options = {}) {
  const source = inlines && inlines.length ? inlines : [{ text: "" }];
  let xml = "";
  for (const inline of source) xml += runXml(inline.text || "", inline, options, ctx);
  return xml || "<w:r><w:t></w:t></w:r>";
}

function imageExtent(block, prefs) {
  const maxW = contentWidthIn(prefs) * 96;
  const maxH = contentHeightIn(prefs) * 96 * 0.85;
  const naturalW = block.width || maxW;
  const naturalH = block.height || Math.round(naturalW * 0.6);
  const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
  return {
    cx: Math.max(1, Math.round(naturalW * scale)) * 9525,
    cy: Math.max(1, Math.round(naturalH * scale)) * 9525,
  };
}

function drawingXml(relId, name, cx, cy, docId) {
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">`
    + `<wp:extent cx="${cx}" cy="${cy}"/>`
    + `<wp:effectExtent l="0" t="0" r="0" b="0"/>`
    + `<wp:docPr id="${docId}" name="Picture ${docId}"/>`
    + `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:pic><pic:nvPicPr><pic:cNvPr id="${docId}" name="${escapeXml(name)}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function parseDataUrl(url) {
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i.exec(url || "");
  if (!match) return null;
  const binary = atob(match[2].replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { ext: match[1].toLowerCase() === "png" ? "png" : "jpeg", bytes };
}

function borderXml(edges) {
  return `<w:pBdr>${edges}</w:pBdr>`;
}

function leftBorder() {
  return borderXml('<w:left w:val="single" w:sz="12" w:space="8" w:color="C8C4BC"/>');
}

function bottomBorder() {
  return borderXml('<w:bottom w:val="single" w:sz="6" w:space="1" w:color="C8C4BC"/>');
}

function cell(paragraphs, width, header) {
  const shd = header ? '<w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/>' : "";
  const body = paragraphs || paragraph({ after: 40, before: 0 }, "<w:r><w:t></w:t></w:r>");
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}`
    + `<w:tcMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar>`
    + `</w:tcPr>${body}</w:tc>`;
}

function tableXml(rowsXml, widths) {
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="D5D0C8"/>`)
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>`;
}

function rowXml(cells, header, split) {
  const flags = `${split ? "" : "<w:cantSplit/>"}${header ? "<w:tblHeader/>" : ""}`;
  return `<w:tr><w:trPr>${flags}</w:trPr>${cells}</w:tr>`;
}

function createContext(prefs) {
  let next = 1;
  const rels = [];
  const images = [];
  const links = new Map();
  const orderedNums = [];
  const rid = () => `rId${next++}`;
  const addRel = (type, target, external = false) => {
    const id = rid();
    rels.push({ id, type, target, external });
    return id;
  };
  addRel(`${REL}/styles`, "styles.xml");
  addRel(`${REL}/numbering`, "numbering.xml");
  addRel(`${REL}/settings`, "settings.xml");
  let footerId = null;
  if (prefs.pageNumbers) footerId = addRel(`${REL}/footer`, "footer1.xml");
  const bulletNumId = 1;
  return {
    prefs,
    rels,
    images,
    footerId,
    bulletNumId,
    orderedNums,
    linkId(url) {
      if (links.has(url)) return links.get(url);
      const id = addRel(`${REL}/hyperlink`, url, true);
      links.set(url, id);
      return id;
    },
    addImage(parsed) {
      const index = images.length + 1;
      const filename = `image${index}.${parsed.ext}`;
      const id = addRel(`${REL}/image`, `media/${filename}`);
      images.push({ name: `word/media/${filename}`, data: parsed.bytes, ext: parsed.ext });
      return { id, filename, docId: index };
    },
    newOrderedNum() {
      const numId = orderedNums.length + 2;
      orderedNums.push(numId);
      return numId;
    },
  };
}

function renderParagraphBlock(block, ctx, extra) {
  const text = inlineText(block.inlines);
  const short = isShortText(text, ctx.prefs);
  return paragraph({
    keepNext: Boolean(extra.keepNext),
    keepLines: short || Boolean(extra.keepLines),
    before: extra.before ?? 0,
    after: extra.after ?? 160,
    left: extra.left || 0,
    italic: false,
  }, runs(block.inlines, ctx, { italic: extra.italic, size: extra.size, font: extra.font }));
}

function renderHeadingBlock(block, ctx) {
  const level = Math.min(3, Math.max(1, Number(block.level) || 1));
  const sizes = { 1: 32, 2: 27, 3: 24 };
  const before = { 1: 280, 2: 240, 3: 200 };
  return paragraph({
    style: `Heading${level}`,
    keepNext: true,
    keepLines: true,
    before: before[level],
    after: 80,
  }, runs(block.inlines, ctx, { font: "Calibri", size: sizes[level], bold: true }));
}

function renderList(block, ctx, level) {
  const lvl = Math.min(2, level);
  const orderedId = block.ordered ? ctx._orderedId : null;
  let xml = "";
  for (const item of block.items || []) {
    const whole = fitsOnPage({ type: "list", ordered: block.ordered, todo: block.todo, items: [item] }, ctx.prefs);
    const prefix = block.todo
      ? runXml(item.checked ? "\u2611 " : "\u2610 ", {}, { font: "Segoe UI Symbol", size: 22 }, ctx)
      : "";
    const children = item.children || [];
    xml += paragraph({
      keepNext: whole && children.length > 0,
      keepLines: whole || isShortText(inlineText(item.inlines), ctx.prefs),
      after: 60,
      before: 0,
      numId: block.todo ? null : (block.ordered ? orderedId : ctx.bulletNumId),
      ilvl: lvl,
      left: block.todo ? 720 + lvl * 720 : 0,
      hanging: block.todo ? 360 : 0,
    }, prefix + runs(item.inlines, ctx));
    children.forEach((child, childIndex) => {
      xml += renderBlock(child, ctx, lvl + 1, { keepNext: whole && childIndex < children.length - 1 });
    });
  }
  return xml;
}

function renderBlocks(blocks, ctx, level, extra = {}) {
  let xml = "";
  (blocks || []).forEach((block, index) => {
    const keepNext = Boolean(extra.keepNext) && index < blocks.length - 1;
    xml += renderBlock(block, ctx, level, { keepNext });
  });
  return xml;
}

function shadedCellParagraphs(children, ctx, fill) {
  const inner = children && children.length
    ? renderBlocks(children, ctx, 0)
    : paragraph({ after: 40 }, runs([{ text: "" }], ctx));
  return { inner, fill };
}

function oneCellTable(inner, prefs, options) {
  const width = contentWidthTwip(prefs);
  const shd = options.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${options.fill}"/>` : "";
  const borders = options.quote
    ? `<w:tcBorders><w:left w:val="single" w:sz="12" w:space="0" w:color="C8C4BC"/><w:top w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>`
    : `<w:tcBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="E4DFD4"/><w:left w:val="single" w:sz="4" w:space="0" w:color="E4DFD4"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="E4DFD4"/><w:right w:val="single" w:sz="4" w:space="0" w:color="E4DFD4"/></w:tcBorders>`;
  const tc = `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}${borders}`
    + `<w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>`
    + `</w:tcPr>${inner}</w:tc>`;
  return tableXml(rowXml(tc, false, !options.cantSplit), [width]);
}

function renderTable(block, ctx) {
  const headers = block.headers || [];
  const body = block.rows || [];
  const columns = Math.max(headers.length, ...body.map((row) => row.length), 1);
  if (!headers.length && !body.length) return "";
  const total = contentWidthTwip(ctx.prefs);
  const width = Math.max(400, Math.floor(total / columns));
  const widths = Array.from({ length: columns }, () => width);
  let rows = "";
  if (headers.length) {
    let cells = "";
    for (let i = 0; i < columns; i += 1) {
      cells += cell(paragraph({ after: 40, before: 0 }, runs(headers[i] || [], ctx, { bold: true, font: "Calibri", size: 21 })), width, true);
    }
    rows += rowXml(cells, true, false);
  }
  for (const row of body) {
    const tall = (row || []).some((cellInlines) => !isShortText(inlineText(cellInlines), ctx.prefs) && inlineText(cellInlines).length > 500);
    let cells = "";
    for (let i = 0; i < (headers.length ? columns : row.length); i += 1) {
      cells += cell(paragraph({ after: 40, before: 0, keepLines: isShortText(inlineText((row || [])[i]), ctx.prefs) }, runs((row || [])[i] || [], ctx, { size: 21 })), width, false);
    }
    rows += rowXml(cells, false, tall);
  }
  return tableXml(rows, widths);
}

function renderImage(block, ctx, extra) {
  const parsed = parseDataUrl(block.dataUrl);
  if (!parsed) return paragraph({ keepLines: true }, runs([{ text: "Image (could not be embedded)", italic: true }], ctx, { italic: true, color: "5E5A54" }));
  const image = ctx.addImage(parsed);
  const extent = imageExtent(block, ctx.prefs);
  const hasCaption = block.caption && block.caption.length;
  let xml = paragraph({
    keepNext: Boolean(hasCaption) || Boolean(extra.keepNext),
    keepLines: true,
    after: hasCaption ? 40 : 120,
  }, drawingXml(image.id, image.filename, extent.cx, extent.cy, image.docId));
  if (hasCaption) {
    xml += paragraph({
      keepNext: Boolean(extra.keepNext),
      keepLines: true,
      after: 140,
    }, runs(block.caption, ctx, { font: "Calibri", size: 19, color: "4E4A44" }));
  }
  return xml;
}

function renderCode(block, ctx, extra) {
  const fits = fitsOnPage(block, ctx.prefs);
  const lang = block.language
    ? runXml(block.language, { bold: true }, { font: "Calibri", size: 18, bold: true, color: "4E4A44" }, ctx) + "<w:r><w:br/></w:r>"
    : "";
  const code = runXml(block.text || "", { code: true }, { font: "Consolas", size: 19 }, ctx);
  const inner = paragraph({ keepLines: fits, keepNext: Boolean(extra.keepNext), after: 40, before: 0 }, lang + code);
  return oneCellTable(inner, ctx.prefs, { fill: "F6F4F0", cantSplit: fits });
}

function renderCallout(block, ctx, extra) {
  const fits = fitsOnPage(block, ctx.prefs);
  const icon = block.icon ? runXml(`${block.icon} `, {}, { font: "Segoe UI Emoji", size: 22 }, ctx) : "";
  const children = (block.children || []).map((child, index) => {
    if (index === 0 && child.type === "paragraph") {
      return paragraph({
        keepLines: fits || isShortText(inlineText(child.inlines), ctx.prefs),
        keepNext: fits && index < block.children.length - 1,
        after: 80,
      }, icon + runs(child.inlines, ctx));
    }
    return renderBlock(child, ctx, 0, { keepNext: fits && index < block.children.length - 1 });
  }).join("");
  const inner = children || paragraph({ keepLines: true }, icon || runs([{ text: "" }], ctx));
  return oneCellTable(inner, ctx.prefs, { fill: "F4F1EA", cantSplit: fits && !extra.keepNext ? fits : fits });
}

function renderQuote(block, ctx) {
  const fits = fitsOnPage(block, ctx.prefs);
  if (fits) {
    const inner = renderBlocks(block.children || [], ctx, 0) || paragraph({}, runs([{ text: "" }], ctx));
    return oneCellTable(inner, ctx.prefs, { fill: "FFFFFF", cantSplit: true, quote: true });
  }
  return (block.children || []).map((child) => {
    if (child.type === "paragraph") {
      return paragraph({
        keepLines: isShortText(inlineText(child.inlines), ctx.prefs),
        left: 200,
        border: leftBorder(),
      }, runs(child.inlines, ctx, { italic: true }));
    }
    return renderBlock(child, ctx, 0, {});
  }).join("");
}

function renderToggle(block, ctx, extra) {
  const mark = block.collapsed ? [ { text: " (collapsed)", italic: true } ] : [];
  const summary = (block.summary || []).concat(mark);
  const hasBody = !block.collapsed && (block.children || []).length > 0;
  let xml = paragraph({
    keepNext: hasBody || Boolean(extra.keepNext),
    keepLines: true,
    before: 80,
    after: 60,
  }, runXml("\u25B8 ", {}, { font: "Segoe UI Symbol", size: 22 }, ctx) + runs(summary, ctx, { bold: true }));
  if (hasBody) xml += renderBlocks(block.children, ctx, 0, {});
  return xml;
}

function renderLink(block, ctx, extra) {
  const title = block.title || block.url || "Link";
  const inlines = [{ text: title, href: block.url }];
  let xml = paragraph({
    keepNext: Boolean(block.description) || Boolean(extra.keepNext),
    keepLines: true,
    after: block.description ? 20 : 140,
  }, runs(inlines, ctx));
  if (block.description) {
    xml += paragraph({ keepLines: true, after: 40 }, runs([{ text: block.description, italic: true }], ctx, { italic: true, color: "4E4A44", size: 20 }));
  }
  if (block.url && block.url !== title) {
    xml += paragraph({ keepLines: true, keepNext: Boolean(extra.keepNext), after: 140 }, runs([{ text: block.url }], ctx, { font: "Calibri", size: 18, color: "5E5A54" }));
  }
  return xml;
}

function renderBlock(block, ctx, level, extra = {}) {
  if (!block) return "";
  switch (block.type) {
    case "heading":
      return renderHeadingBlock(block, ctx);
    case "paragraph":
      return renderParagraphBlock(block, ctx, extra);
    case "list": {
      if (block.ordered) ctx._orderedId = ctx.newOrderedNum();
      const xml = renderList(block, ctx, level);
      ctx._orderedId = null;
      return xml;
    }
    case "toggle":
      return renderToggle(block, ctx, extra);
    case "callout":
      return renderCallout(block, ctx, extra);
    case "quote":
      return renderQuote(block, ctx);
    case "code":
      return renderCode(block, ctx, extra);
    case "table":
      return renderTable(block, ctx);
    case "image":
      return renderImage(block, ctx, extra);
    case "linkCard":
      return renderLink(block, ctx, extra);
    case "divider":
      return paragraph({ before: 120, after: 120, border: bottomBorder(), keepNext: Boolean(extra.keepNext) }, "<w:r><w:t></w:t></w:r>");
    case "equation":
      return paragraph({ keepLines: true, keepNext: Boolean(extra.keepNext) }, runs([{ text: block.text || "", code: true }], ctx));
    case "placeholder":
      return paragraph({ keepLines: true, keepNext: Boolean(extra.keepNext) }, runs([{ text: block.text || "Unsupported block", italic: true }], ctx, { italic: true, color: "5E5A54" }));
    default:
      return "";
  }
}

function stylesXml() {
  const heading = (id, name, size, before, outline) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${outline}"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/><w:widowControl/></w:pPr></w:pPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
  <w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="0" w:after="200"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>
  ${heading("Heading1", "heading 1", 32, 280, 0)}
  ${heading("Heading2", "heading 2", 27, 240, 1)}
  ${heading("Heading3", "heading 3", 24, 200, 2)}
  <w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;
}

function numberingXml(orderedNums) {
  const bulletLevel = (ilvl, left, glyph) => `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${glyph}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:hint="default"/></w:rPr></w:lvl>`;
  const numberLevel = (ilvl, left, text) => `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr></w:lvl>`;
  const nums = [`<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`]
    .concat(orderedNums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/></w:num>`))
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${bulletLevel(0, 720, "\u2022")}${bulletLevel(1, 1440, "\u25E6")}${bulletLevel(2, 2160, "\u2013")}</w:abstractNum>
  <w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${numberLevel(0, 720, "%1.")}${numberLevel(1, 1440, "%2.")}${numberLevel(2, 2160, "%3.")}</w:abstractNum>
  ${nums}
</w:numbering>`;
}

function sectionXml(prefs, footerId) {
  const size = pageSizeInches(prefs.pageSize);
  const margin = twip(prefs.marginInches);
  const footer = twip(Math.min(0.3, Math.max(0.15, prefs.marginInches - 0.15)));
  const footerRef = footerId ? `<w:footerReference w:type="default" r:id="${footerId}"/>` : "";
  const width = prefs.pageSize === "a4" ? 11906 : twip(size.width);
  const height = prefs.pageSize === "a4" ? 16838 : twip(size.height);
  return `<w:sectPr>${footerRef}<w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="${footer}" w:footer="${footer}" w:gutter="0"/><w:pgNumType w:start="1"/></w:sectPr>`;
}

function documentXml(body, prefs, footerId) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>${body}${sectionXml(prefs, footerId)}</w:body>
</w:document>`;
}

function relsXml(rels) {
  const items = rels.map((rel) => {
    const mode = rel.external ? ' TargetMode="External"' : "";
    return `<Relationship Id="${rel.id}" Type="${escapeXml(rel.type)}" Target="${escapeXml(rel.target)}"${mode}/>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG}">${items}</Relationships>`;
}

function contentTypesXml(images, pageNumbers) {
  const extras = images.map((image) => image.ext).filter((ext, index, list) => list.indexOf(ext) === index);
  const defaults = extras.map((ext) => {
    const type = ext === "png" ? "image/png" : "image/jpeg";
    return `<Default Extension="${ext}" ContentType="${type}"/>`;
  }).join("");
  const footer = pageNumbers ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${defaults}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  ${footer}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;
}

function footerXml() {
  const fonts = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="555555"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p><w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr>${fonts}</w:rPr><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>
    <w:r><w:rPr>${fonts}</w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
    <w:r><w:rPr>${fonts}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>
  </w:p>
</w:ftr>`;
}

function coreXml(title) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>Notion Export</dc:creator>
</cp:coreProperties>`;
}

function appXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Notion Export</Application></Properties>`;
}

function packageRels() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG}">
  <Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="${PKG}/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;
}

const encoder = new TextEncoder();
const xml = (value) => encoder.encode(value);

export async function buildDocx(model, prefs) {
  const ctx = createContext(prefs);
  const title = model.title || "Untitled";
  let body = paragraph({
    style: "Title",
    keepNext: true,
    keepLines: true,
    before: 0,
    after: 200,
  }, runs([{ text: title, bold: true }], ctx, { font: "Calibri", size: 36, bold: true }));
  body += renderBlocks(model.blocks || [], ctx, 0, {});
  const files = [
    { name: "[Content_Types].xml", data: xml(contentTypesXml(ctx.images, prefs.pageNumbers)) },
    { name: "_rels/.rels", data: xml(packageRels()) },
    { name: "docProps/core.xml", data: xml(coreXml(title)) },
    { name: "docProps/app.xml", data: xml(appXml()) },
    { name: "word/document.xml", data: xml(documentXml(body, prefs, ctx.footerId)) },
    { name: "word/styles.xml", data: xml(stylesXml()) },
    { name: "word/numbering.xml", data: xml(numberingXml(ctx.orderedNums)) },
    { name: "word/settings.xml", data: xml('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>') },
    { name: "word/_rels/document.xml.rels", data: xml(relsXml(ctx.rels)) },
    ...ctx.images,
  ];
  if (prefs.pageNumbers) files.push({ name: "word/footer1.xml", data: xml(footerXml()) });
  return zipStore(files);
}

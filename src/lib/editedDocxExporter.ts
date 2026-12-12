import JSZip from 'jszip';
import type {
  EditableDocumentSnapshot,
  EditableMarginsMm,
  EditablePageOrientation,
  EditablePageSize,
} from '../types';
import {
  isSafeUrl,
  normalizeHexColor,
  parseCssLengthPt,
  parseCssLengthPx,
  parseEditorHtmlToAst,
  type HtmlAstNode,
  type HtmlElementNode,
} from './editorHtmlAst';
import {getPageDimensionsMm} from './editableDocModel';

const MM_TO_TWIPS = 56.6929133858;
const PX_TO_EMU = 9525;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hasBanglaChars(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

function mmToTwips(mm: number): number {
  return Math.max(0, Math.round(mm * MM_TO_TWIPS));
}

function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface RunFormatting {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontFamily?: string;
  sizePt?: number;
  colorHex?: string;
  highlightHex?: string;
  href?: string;
}

interface ExporterContext {
  zip: JSZip;
  nextRelNum: number;
  nextImageNum: number;
  addedExtensions: Set<string>;
  newRelationships: Array<{
    id: string;
    type: string;
    target: string;
    targetMode?: 'External';
  }>;
  seenDataImages: Map<string, string>; // dataUrl -> rId
  seenLinks: Map<string, string>; // url -> rId
}

function registerExternalLink(ctx: ExporterContext, url: string): string | null {
  if (!isSafeUrl(url, false)) return null;
  const existing = ctx.seenLinks.get(url);
  if (existing) return existing;
  const id = `rId${ctx.nextRelNum++}`;
  ctx.seenLinks.set(url, id);
  ctx.newRelationships.push({
    id,
    type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
    target: url,
    targetMode: 'External',
  });
  return id;
}

function registerDataImage(
  ctx: ExporterContext,
  dataUrl: string,
): {rId: string; imgIndex: number} | null {
  const existing = ctx.seenDataImages.get(dataUrl);
  if (existing) {
    return {rId: existing, imgIndex: ctx.nextImageNum++};
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif);base64,([a-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const bytes = base64ToUint8Array(match[2]);
  const imgIndex = ctx.nextImageNum++;
  const fileName = `editor_img_${imgIndex}.${ext}`;
  ctx.zip.file(`word/media/${fileName}`, bytes);
  ctx.addedExtensions.add(ext);
  const rId = `rId${ctx.nextRelNum++}`;
  ctx.seenDataImages.set(dataUrl, rId);
  ctx.newRelationships.push({
    id: rId,
    type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
    target: `media/${fileName}`,
  });
  return {rId, imgIndex};
}

function mapFontName(raw: string | undefined): {ascii: string; cs: string} {
  if (!raw) return {ascii: 'Calibri', cs: 'Nirmala UI'};
  const cleaned = raw.replace(/['"]/g, '').split(',')[0].trim();
  if (!cleaned) return {ascii: 'Calibri', cs: 'Nirmala UI'};
  if (/noto sans bengali|nirmala|kalpurush|solaiman|vrinda/i.test(cleaned)) {
    return {ascii: cleaned, cs: cleaned};
  }
  return {ascii: cleaned, cs: 'Nirmala UI'};
}

function buildRunPropsXml(fmt: RunFormatting, text: string): string {
  const {ascii, cs} = mapFontName(fmt.fontFamily);
  const effectiveCs = hasBanglaChars(text) && cs === 'Nirmala UI' ? 'Nirmala UI' : cs;
  const szHalfPt = Math.max(12, Math.min(144, Math.round((fmt.sizePt || 10) * 2)));
  const color = fmt.colorHex || (fmt.href ? '2563EB' : '14202E');
  const underline = fmt.underline || Boolean(fmt.href);

  const parts: string[] = [
    `<w:rFonts w:ascii="${escapeXml(ascii)}" w:hAnsi="${escapeXml(ascii)}" w:cs="${escapeXml(effectiveCs)}"/>`,
  ];
  if (fmt.bold) parts.push('<w:b/><w:bCs/>');
  if (fmt.italic) parts.push('<w:i/><w:iCs/>');
  if (underline) parts.push('<w:u w:val="single"/>');
  if (fmt.strike) parts.push('<w:strike/>');
  parts.push(`<w:color w:val="${color}"/>`);
  parts.push(`<w:sz w:val="${szHalfPt}"/><w:szCs w:val="${szHalfPt}"/>`);
  if (fmt.highlightHex) {
    parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${fmt.highlightHex}"/>`);
  }
  return `<w:rPr>${parts.join('')}</w:rPr>`;
}

function mergeFormatting(parent: RunFormatting, el: HtmlElementNode): RunFormatting {
  const next: RunFormatting = {...parent};
  const tag = el.tag;
  if (tag === 'strong' || tag === 'b' || tag === 'th') next.bold = true;
  if (tag === 'em' || tag === 'i' || tag === 'figcaption') next.italic = true;
  if (tag === 'u') next.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') next.strike = true;
  if (tag === 'a' && el.attrs.href) next.href = el.attrs.href;
  if (tag === 'mark') next.highlightHex = next.highlightHex || 'FEF08A';

  if (tag === 'h1') {
    next.bold = true;
    next.sizePt = 18;
    next.colorHex = next.colorHex || '0F3557';
  } else if (tag === 'h2') {
    next.bold = true;
    next.sizePt = 14;
    next.colorHex = next.colorHex || '0F3557';
  } else if (tag === 'h3') {
    next.bold = true;
    next.sizePt = 11.5;
    next.colorHex = next.colorHex || '0F3557';
  } else if (tag === 'h4') {
    next.bold = true;
    next.sizePt = 10.5;
    next.colorHex = next.colorHex || '0F3557';
  }

  const s = el.styles;
  if (s['font-weight']) {
    const fw = s['font-weight'].toLowerCase();
    if (fw === 'bold' || fw === 'bolder' || parseInt(fw, 10) >= 600) next.bold = true;
    else if (fw === 'normal' || parseInt(fw, 10) < 600) next.bold = false;
  }
  if (s['font-style']) {
    next.italic = s['font-style'].toLowerCase() === 'italic';
  }
  if (s['text-decoration']) {
    const td = s['text-decoration'].toLowerCase();
    if (td.includes('underline')) next.underline = true;
    if (td.includes('line-through')) next.strike = true;
    if (td === 'none') {
      next.underline = false;
      next.strike = false;
    }
  }
  if (s['font-family']) next.fontFamily = s['font-family'];
  const parsedPt = parseCssLengthPt(s['font-size']);
  if (parsedPt) next.sizePt = parsedPt;
  const colorHex = normalizeHexColor(s['color'] || el.attrs.color);
  if (colorHex) next.colorHex = colorHex;

  // Inline background-color acts as text highlight when not a block/table cell
  if (
    ['span', 'font', 'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'a'].includes(tag) &&
    s['background-color']
  ) {
    const bgHex = normalizeHexColor(s['background-color']);
    if (bgHex) next.highlightHex = bgHex;
  }
  if (tag === 'font' && el.attrs.face) next.fontFamily = el.attrs.face;
  if (tag === 'font' && el.attrs.size) {
    const szMap: Record<string, number> = {
      '1': 8,
      '2': 10,
      '3': 12,
      '4': 14,
      '5': 18,
      '6': 24,
      '7': 36,
    };
    if (szMap[el.attrs.size]) next.sizePt = szMap[el.attrs.size];
  }
  return next;
}

function buildImageRunXml(
  ctx: ExporterContext,
  imgEl: HtmlElementNode,
  maxContentWidthTwips: number,
): string {
  const src = imgEl.attrs.src || '';
  const registered = registerDataImage(ctx, src);
  if (!registered) return '';

  const maxWidthPx = Math.max(80, Math.round(maxContentWidthTwips / 15));
  let wPx =
    parseCssLengthPx(imgEl.styles.width) ||
    parseCssLengthPx(imgEl.attrs.width) ||
    280;
  let hPx =
    parseCssLengthPx(imgEl.styles.height) ||
    parseCssLengthPx(imgEl.attrs.height) ||
    0;

  if (wPx > maxWidthPx) {
    const ratio = maxWidthPx / wPx;
    wPx = maxWidthPx;
    if (hPx > 0) hPx = hPx * ratio;
  }
  if (hPx <= 0) {
    hPx = Math.round(wPx * 0.65);
  }

  const cx = Math.max(95250, Math.round(wPx * PX_TO_EMU));
  const cy = Math.max(95250, Math.round(hPx * PX_TO_EMU));
  const docId = registered.imgIndex;
  const rId = registered.rId;
  const wrap = imgEl.attrs['data-wrap'] || imgEl.styles.float || 'inline';

  const graphicXml = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docId}" name="Picture ${docId}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;

  if (wrap === 'left' || wrap === 'right') {
    const horizAlign = wrap === 'right' ? 'right' : 'left';
    return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${horizAlign}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="${docId}" name="Picture ${docId}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>${graphicXml}</wp:anchor></w:drawing></w:r>`;
  }

  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docId}" name="Picture ${docId}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>${graphicXml}</wp:inline></w:drawing></w:r>`;
}

function renderInlineAst(
  ctx: ExporterContext,
  nodes: HtmlAstNode[],
  fmt: RunFormatting,
  maxWidthTwips: number,
): string {
  const chunks: string[] = [];
  for (const node of nodes) {
    if (node.type === 'text') {
      const txt = node.text.replace(/\r/g, '');
      if (!txt) continue;
      const lines = txt.split('\n');
      const runInner = lines
        .map((ln, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(ln)}</w:t>`)
        .join('');
      const runXml = `<w:r>${buildRunPropsXml(fmt, txt)}${runInner}</w:r>`;
      if (fmt.href) {
        const linkRId = registerExternalLink(ctx, fmt.href);
        if (linkRId) {
          chunks.push(`<w:hyperlink r:id="${linkRId}" w:history="1">${runXml}</w:hyperlink>`);
        } else {
          chunks.push(runXml);
        }
      } else {
        chunks.push(runXml);
      }
      continue;
    }

    if (node.tag === 'br') {
      chunks.push('<w:r><w:br/></w:r>');
      continue;
    }

    if (node.tag === 'img') {
      chunks.push(buildImageRunXml(ctx, node, maxWidthTwips));
      continue;
    }

    const merged = mergeFormatting(fmt, node);
    chunks.push(renderInlineAst(ctx, node.children, merged, maxWidthTwips));
  }
  return chunks.join('');
}

interface ParagraphOpts {
  align?: 'left' | 'center' | 'right' | 'both';
  indentTwips?: number;
  hangingTwips?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  line240?: number;
  bgHex?: string;
  borderBottom?: {color: string; sz: number};
  borderBox?: {color: string; sz: number; style: string};
  pageBreakBefore?: boolean;
  prefixRunXml?: string;
}

function parseParagraphOptsFromEl(el: HtmlElementNode, inheritedAlign?: string): ParagraphOpts {
  const opts: ParagraphOpts = {};
  const align = (el.styles['text-align'] || el.attrs.align || inheritedAlign || '').toLowerCase();
  if (align === 'center') opts.align = 'center';
  else if (align === 'right') opts.align = 'right';
  else if (align === 'justify') opts.align = 'both';
  else if (align === 'left') opts.align = 'left';

  const mlPx = parseCssLengthPx(el.styles['margin-left']) || parseCssLengthPx(el.styles['padding-left']);
  if (mlPx && mlPx > 0) {
    opts.indentTwips = Math.round(mlPx * 15);
  }

  const lh = el.styles['line-height'];
  if (lh) {
    const num = parseFloat(lh);
    if (Number.isFinite(num) && num > 0.5 && num <= 4) {
      opts.line240 = Math.round(num * 240);
    }
  }

  const bg = normalizeHexColor(el.styles['background-color']);
  if (bg) opts.bgHex = bg;

  const bb = el.styles['border-bottom'];
  if (bb) {
    const parts = bb.trim().split(/\s+/);
    const px = parseCssLengthPx(parts[0]) || 1;
    const color = normalizeHexColor(parts[parts.length - 1]) || 'CBD5E1';
    opts.borderBottom = {color, sz: Math.max(4, Math.min(36, Math.round(px * 6)))};
  }
  return opts;
}

function wrapParagraphXml(
  inlineXml: string,
  opts: ParagraphOpts,
  consumePageBreak?: {pending: boolean},
): string {
  const pPr: string[] = [];
  if (opts.pageBreakBefore || consumePageBreak?.pending) {
    pPr.push('<w:pageBreakBefore/>');
    if (consumePageBreak) consumePageBreak.pending = false;
  }

  if (opts.borderBox || opts.borderBottom) {
    const bdrParts: string[] = [];
    if (opts.borderBox) {
      const val = opts.borderBox.style === 'dashed' ? 'dashed' : opts.borderBox.style === 'double' ? 'double' : 'single';
      const tag = `w:val="${val}" w:sz="${opts.borderBox.sz}" w:space="6" w:color="${opts.borderBox.color}"`;
      bdrParts.push(`<w:top ${tag}/><w:left ${tag}/><w:bottom ${tag}/><w:right ${tag}/>`);
    } else if (opts.borderBottom) {
      bdrParts.push(
        `<w:bottom w:val="single" w:sz="${opts.borderBottom.sz}" w:space="4" w:color="${opts.borderBottom.color}"/>`,
      );
    }
    pPr.push(`<w:pBdr>${bdrParts.join('')}</w:pBdr>`);
  }

  if (opts.bgHex) {
    pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${opts.bgHex}"/>`);
  }

  if (opts.indentTwips || opts.hangingTwips) {
    pPr.push(
      `<w:ind w:left="${opts.indentTwips || 0}"${
        opts.hangingTwips ? ` w:hanging="${opts.hangingTwips}"` : ''
      }/>`,
    );
  }

  pPr.push(
    `<w:spacing w:before="${opts.spaceBefore ?? 40}" w:after="${opts.spaceAfter ?? 80}" w:line="${
      opts.line240 ?? 276
    }" w:lineRule="auto"/>`,
  );

  if (opts.align) {
    pPr.push(`<w:jc w:val="${opts.align}"/>`);
  }

  return `<w:p><w:pPr>${pPr.join('')}</w:pPr>${opts.prefixRunXml || ''}${inlineXml}</w:p>`;
}

function mapBorderStyle(raw: string | undefined): string {
  const s = (raw || 'solid').toLowerCase();
  if (s === 'none') return 'none';
  if (s === 'dashed') return 'dashed';
  if (s === 'dotted') return 'dotted';
  if (s === 'double') return 'double';
  return 'single';
}

function renderTableElToOoxml(
  ctx: ExporterContext,
  tableEl: HtmlElementNode,
  maxWidthTwips: number,
  consumePageBreak: {pending: boolean},
): string {
  interface RawCell {
    el: HtmlElementNode;
    isHeader: boolean;
    colSpan: number;
    rowSpan: number;
  }

  const rowsList: Array<{trEl: HtmlElementNode; isHeader: boolean; cells: RawCell[]}> = [];

  const collectRows = (container: HtmlElementNode, inThead: boolean) => {
    for (const ch of container.children) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'thead') collectRows(ch, true);
      else if (ch.tag === 'tbody' || ch.tag === 'tfoot') collectRows(ch, false);
      else if (ch.tag === 'tr') {
        const cells: RawCell[] = [];
        for (const c of ch.children) {
          if (c.type === 'element' && (c.tag === 'td' || c.tag === 'th')) {
            const cs = Math.max(1, parseInt(c.attrs.colspan || '1', 10) || 1);
            const rs = Math.max(1, parseInt(c.attrs.rowspan || '1', 10) || 1);
            cells.push({
              el: c,
              isHeader: inThead || c.tag === 'th',
              colSpan: cs,
              rowSpan: rs,
            });
          }
        }
        if (cells.length > 0) {
          rowsList.push({trEl: ch, isHeader: inThead, cells});
        }
      }
    }
  };
  collectRows(tableEl, false);
  if (rowsList.length === 0) return '';

  // Build logical occupation grid so colSpan/rowSpan emit exact Word grid slots
  type GridSlot =
    | {kind: 'start'; cell: RawCell}
    | {kind: 'vmerge'; colSpan: number; bgHex: string; borderColor: string; borderStyle: string; borderSz: number}
    | {kind: 'hcovered'};

  const grid: GridSlot[][] = [];
  let maxCols = 0;

  for (let r = 0; r < rowsList.length; r++) {
    if (!grid[r]) grid[r] = [];
    let cPtr = 0;
    for (const cell of rowsList[r].cells) {
      while (grid[r][cPtr]) cPtr++;
      grid[r][cPtr] = {kind: 'start', cell};
      for (let dc = 1; dc < cell.colSpan; dc++) {
        grid[r][cPtr + dc] = {kind: 'hcovered'};
      }
      const bgHex = normalizeHexColor(cell.el.styles['background-color']) || '';
      const borderColor = normalizeHexColor(tableEl.attrs['data-border-color']) || 'BFC8D2';
      const borderStyle = mapBorderStyle(tableEl.attrs['data-border-style']);
      const borderPx = parseFloat(tableEl.attrs['data-border-width'] || '1') || 1;
      const borderSz = borderStyle === 'none' ? 0 : Math.max(4, Math.min(36, Math.round(borderPx * 6)));

      for (let dr = 1; dr < cell.rowSpan; dr++) {
        if (!grid[r + dr]) grid[r + dr] = [];
        grid[r + dr][cPtr] = {
          kind: 'vmerge',
          colSpan: cell.colSpan,
          bgHex,
          borderColor,
          borderStyle,
          borderSz,
        };
        for (let dc = 1; dc < cell.colSpan; dc++) {
          grid[r + dr][cPtr + dc] = {kind: 'hcovered'};
        }
      }
      cPtr += cell.colSpan;
      if (cPtr > maxCols) maxCols = cPtr;
    }
  }

  if (maxCols === 0) return '';

  // Derive column widths from first non-spanned row styles or even split
  const colWeights: number[] = new Array(maxCols).fill(0);
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < maxCols; c++) {
      const slot = grid[r]?.[c];
      if (slot?.kind === 'start' && slot.cell.colSpan === 1 && colWeights[c] === 0) {
        const wStr = slot.cell.el.styles.width || '';
        if (wStr.endsWith('%')) {
          const pct = parseFloat(wStr);
          if (Number.isFinite(pct) && pct > 0) colWeights[c] = pct;
        } else {
          const px = parseCssLengthPx(wStr);
          if (px && px > 0) colWeights[c] = (px / (maxWidthTwips / 15)) * 100;
        }
      }
    }
  }

  const assignedTotal = colWeights.reduce((a, b) => a + b, 0);
  const unassignedCount = colWeights.filter((w) => w <= 0).length;
  if (unassignedCount > 0) {
    const fallbackPct = assignedTotal < 95 ? (100 - assignedTotal) / unassignedCount : 100 / maxCols;
    for (let c = 0; c < maxCols; c++) {
      if (colWeights[c] <= 0) colWeights[c] = fallbackPct;
    }
  }
  const weightSum = colWeights.reduce((a, b) => a + b, 0) || maxCols;
  const colWidthsTwips = colWeights.map((w) => Math.max(400, Math.round((maxWidthTwips * w) / weightSum)));
  const widthDiff = maxWidthTwips - colWidthsTwips.reduce((a, b) => a + b, 0);
  colWidthsTwips[0] += widthDiff;

  const tblBorderStyle = mapBorderStyle(
    tableEl.attrs['data-border-style'] || (tableEl.styles.border === 'none' ? 'none' : 'solid'),
  );
  const tblBorderPx = parseFloat(tableEl.attrs['data-border-width'] || '1') || 1;
  const tblBorderSz = tblBorderStyle === 'none' ? 0 : Math.max(4, Math.min(36, Math.round(tblBorderPx * 6)));
  const tblBorderColor =
    normalizeHexColor(tableEl.attrs['data-border-color']) ||
    normalizeHexColor(tableEl.styles['border-color']) ||
    'BFC8D2';
  const repeatHeader = tableEl.attrs['data-repeat-header'] === 'true';

  const makeBorderDef = (style: string, sz: number, color: string) =>
    style === 'none' || sz === 0
      ? '<w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>'
      : `<w:top w:val="${style}" w:sz="${sz}" w:space="0" w:color="${color}"/><w:left w:val="${style}" w:sz="${sz}" w:space="0" w:color="${color}"/><w:bottom w:val="${style}" w:sz="${sz}" w:space="0" w:color="${color}"/><w:right w:val="${style}" w:sz="${sz}" w:space="0" w:color="${color}"/><w:insideH w:val="${style}" w:sz="${sz}" w:space="0" w:color="D5DCE5"/><w:insideV w:val="${style}" w:sz="${sz}" w:space="0" w:color="D5DCE5"/>`;

  const tblRowsXml = rowsList
    .map((rowMeta, rIdx) => {
      const trPrParts: string[] = ['<w:cantSplit/>'];
      if (rowMeta.isHeader || (repeatHeader && rIdx === 0)) {
        trPrParts.push('<w:tblHeader/>');
      }
      const rowHeightPx =
        parseCssLengthPx(rowMeta.trEl.styles.height) ||
        parseCssLengthPx(rowMeta.trEl.attrs['data-row-height']);
      if (rowHeightPx && rowHeightPx > 12) {
        trPrParts.push(`<w:trHeight w:val="${Math.round(rowHeightPx * 15)}"/>`);
      }

      const cellsXml: string[] = [];
      for (let c = 0; c < maxCols; c++) {
        const slot = grid[rIdx]?.[c];
        if (!slot || slot.kind === 'hcovered') continue;

        if (slot.kind === 'vmerge') {
          let spanW = 0;
          for (let k = 0; k < slot.colSpan; k++) spanW += colWidthsTwips[c + k] || 800;
          const tcPr = [
            `<w:tcW w:w="${spanW}" w:type="dxa"/>`,
            slot.colSpan > 1 ? `<w:gridSpan w:val="${slot.colSpan}"/>` : '',
            '<w:vMerge/>',
            slot.bgHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${slot.bgHex}"/>` : '',
          ]
            .filter(Boolean)
            .join('');
          cellsXml.push(`<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p/></w:tc>`);
          continue;
        }

        const {cell} = slot;
        let spanW = 0;
        for (let k = 0; k < cell.colSpan; k++) spanW += colWidthsTwips[c + k] || 800;

        const cellBg =
          normalizeHexColor(cell.el.styles['background-color']) ||
          normalizeHexColor(rowMeta.trEl.styles['background-color']) ||
          (cell.isHeader ? '0F3557' : '');

        const tcPrParts: string[] = [`<w:tcW w:w="${spanW}" w:type="dxa"/>`];
        if (cell.colSpan > 1) tcPrParts.push(`<w:gridSpan w:val="${cell.colSpan}"/>`);
        if (cell.rowSpan > 1) tcPrParts.push('<w:vMerge w:val="restart"/>');
        if (cellBg) tcPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${cellBg}"/>`);

        // Optional per-cell border override
        if (cell.el.styles.border) {
          const bParts = cell.el.styles.border.split(/\s+/);
          const bPx = parseCssLengthPx(bParts[0]) || 1;
          const bStyle = mapBorderStyle(bParts[1]);
          const bCol = normalizeHexColor(bParts[2]) || tblBorderColor;
          const bSz = bStyle === 'none' ? 0 : Math.max(4, Math.min(36, Math.round(bPx * 6)));
          const side =
            bStyle === 'none'
              ? 'w:val="none"'
              : `w:val="${bStyle}" w:sz="${bSz}" w:space="0" w:color="${bCol}"`;
          tcPrParts.push(
            `<w:tcBorders><w:top ${side}/><w:left ${side}/><w:bottom ${side}/><w:right ${side}/></w:tcBorders>`,
          );
        }

        tcPrParts.push(
          '<w:tcMar><w:top w:w="75" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar>',
        );

        const baseCellFmt: RunFormatting = {
          bold: cell.isHeader,
          sizePt: 9,
          colorHex: cell.isHeader ? 'FFFFFF' : '14202E',
        };
        const mergedCellFmt = mergeFormatting(baseCellFmt, cell.el);
        const cellAlign = (cell.el.styles['text-align'] || (cell.isHeader ? 'left' : '')).toLowerCase();
        const innerBlocks = renderContainerChildren(
          ctx,
          cell.el.children,
          mergedCellFmt,
          spanW - 200,
          {pending: false},
          cellAlign,
        );

        cellsXml.push(
          `<w:tc><w:tcPr>${tcPrParts.join('')}</w:tcPr>${innerBlocks || '<w:p/>'}</w:tc>`,
        );
      }
      return `<w:tr><w:trPr>${trPrParts.join('')}</w:trPr>${cellsXml.join('')}</w:tr>`;
    })
    .join('');

  const breakPara = consumePageBreak.pending
    ? (() => {
        consumePageBreak.pending = false;
        return '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>';
      })()
    : '';

  return `${breakPara}<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${maxWidthTwips}" w:type="dxa"/>
      <w:tblBorders>${makeBorderDef(tblBorderStyle, tblBorderSz, tblBorderColor)}</w:tblBorders>
    </w:tblPr>
    <w:tblGrid>${colWidthsTwips.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>
    ${tblRowsXml}
  </w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>`;
}

function renderListElToOoxml(
  ctx: ExporterContext,
  listEl: HtmlElementNode,
  fmt: RunFormatting,
  maxWidthTwips: number,
  consumePageBreak: {pending: boolean},
  ordered: boolean,
  depth = 0,
): string {
  const chunks: string[] = [];
  let itemNum = 1;
  for (const ch of listEl.children) {
    if (ch.type !== 'element' || ch.tag !== 'li') continue;
    const liFmt = mergeFormatting(fmt, ch);
    const liOpts = parseParagraphOptsFromEl(ch);
    const leftTwips = 420 + depth * 320;
    const markerText = ordered ? `${itemNum++}.  ` : '•  ';
    const markerColor = ordered ? liFmt.colorHex || '0F3557' : 'F26A10';
    const prefixRunXml = `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:b/><w:color w:val="${markerColor}"/><w:sz w:val="${Math.round(
      (liFmt.sizePt || 10) * 2,
    )}"/><w:szCs w:val="${Math.round((liFmt.sizePt || 10) * 2)}"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      markerText,
    )}</w:t></w:r>`;

    const inlineNodes: HtmlAstNode[] = [];
    const nestedLists: HtmlElementNode[] = [];
    for (const sub of ch.children) {
      if (sub.type === 'element' && (sub.tag === 'ul' || sub.tag === 'ol')) {
        nestedLists.push(sub);
      } else {
        inlineNodes.push(sub);
      }
    }

    const inlineXml = renderInlineAst(ctx, inlineNodes, liFmt, maxWidthTwips - leftTwips);
    chunks.push(
      wrapParagraphXml(
        inlineXml,
        {
          ...liOpts,
          indentTwips: (liOpts.indentTwips || 0) + leftTwips,
          hangingTwips: 220,
          spaceBefore: 20,
          spaceAfter: 40,
          prefixRunXml,
        },
        consumePageBreak,
      ),
    );

    for (const nested of nestedLists) {
      chunks.push(
        renderListElToOoxml(
          ctx,
          nested,
          liFmt,
          maxWidthTwips,
          consumePageBreak,
          nested.tag === 'ol',
          depth + 1,
        ),
      );
    }
  }
  return chunks.join('');
}

function renderBoxOrFigureEl(
  ctx: ExporterContext,
  el: HtmlElementNode,
  fmt: RunFormatting,
  maxWidthTwips: number,
  consumePageBreak: {pending: boolean},
): string {
  const boxKind = el.attrs['data-box-kind'];
  if (boxKind === 'textbox' || boxKind === 'callout' || boxKind === 'banner') {
    const bgHex = normalizeHexColor(el.styles['background-color']) || 'F4F7FA';
    const borderCol =
      normalizeHexColor(el.attrs['data-border-color']) ||
      normalizeHexColor(el.styles['border-color']) ||
      '0F3557';
    const borderPx = parseFloat(el.attrs['data-border-width'] || '1.5') || 1.5;
    const borderSz = Math.max(4, Math.min(36, Math.round(borderPx * 6)));
    const boxFmt = mergeFormatting(fmt, el);
    const inner = renderContainerChildren(
      ctx,
      el.children,
      boxFmt,
      maxWidthTwips - 280,
      {pending: false},
    );
    const breakPara = consumePageBreak.pending
      ? (() => {
          consumePageBreak.pending = false;
          return '<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>';
        })()
      : '';
    return `${breakPara}<w:tbl>
      <w:tblPr>
        <w:tblW w:w="${maxWidthTwips}" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderCol}"/>
          <w:left w:val="single" w:sz="${boxKind === 'callout' ? borderSz * 2 : borderSz}" w:space="0" w:color="${borderCol}"/>
          <w:bottom w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderCol}"/>
          <w:right w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderCol}"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tblGrid><w:gridCol w:w="${maxWidthTwips}"/></w:tblGrid>
      <w:tr><w:tc><w:tcPr><w:tcW w:w="${maxWidthTwips}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/><w:tcMar><w:top w:w="120" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tcMar></w:tcPr>${inner || '<w:p/>'}</w:tc></w:tr>
    </w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="80"/></w:pPr></w:p>`;
  }

  return renderContainerChildren(ctx, el.children, mergeFormatting(fmt, el), maxWidthTwips, consumePageBreak);
}

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'table',
  'hr',
  'blockquote',
  'figure',
  'figcaption',
]);

function containsBlockChildren(nodes: HtmlAstNode[]): boolean {
  return nodes.some((n) => n.type === 'element' && BLOCK_TAGS.has(n.tag));
}

function renderContainerChildren(
  ctx: ExporterContext,
  nodes: HtmlAstNode[],
  fmt: RunFormatting,
  maxWidthTwips: number,
  consumePageBreak: {pending: boolean},
  inheritedAlign?: string,
): string {
  const out: string[] = [];
  let inlineBuffer: HtmlAstNode[] = [];

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const onlyWhitespace = inlineBuffer.every((n) => n.type === 'text' && !n.text.trim());
    if (!onlyWhitespace) {
      const xml = renderInlineAst(ctx, inlineBuffer, fmt, maxWidthTwips);
      if (xml) {
        out.push(
          wrapParagraphXml(
            xml,
            {
              align:
                inheritedAlign === 'right'
                  ? 'right'
                  : inheritedAlign === 'center'
                    ? 'center'
                    : inheritedAlign === 'justify'
                      ? 'both'
                      : undefined,
            },
            consumePageBreak,
          ),
        );
      }
    }
    inlineBuffer = [];
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      inlineBuffer.push(node);
      continue;
    }

    if (!BLOCK_TAGS.has(node.tag)) {
      inlineBuffer.push(node);
      continue;
    }

    flushInline();

    if (node.tag === 'hr') {
      const hrColor = normalizeHexColor(node.styles['border-color'] || node.styles['border-top-color']) || 'CBD5E1';
      out.push(
        wrapParagraphXml(
          '',
          {
            borderBottom: {color: hrColor, sz: 12},
            spaceBefore: 80,
            spaceAfter: 100,
          },
          consumePageBreak,
        ),
      );
      continue;
    }

    if (node.tag === 'table') {
      out.push(renderTableElToOoxml(ctx, node, maxWidthTwips, consumePageBreak));
      continue;
    }

    if (node.tag === 'ul' || node.tag === 'ol') {
      out.push(
        renderListElToOoxml(
          ctx,
          node,
          mergeFormatting(fmt, node),
          maxWidthTwips,
          consumePageBreak,
          node.tag === 'ol',
        ),
      );
      continue;
    }

    if (
      (node.tag === 'div' || node.tag === 'figure' || node.tag === 'blockquote') &&
      (node.attrs['data-box-kind'] || containsBlockChildren(node.children))
    ) {
      if (node.attrs['data-box-kind']) {
        out.push(renderBoxOrFigureEl(ctx, node, fmt, maxWidthTwips, consumePageBreak));
      } else {
        const divAlign = node.styles['text-align'] || node.attrs.align || inheritedAlign;
        out.push(
          renderContainerChildren(
            ctx,
            node.children,
            mergeFormatting(fmt, node),
            maxWidthTwips,
            consumePageBreak,
            divAlign,
          ),
        );
      }
      continue;
    }

    const pFmt = mergeFormatting(fmt, node);
    const pOpts = parseParagraphOptsFromEl(node, inheritedAlign);
    if (node.tag === 'blockquote') {
      pOpts.indentTwips = (pOpts.indentTwips || 0) + 360;
      pOpts.bgHex = pOpts.bgHex || 'F8FAFC';
    }
    const inlineXml = renderInlineAst(ctx, node.children, pFmt, maxWidthTwips);
    out.push(wrapParagraphXml(inlineXml, pOpts, consumePageBreak));
  }

  flushInline();
  return out.join('');
}

function makeSectPrXml(opts: {
  pageSize: EditablePageSize;
  orientation: EditablePageOrientation;
  marginsMm: EditableMarginsMm;
  isStampFirstPage?: boolean;
  stampTopMarginMm?: number;
  hasHeader: boolean;
  hasFooter: boolean;
}): string {
  const {widthMm, heightMm} = getPageDimensionsMm(
    opts.pageSize,
    opts.orientation,
    Boolean(opts.isStampFirstPage),
  );
  const wTwips = mmToTwips(widthMm);
  const hTwips = mmToTwips(heightMm);
  const topMm =
    opts.isStampFirstPage && typeof opts.stampTopMarginMm === 'number'
      ? opts.stampTopMarginMm
      : opts.marginsMm.top;

  const pgSzAttrs = [
    `w:w="${wTwips}"`,
    `w:h="${hTwips}"`,
    opts.orientation === 'landscape' ? 'w:orient="landscape"' : '',
    opts.pageSize === 'A4' && opts.orientation === 'portrait' && !opts.isStampFirstPage
      ? 'w:code="9"'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const hdrRef = opts.hasHeader ? '<w:headerReference w:type="default" r:id="rId8"/>' : '';
  const ftrRef = opts.hasFooter ? '<w:footerReference w:type="default" r:id="rId9"/>' : '';

  return `<w:sectPr>${hdrRef}${ftrRef}<w:pgSz ${pgSzAttrs}/><w:pgMar w:top="${mmToTwips(
    topMm,
  )}" w:right="${mmToTwips(opts.marginsMm.right)}" w:bottom="${mmToTwips(
    opts.marginsMm.bottom,
  )}" w:left="${mmToTwips(opts.marginsMm.left)}" w:header="720" w:footer="720" w:gutter="0"/><w:pgNumType w:start="1"/><w:cols w:space="720"/></w:sectPr>`;
}

function patchTemplateHeaderXml(
  headerXml: string,
  refNumber: string,
  displayDate: string,
  customHeaderNote: string,
): string {
  let out = headerXml;
  out = out.replace(
    /<w:t>Ref:<\/w:t>/g,
    `<w:t xml:space="preserve">Ref: ${escapeXml(refNumber)}</w:t>`,
  );
  out = out.replace(
    /<w:t>Date:<\/w:t>/g,
    `<w:t xml:space="preserve">Date: ${escapeXml(displayDate)}</w:t>`,
  );
  if (customHeaderNote.trim()) {
    const notePara = `<w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="475569"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      customHeaderNote.trim(),
    )}</w:t></w:r></w:p>`;
    out = out.replace('</w:hdr>', `${notePara}</w:hdr>`);
  }
  return out;
}

function patchTemplateFooterXml(
  footerXml: string,
  snapshot: EditableDocumentSnapshot,
): string {
  let out = footerXml;
  if (snapshot.language === 'Bangla') {
    out = out.replace(/<w:t>Page No<\/w:t>/g, '<w:t>চলমান পাতা</w:t>');
  }
  if (!snapshot.showPageNumbers) {
    out = out.replace(/<w:t>Page No<\/w:t>/g, '<w:t></w:t>');
    out = out.replace(/<w:t>চলমান পাতা<\/w:t>/g, '<w:t></w:t>');
  }
  if (snapshot.customFooterNote.trim()) {
    const notePara = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="475569"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      snapshot.customFooterNote.trim(),
    )}</w:t></w:r></w:p>`;
    out = out.replace('</w:ftr>', `${notePara}</w:ftr>`);
  }
  return out;
}

function makePlainHeaderXml(note: string): string {
  if (!note.trim()) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:hdr>';
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="475569"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(
    note.trim(),
  )}</w:t></w:r></w:p></w:hdr>`;
}

function makePlainFooterXml(snapshot: EditableDocumentSnapshot): string {
  const label = snapshot.language === 'Bangla' ? 'পৃষ্ঠা ' : 'Page ';
  const noteRun = snapshot.customFooterNote.trim()
    ? `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="475569"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        snapshot.customFooterNote.trim(),
      )}   |   </w:t></w:r>`
    : '';
  const pageNumXml = snapshot.showPageNumbers
    ? `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${label}</w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> / </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr>${noteRun}${pageNumXml}</w:p></w:ftr>`;
}

/**
 * Compiles an EditableDocumentSnapshot back into the official COLOUR CAT master DOCX
 * template (/templates/blank-quotation.docx), preserving branding, watermark, logo,
 * and header/footer unless Stamp Paper / Clean Page mode is selected.
 */
export async function exportEditedSnapshotToDocx(
  snapshot: EditableDocumentSnapshot,
  templateBuffer?: ArrayBuffer | Uint8Array,
): Promise<Blob> {
  let buf: ArrayBuffer | Uint8Array;
  if (templateBuffer) {
    buf = templateBuffer;
  } else {
    const res = await fetch('/templates/blank-quotation.docx');
    if (!res.ok) {
      throw new Error('Master blank quotation template (/templates/blank-quotation.docx) could not be loaded.');
    }
    buf = await res.arrayBuffer();
  }

  const zip = await JSZip.loadAsync(buf);

  // Inspect existing document rels so new image/hyperlink rIds never collide
  const relsFile = zip.file('word/_rels/document.xml.rels');
  const origRelsXml = relsFile ? await relsFile.async('string') : '';
  let maxRelNum = 11;
  const relMatches = origRelsXml.matchAll(/Id="rId(\d+)"/g);
  for (const m of relMatches) {
    const n = parseInt(m[1], 10);
    if (n > maxRelNum) maxRelNum = n;
  }

  const ctx: ExporterContext = {
    zip,
    nextRelNum: maxRelNum + 1,
    nextImageNum: 10,
    addedExtensions: new Set<string>(),
    newRelationships: [],
    seenDataImages: new Map<string, string>(),
    seenLinks: new Map<string, string>(),
  };

  // Patch header1.xml & footer1.xml
  const headerFile = zip.file('word/header1.xml');
  if (headerFile) {
    if (snapshot.useProtectedTemplate) {
      const hXml = await headerFile.async('string');
      zip.file(
        'word/header1.xml',
        patchTemplateHeaderXml(
          hXml,
          snapshot.refNumber,
          snapshot.displayDate,
          snapshot.customHeaderNote || '',
        ),
      );
    } else {
      zip.file('word/header1.xml', makePlainHeaderXml(snapshot.customHeaderNote || ''));
    }
  }

  const footerFile = zip.file('word/footer1.xml');
  if (footerFile) {
    if (snapshot.useProtectedTemplate) {
      const fXml = await footerFile.async('string');
      zip.file('word/footer1.xml', patchTemplateFooterXml(fXml, snapshot));
    } else {
      zip.file('word/footer1.xml', makePlainFooterXml(snapshot));
    }
  }

  // Render pages grouped into sections
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid DOCX template: missing word/document.xml');
  const origDocXml = await docFile.async('string');
  const bodyOpenIdx = origDocXml.indexOf('<w:body>');
  const sectStartIdx = origDocXml.indexOf('<w:sectPr');
  if (bodyOpenIdx < 0 || sectStartIdx < 0) {
    throw new Error('Invalid DOCX template structure.');
  }
  const prefix = origDocXml.slice(0, bodyOpenIdx + '<w:body>'.length);

  const bodyChunks: string[] = [];
  const pages = snapshot.pages;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pSize = page.pageSizeOverride || snapshot.pageSize;
    const pOrient = page.orientationOverride || snapshot.orientation;
    const isStampFirst = Boolean(snapshot.stampPaperFirstPage && i === 0);

    const {widthMm} = getPageDimensionsMm(pSize, pOrient, isStampFirst);
    const contentWidthMm = Math.max(
      60,
      widthMm - snapshot.marginsMm.left - snapshot.marginsMm.right,
    );
    const contentWidthTwips = mmToTwips(contentWidthMm);

    const prevPage = i > 0 ? pages[i - 1] : null;
    const prevStartedNewSection = Boolean(
      prevPage &&
        (prevPage.sectionBreakAfter ||
          (snapshot.stampPaperFirstPage && i === 1) ||
          (prevPage.pageSizeOverride || snapshot.pageSize) !== pSize ||
          (prevPage.orientationOverride || snapshot.orientation) !== pOrient),
    );

    const consumePageBreak = {pending: i > 0 && !prevStartedNewSection};
    const ast = parseEditorHtmlToAst(page.html);
    const pageOoxml =
      renderContainerChildren(
        ctx,
        ast,
        {sizePt: 10, colorHex: '14202E'},
        contentWidthTwips,
        consumePageBreak,
      ) || '<w:p/>';

    bodyChunks.push(pageOoxml);

    const nextPage = i < pages.length - 1 ? pages[i + 1] : null;
    const nextSize = nextPage ? nextPage.pageSizeOverride || snapshot.pageSize : pSize;
    const nextOrient = nextPage ? nextPage.orientationOverride || snapshot.orientation : pOrient;
    const needsSectionBreakHere = Boolean(
      nextPage &&
        (page.sectionBreakAfter ||
          isStampFirst ||
          nextSize !== pSize ||
          nextOrient !== pOrient),
    );

    const sectXml = makeSectPrXml({
      pageSize: pSize,
      orientation: pOrient,
      marginsMm: snapshot.marginsMm,
      isStampFirstPage: isStampFirst,
      stampTopMarginMm: snapshot.stampTopMarginMm,
      hasHeader: Boolean(headerFile),
      hasFooter: Boolean(footerFile),
    });

    if (needsSectionBreakHere) {
      bodyChunks.push(`<w:p><w:pPr>${sectXml}</w:pPr></w:p>`);
    } else if (i === pages.length - 1) {
      bodyChunks.push(sectXml);
    }
  }

  if (pages.length === 0) {
    bodyChunks.push(
      '<w:p/>',
      makeSectPrXml({
        pageSize: snapshot.pageSize,
        orientation: snapshot.orientation,
        marginsMm: snapshot.marginsMm,
        hasHeader: Boolean(headerFile),
        hasFooter: Boolean(footerFile),
      }),
    );
  }

  zip.file('word/document.xml', `${prefix}${bodyChunks.join('')}</w:body></w:document>`);

  // Append newly added image / hyperlink relationships
  if (ctx.newRelationships.length > 0 && relsFile) {
    const relXmlStr = ctx.newRelationships
      .map(
        (r) =>
          `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeXml(r.target)}"${
            r.targetMode ? ` TargetMode="${r.targetMode}"` : ''
          }/>`,
      )
      .join('');
    zip.file(
      'word/_rels/document.xml.rels',
      origRelsXml.replace('</Relationships>', `${relXmlStr}</Relationships>`),
    );
  }

  // Ensure [Content_Types].xml declares image extensions (jpg/gif) if added
  const ctFile = zip.file('[Content_Types].xml');
  if (ctFile && ctx.addedExtensions.size > 0) {
    let ctXml = await ctFile.async('string');
    const mimeByExt: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
    };
    const additions: string[] = [];
    for (const ext of ctx.addedExtensions) {
      if (!ctXml.includes(`Extension="${ext}"`) && mimeByExt[ext]) {
        additions.push(`<Default Extension="${ext}" ContentType="${mimeByExt[ext]}"/>`);
      }
    }
    if (additions.length > 0) {
      ctXml = ctXml.replace('</Types>', `${additions.join('')}</Types>`);
      zip.file('[Content_Types].xml', ctXml);
    }
  }

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Pure browser DOM helpers for MS Word-like table manipulation, block formatting,
 * and image normalization/cropping inside WordDocumentEditor.
 */

export interface ImageCropRect {
  xPct: number; // 0..100
  yPct: number; // 0..100
  wPct: number; // 1..100
  hPct: number; // 1..100
}

/**
 * Loads an uploaded image File and normalizes it to PNG or JPEG data URL so both
 * browser print/PDF and MS Word DOCX export preserve pixels reliably.
 */
export function normalizeImageFileToDataUrl(
  file: File,
  maxDimensionPx = 1800,
): Promise<{dataUrl: string; naturalWidth: number; naturalHeight: number}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        let w = img.naturalWidth || 400;
        let h = img.naturalHeight || 300;
        if (w > maxDimensionPx || h > maxDimensionPx) {
          const ratio = maxDimensionPx / Math.max(w, h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const keepJpeg = file.type === 'image/jpeg' || file.type === 'image/jpg';
        const dataUrl = keepJpeg
          ? canvas.toDataURL('image/jpeg', 0.92)
          : canvas.toDataURL('image/png');
        resolve({dataUrl, naturalWidth: w, naturalHeight: h});
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Crops an image data URL on an offscreen canvas so the exact cropped pixels
 * export identically to browser preview, print PDF, and MS Word DOCX.
 */
export function cropImageDataUrl(
  srcDataUrl: string,
  crop: ImageCropRect,
): Promise<{dataUrl: string; naturalWidth: number; naturalHeight: number}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Could not load image for cropping.'));
    img.onload = () => {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const sx = Math.max(0, Math.round((crop.xPct / 100) * iw));
      const sy = Math.max(0, Math.round((crop.yPct / 100) * ih));
      const sw = Math.max(8, Math.min(iw - sx, Math.round((crop.wPct / 100) * iw)));
      const sh = Math.max(8, Math.min(ih - sy, Math.round((crop.hPct / 100) * ih)));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const isJpeg = srcDataUrl.startsWith('data:image/jpeg');
      const dataUrl = isJpeg
        ? canvas.toDataURL('image/jpeg', 0.92)
        : canvas.toDataURL('image/png');
      resolve({dataUrl, naturalWidth: sw, naturalHeight: sh});
    };
    img.src = srcDataUrl;
  });
}

export function getClosestBlockElement(node: Node | null, stopEl: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopEl) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'blockquote', 'td', 'th'].includes(tag)) {
        return el;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

export function getClosestTableCell(
  node: Node | null,
  stopEl: HTMLElement,
): HTMLTableCellElement | null {
  let cur: Node | null = node;
  while (cur && cur !== stopEl) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const tag = (cur as HTMLElement).tagName.toLowerCase();
      if (tag === 'td' || tag === 'th') return cur as HTMLTableCellElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

/**
 * Computes a logical 2D matrix of HTMLTableCellElements for a table that may contain
 * colSpan / rowSpan merged cells.
 */
function buildTableMatrix(table: HTMLTableElement): {
  rows: HTMLTableRowElement[];
  matrix: Array<Array<HTMLTableCellElement | null>>;
  numCols: number;
} {
  const rows = Array.from(table.rows);
  const matrix: Array<Array<HTMLTableCellElement | null>> = rows.map(() => []);
  let numCols = 0;

  rows.forEach((row, rIdx) => {
    let cIdx = 0;
    Array.from(row.cells).forEach((cell) => {
      while (matrix[rIdx][cIdx]) cIdx++;
      const cs = Math.max(1, cell.colSpan || 1);
      const rs = Math.max(1, cell.rowSpan || 1);
      for (let dr = 0; dr < rs; dr++) {
        if (!matrix[rIdx + dr]) matrix[rIdx + dr] = [];
        for (let dc = 0; dc < cs; dc++) {
          matrix[rIdx + dr][cIdx + dc] = cell;
        }
      }
      cIdx += cs;
      if (cIdx > numCols) numCols = cIdx;
    });
  });

  return {rows, matrix, numCols};
}

function findCellCoords(
  matrix: Array<Array<HTMLTableCellElement | null>>,
  cell: HTMLTableCellElement,
): {r: number; c: number; rEnd: number; cEnd: number} | null {
  let rMin = Infinity;
  let cMin = Infinity;
  let rMax = -1;
  let cMax = -1;
  matrix.forEach((row, r) => {
    row.forEach((slot, c) => {
      if (slot === cell) {
        if (r < rMin) rMin = r;
        if (c < cMin) cMin = c;
        if (r > rMax) rMax = r;
        if (c > cMax) cMax = c;
      }
    });
  });
  if (rMax < 0) return null;
  return {r: rMin, c: cMin, rEnd: rMax, cEnd: cMax};
}

export function createStyledCell(tag: 'td' | 'th' = 'td', refCell?: HTMLTableCellElement): HTMLTableCellElement {
  const cell = document.createElement(tag);
  cell.style.border = refCell?.style.border || '1px solid #D5DCE5';
  cell.style.padding = refCell?.style.padding || '5px 8px';
  cell.style.fontSize = refCell?.style.fontSize || '9pt';
  cell.style.verticalAlign = 'top';
  if (tag === 'th') {
    cell.style.backgroundColor = refCell?.style.backgroundColor || '#0F3557';
    cell.style.color = refCell?.style.color || '#FFFFFF';
    cell.style.fontWeight = '600';
  } else {
    cell.style.backgroundColor = '#FFFFFF';
    cell.style.color = '#14202E';
  }
  cell.innerHTML = '&nbsp;';
  return cell;
}

export function insertTableRow(cell: HTMLTableCellElement, position: 'above' | 'below'): void {
  const row = cell.closest('tr');
  const table = cell.closest('table') as HTMLTableElement | null;
  if (!row || !table) return;
  const {numCols} = buildTableMatrix(table);
  const newRow = document.createElement('tr');
  const cellTag = cell.tagName.toLowerCase() === 'th' && position === 'above' ? 'th' : 'td';
  for (let i = 0; i < numCols; i++) {
    newRow.appendChild(createStyledCell(cellTag, cell));
  }
  if (position === 'above') {
    row.parentNode?.insertBefore(newRow, row);
  } else {
    row.parentNode?.insertBefore(newRow, row.nextSibling);
  }
}

export function deleteTableRow(cell: HTMLTableCellElement): void {
  const row = cell.closest('tr');
  const table = cell.closest('table') as HTMLTableElement | null;
  if (!row || !table) return;
  if (table.rows.length <= 1) {
    table.remove();
    return;
  }
  row.remove();
}

export function insertTableColumn(cell: HTMLTableCellElement, position: 'left' | 'right'): void {
  const table = cell.closest('table') as HTMLTableElement | null;
  if (!table) return;
  const {rows, matrix} = buildTableMatrix(table);
  const coords = findCellCoords(matrix, cell);
  if (!coords) return;
  const insertAt = position === 'left' ? coords.c : coords.cEnd + 1;

  rows.forEach((row, rIdx) => {
    const isHeaderRow = row.parentElement?.tagName.toLowerCase() === 'thead' || row.cells[0]?.tagName.toLowerCase() === 'th';
    const newCell = createStyledCell(isHeaderRow ? 'th' : 'td', cell);
    const refAfter = matrix[rIdx]?.[insertAt];
    if (refAfter && refAfter.parentElement === row) {
      row.insertBefore(newCell, refAfter);
    } else {
      row.appendChild(newCell);
    }
  });
}

export function deleteTableColumn(cell: HTMLTableCellElement): void {
  const table = cell.closest('table') as HTMLTableElement | null;
  if (!table) return;
  const {rows, matrix, numCols} = buildTableMatrix(table);
  if (numCols <= 1) {
    table.remove();
    return;
  }
  const coords = findCellCoords(matrix, cell);
  if (!coords) return;
  const colToRemove = coords.c;
  const seen = new Set<HTMLTableCellElement>();

  rows.forEach((_, rIdx) => {
    const target = matrix[rIdx]?.[colToRemove];
    if (!target || seen.has(target)) return;
    seen.add(target);
    if (target.colSpan > 1) {
      target.colSpan -= 1;
    } else {
      target.remove();
    }
  });
}

/**
 * Merges a set of selected cells in the same table into a single rectangular cell.
 */
export function mergeTableCells(cells: HTMLTableCellElement[]): HTMLTableCellElement | null {
  if (cells.length < 2) return null;
  const table = cells[0].closest('table') as HTMLTableElement | null;
  if (!table) return null;
  const {matrix} = buildTableMatrix(table);

  let rMin = Infinity;
  let cMin = Infinity;
  let rMax = -1;
  let cMax = -1;
  for (const cell of cells) {
    if (cell.closest('table') !== table) return null;
    const coords = findCellCoords(matrix, cell);
    if (!coords) continue;
    rMin = Math.min(rMin, coords.r);
    cMin = Math.min(cMin, coords.c);
    rMax = Math.max(rMax, coords.rEnd);
    cMax = Math.max(cMax, coords.cEnd);
  }
  if (rMax < rMin || cMax < cMin) return null;

  const anchor = matrix[rMin]?.[cMin];
  if (!anchor) return null;

  const toRemove = new Set<HTMLTableCellElement>();
  const collectedHtml: string[] = [];

  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      const slot = matrix[r]?.[c];
      if (!slot || slot === anchor || toRemove.has(slot)) continue;
      const html = slot.innerHTML.replace(/&nbsp;/g, ' ').trim();
      if (html) collectedHtml.push(html);
      toRemove.add(slot);
    }
  }

  const anchorHtml = anchor.innerHTML.replace(/&nbsp;/g, ' ').trim();
  const merged = [anchorHtml, ...collectedHtml].filter(Boolean).join('<br />');
  anchor.innerHTML = merged || '&nbsp;';
  anchor.rowSpan = rMax - rMin + 1;
  anchor.colSpan = cMax - cMin + 1;
  toRemove.forEach((c) => c.remove());
  return anchor;
}

/**
 * Splits a merged cell (colSpan > 1 or rowSpan > 1) back into individual cells.
 */
export function splitTableCell(cell: HTMLTableCellElement): boolean {
  const cs = cell.colSpan || 1;
  const rs = cell.rowSpan || 1;
  if (cs <= 1 && rs <= 1) return false;
  const table = cell.closest('table') as HTMLTableElement | null;
  if (!table) return false;
  const {rows, matrix} = buildTableMatrix(table);
  const coords = findCellCoords(matrix, cell);
  if (!coords) return false;

  cell.colSpan = 1;
  cell.rowSpan = 1;

  for (let r = coords.r; r <= coords.rEnd; r++) {
    const row = rows[r];
    if (!row) continue;
    const isTh = cell.tagName.toLowerCase() === 'th';
    for (let c = coords.c; c <= coords.cEnd; c++) {
      if (r === coords.r && c === coords.c) continue;
      const newCell = createStyledCell(isTh ? 'th' : 'td', cell);
      // Find first cell in row with logical index > c to insert before
      let refNode: Node | null = null;
      for (let probe = c + 1; probe < (matrix[r]?.length || 0); probe++) {
        const candidate = matrix[r]?.[probe];
        if (candidate && candidate.parentElement === row && candidate !== cell) {
          refNode = candidate;
          break;
        }
      }
      if (refNode) row.insertBefore(newCell, refNode);
      else row.appendChild(newCell);
    }
  }
  return true;
}

export function applyTableBorders(
  table: HTMLTableElement,
  style: 'solid' | 'dashed' | 'double' | 'none',
  widthPx: number,
  colorHex: string,
): void {
  table.setAttribute('data-border-style', style);
  table.setAttribute('data-border-width', String(widthPx));
  table.setAttribute('data-border-color', colorHex);
  const cssVal = style === 'none' ? 'none' : `${widthPx}px ${style} ${colorHex}`;
  table.style.border = cssVal;
  table.style.borderCollapse = 'collapse';
  table.querySelectorAll('td, th').forEach((c) => {
    (c as HTMLElement).style.border = cssVal;
  });
}

export function toggleTableRepeatingHeader(table: HTMLTableElement): boolean {
  const current = table.getAttribute('data-repeat-header') === 'true';
  const next = !current;
  table.setAttribute('data-repeat-header', String(next));
  const firstRow = table.rows[0];
  if (!firstRow) return next;
  if (next && firstRow.parentElement?.tagName.toLowerCase() !== 'thead') {
    const thead = document.createElement('thead');
    thead.appendChild(firstRow);
    table.insertBefore(thead, table.firstChild);
  } else if (!next && firstRow.parentElement?.tagName.toLowerCase() === 'thead') {
    const tbody = table.querySelector('tbody') || table;
    tbody.insertBefore(firstRow, tbody.firstChild);
  }
  return next;
}

export function buildHtmlTableSnippet(rows: number, cols: number, withHeader: boolean): string {
  const rCount = Math.max(1, Math.min(20, rows));
  const cCount = Math.max(1, Math.min(12, cols));
  const colW = (100 / cCount).toFixed(1);
  let thead = '';
  let bodyRows = rCount;
  if (withHeader && rCount >= 1) {
    const ths = Array.from({length: cCount})
      .map(
        (_, i) =>
          `<th style="width: ${colW}%; border: 1px solid #0F3557; background-color: #0F3557; color: #FFFFFF; padding: 6px 8px; font-weight: 600; font-size: 9pt; text-align: left;">Header ${i + 1}</th>`,
      )
      .join('');
    thead = `<thead><tr>${ths}</tr></thead>`;
    bodyRows = Math.max(1, rCount - 1);
  }
  const trs = Array.from({length: bodyRows})
    .map((_, r) => {
      const bg = r % 2 === 1 ? '#F4F7FA' : '#FFFFFF';
      const tds = Array.from({length: cCount})
        .map(
          () =>
            `<td style="width: ${colW}%; border: 1px solid #D5DCE5; background-color: ${bg}; color: #14202E; padding: 5px 8px; font-size: 9pt; vertical-align: top;">&nbsp;</td>`,
        )
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');
  return `<table data-table-kind="custom" data-repeat-header="${withHeader ? 'true' : 'false'}" data-border-style="solid" data-border-width="1" data-border-color="#BFC8D2" style="width: 100%; border-collapse: collapse; border: 1px solid #BFC8D2; margin: 8px 0;">${thead}<tbody>${trs}</tbody></table><p style="margin: 0 0 8px 0; font-size: 10pt;"><br /></p>`;
}

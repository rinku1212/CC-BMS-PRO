// Runtime-agnostic pure-TypeScript PDF page text extractor for Node.js & Cloudflare Workers.
// Handles FlateDecode streams, /Pages trees, /ToUnicode CMaps, and /ActualText spans
// (essential for Bengali conjuncts/ligatures in Skia/Chromium/PDFium outputs).

export interface PdfExtractedPage {
  pageNumber: number;
  rawText: string;
  charCount: number;
  status: 'extracted' | 'empty' | 'failed';
  error: string;
}

export interface PdfExtractionResult {
  validPdf: boolean;
  pageCount: number;
  extractedPagesCount: number;
  failedPagesCount: number;
  pages: PdfExtractedPage[];
  error: string;
}

export function isValidPdfBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 32) return false;
  const headerSlice = bytes.subarray(0, Math.min(32, bytes.byteLength));
  let ascii = '';
  for (let i = 0; i < headerSlice.length; i++) {
    ascii += String.fromCharCode(headerSlice[i]);
  }
  const cleanHeader = ascii.replace(/^\uFEFF/, '').trimStart();
  if (!cleanHeader.startsWith('%PDF-')) return false;

  // Verify basic PDF trailer/object structure in tail/body
  const tailStart = Math.max(0, bytes.byteLength - 4096);
  let tail = '';
  for (let i = tailStart; i < bytes.byteLength; i++) {
    tail += String.fromCharCode(bytes[i]);
  }
  return tail.includes('%%EOF') || tail.includes('endobj') || tail.includes('startxref');
}

function bytesToLatin1(bytes: Uint8Array, start = 0, end = bytes.length): string {
  const chunkSize = 0x8000;
  let out = '';
  for (let i = start; i < end; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(end, i + chunkSize));
    out += String.fromCharCode(...sub);
  }
  return out;
}

function decodeHexToBytes(hexRaw: string): Uint8Array {
  const hex = hexRaw.replace(/[^0-9A-Fa-f]/g, '');
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function decodePdfUtf16BeOrUtf8(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i + 1] << 8) | bytes[i]);
    }
    return out;
  }
  try {
    return new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  } catch {
    return bytesToLatin1(bytes);
  }
}

function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '\r') {
      if (raw[i + 1] === '\n') i += 1;
    } else if (esc === '\n') {
      // line continuation
    } else if (esc >= '0' && esc <= '7') {
      let oct = esc;
      if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
        oct += raw[++i];
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
          oct += raw[++i];
        }
      }
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

async function inflateBytes(
  raw: Uint8Array,
  format: 'deflate' | 'deflate-raw',
): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const writePromise = writer
    .write(copy)
    .then(() => writer.close())
    .catch(() => {});
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function decompressPdfStream(raw: Uint8Array, dictStr: string): Promise<Uint8Array> {
  if (!/\/Filter\b/.test(dictStr)) {
    return raw;
  }
  if (/\/FlateDecode\b/.test(dictStr)) {
    try {
      return await inflateBytes(raw, 'deflate');
    } catch {
      return await inflateBytes(raw, 'deflate-raw');
    }
  }
  return raw;
}

interface PdfObjectEntry {
  id: number;
  dict: string;
  streamBytes: Uint8Array | null;
  rawBody: string;
}

function parsePdfObjects(pdfBytes: Uint8Array, latin1: string): Map<number, PdfObjectEntry> {
  const map = new Map<number, PdfObjectEntry>();
  const rawEntries: Array<{
    objId: number;
    bodyStart: number;
    endObjIdx: number;
    bodySlice: string;
  }> = [];
  const indirectIntegers = new Map<number, number>();
  const objHeaderRe = /(?:^|[\r\n])\s*(\d+)\s+\d+\s+obj\b/g;
  let match: RegExpExecArray | null;

  while ((match = objHeaderRe.exec(latin1)) !== null) {
    const objId = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const endObjIdx = latin1.indexOf('endobj', bodyStart);
    if (endObjIdx === -1) continue;

    const bodySlice = latin1.slice(bodyStart, endObjIdx);
    rawEntries.push({objId, bodyStart, endObjIdx, bodySlice});
    const intOnly = /^\s*(\d+)\s*$/.exec(bodySlice);
    if (intOnly) {
      indirectIntegers.set(objId, Number(intOnly[1]));
    }
    objHeaderRe.lastIndex = endObjIdx + 6;
  }

  for (const entry of rawEntries) {
    const {objId, bodyStart, endObjIdx, bodySlice} = entry;
    const streamMatch = /\bstream(?:\r\n|\n|\r)/.exec(bodySlice);
    if (streamMatch) {
      const dictPart = bodySlice.slice(0, streamMatch.index);
      const streamDataStart = bodyStart + streamMatch.index + streamMatch[0].length;
      const directLenMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)\b/.exec(dictPart);
      const indirectLenMatch = /\/Length\s+(\d+)\s+\d+\s+R\b/.exec(dictPart);
      const declaredLen = directLenMatch
        ? Number(directLenMatch[1])
        : indirectLenMatch
          ? indirectIntegers.get(Number(indirectLenMatch[1]))
          : undefined;
      let streamDataEnd = -1;
      if (declaredLen !== undefined && Number.isFinite(declaredLen)) {
        const candidateEnd = streamDataStart + declaredLen;
        if (candidateEnd <= endObjIdx) {
          const check = latin1.slice(candidateEnd, Math.min(endObjIdx + 12, candidateEnd + 24));
          if (/^\s*endstream/.test(check)) {
            streamDataEnd = candidateEnd;
          }
        }
      }
      if (streamDataEnd === -1) {
        const endStreamRel = bodySlice.lastIndexOf('endstream');
        if (endStreamRel > streamMatch.index) {
          streamDataEnd = bodyStart + endStreamRel;
          // Strip only the single PDF EOL immediately before endstream, preserving any 0x0a/0x0d inside compressed bytes
          if (
            streamDataEnd - 2 >= streamDataStart &&
            pdfBytes[streamDataEnd - 2] === 0x0d &&
            pdfBytes[streamDataEnd - 1] === 0x0a
          ) {
            streamDataEnd -= 2;
          } else if (
            streamDataEnd > streamDataStart &&
            (pdfBytes[streamDataEnd - 1] === 0x0a || pdfBytes[streamDataEnd - 1] === 0x0d)
          ) {
            streamDataEnd -= 1;
          }
        }
      }
      const streamBytes =
        streamDataEnd >= streamDataStart ? pdfBytes.subarray(streamDataStart, streamDataEnd) : null;
      map.set(objId, {
        id: objId,
        dict: dictPart,
        streamBytes,
        rawBody: dictPart,
      });
    } else {
      map.set(objId, {
        id: objId,
        dict: bodySlice,
        streamBytes: null,
        rawBody: bodySlice,
      });
    }
  }

  return map;
}

type ToUnicodeMap = Map<number, string>;

function decodeCMapDstHex(hex: string): string {
  const bytes = decodeHexToBytes(hex);
  if (bytes.length === 0) return '';
  if (bytes.length === 1) return String.fromCharCode(bytes[0]);
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  }
  return out;
}

function parseToUnicodeCMap(cmapText: string): ToUnicodeMap {
  const map: ToUnicodeMap = new Map();

  // beginbfchar ... endbfchar
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRe.exec(cmapText)) !== null) {
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pairRe.exec(m[1])) !== null) {
      const src = parseInt(pm[1], 16);
      const dst = decodeCMapDstHex(pm[2]);
      if (Number.isFinite(src) && dst) {
        map.set(src, dst);
      }
    }
  }

  // beginbfrange ... endbfrange
  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(cmapText)) !== null) {
    const block = m[1];
    // Form 1: <start> <end> <dstStart>
    const simpleRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let rm: RegExpExecArray | null;
    while ((rm = simpleRe.exec(block)) !== null) {
      const start = parseInt(rm[1], 16);
      const end = parseInt(rm[2], 16);
      let dstVal = parseInt(rm[3], 16);
      if (Number.isFinite(start) && Number.isFinite(end) && end - start <= 2048) {
        for (let code = start; code <= end; code++) {
          map.set(code, String.fromCharCode(dstVal));
          dstVal += 1;
        }
      }
    }
    // Form 2: <start> <end> [<d1> <d2> ...]
    const arrRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
    while ((rm = arrRe.exec(block)) !== null) {
      const start = parseInt(rm[1], 16);
      const end = parseInt(rm[2], 16);
      const hexMatches = rm[3].match(/<([0-9A-Fa-f]+)>/g) || [];
      for (let i = 0; i < hexMatches.length && start + i <= end; i++) {
        const innerHex = hexMatches[i].slice(1, -1);
        const decoded = decodeCMapDstHex(innerHex);
        if (decoded) map.set(start + i, decoded);
      }
    }
  }

  return map;
}

function collectPageIdsInOrder(objs: Map<number, PdfObjectEntry>, latin1: string): number[] {
  // Prefer /Root -> /Pages tree traversal if available
  const rootMatch = /\/Root\s+(\d+)\s+\d+\s+R/.exec(latin1);
  if (rootMatch) {
    const catalog = objs.get(Number(rootMatch[1]));
    const pagesMatch = catalog && /\/Pages\s+(\d+)\s+\d+\s+R/.exec(catalog.dict);
    if (pagesMatch) {
      const ordered: number[] = [];
      const visited = new Set<number>();
      const walk = (nodeId: number) => {
        if (visited.has(nodeId)) return;
        visited.add(nodeId);
        const obj = objs.get(nodeId);
        if (!obj) return;
        if (/\/Type\s*\/Pages\b/.test(obj.dict)) {
          const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(obj.dict);
          if (kidsMatch) {
            const refRe = /(\d+)\s+\d+\s+R/g;
            let km: RegExpExecArray | null;
            while ((km = refRe.exec(kidsMatch[1])) !== null) {
              walk(Number(km[1]));
            }
          }
          return;
        }
        if (/\/Type\s*\/Page\b/.test(obj.dict)) {
          ordered.push(nodeId);
        }
      };
      walk(Number(pagesMatch[1]));
      if (ordered.length > 0) return ordered;
    }
  }

  // Fallback: collect all /Type /Page objects sorted by StructParents or object id
  const fallback: Array<{id: number; order: number}> = [];
  for (const [id, entry] of objs.entries()) {
    if (/\/Type\s*\/Page\b/.test(entry.dict) && !/\/Type\s*\/Pages\b/.test(entry.dict)) {
      const sp = /\/StructParents\s+(\d+)/.exec(entry.dict);
      fallback.push({id, order: sp ? Number(sp[1]) : id});
    }
  }
  fallback.sort((a, b) => a.order - b.order);
  return fallback.map((p) => p.id);
}

interface FontMetrics {
  cmap: ToUnicodeMap;
  widths: Map<number, number>;
  defaultWidth: number;
  widthScale: number; // 1 for 1000-unit glyphs, or FontMatrix[0]*1000 for Type3
  isTwoByte: boolean;
}

function measureHexStringWidthUnits(hexRaw: string, metrics?: FontMetrics): number {
  const bytes = decodeHexToBytes(hexRaw);
  const dw = metrics?.defaultWidth ?? 500;
  const scale = metrics?.widthScale ?? 1;
  const widths = metrics?.widths;
  const useTwoByte = metrics ? metrics.isTwoByte : bytes.length >= 2 && bytes.length % 2 === 0;
  if (useTwoByte && bytes.length >= 2 && bytes.length % 2 === 0) {
    let total = 0;
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      total += (widths?.get(code) ?? dw) * scale;
    }
    return total;
  }
  let total = 0;
  for (let i = 0; i < bytes.length; i++) {
    total += (widths?.get(bytes[i]) ?? dw) * scale;
  }
  return total;
}

function measureLiteralStringWidthUnits(litRaw: string, metrics?: FontMetrics): number {
  const decoded = decodePdfLiteralString(litRaw);
  const dw = metrics?.defaultWidth ?? 500;
  const scale = metrics?.widthScale ?? 1;
  const widths = metrics?.widths;
  let total = 0;
  for (let i = 0; i < decoded.length; i++) {
    total += (widths?.get(decoded.charCodeAt(i)) ?? dw) * scale;
  }
  return total;
}

function decodeHexStringWithCMap(
  hexRaw: string,
  cmap?: ToUnicodeMap,
  isTwoByte?: boolean,
): string {
  const bytes = decodeHexToBytes(hexRaw);
  if (cmap && cmap.size > 0) {
    let out = '';
    const useTwoByte = isTwoByte !== undefined ? isTwoByte : bytes.length % 2 === 0;
    if (useTwoByte && bytes.length % 2 === 0) {
      for (let i = 0; i < bytes.length; i += 2) {
        const code2 = (bytes[i] << 8) | bytes[i + 1];
        if (cmap.has(code2)) {
          out += cmap.get(code2)!;
        } else if (bytes[i] === 0 && cmap.has(bytes[i + 1])) {
          out += cmap.get(bytes[i + 1])!;
        } else if (code2 >= 0x20 && code2 <= 0x7e) {
          out += String.fromCharCode(code2);
        }
      }
      return out;
    }
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (cmap.has(b)) out += cmap.get(b)!;
      else if (b >= 0x20 && b <= 0x7e) out += String.fromCharCode(b);
    }
    return out;
  }
  return decodePdfUtf16BeOrUtf8(bytes);
}

function decodeLiteralWithCMap(litRaw: string, cmap?: ToUnicodeMap): string {
  const decoded = decodePdfLiteralString(litRaw);
  if (!cmap || cmap.size === 0) return decoded;
  let out = '';
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    out += cmap.get(code) ?? decoded[i];
  }
  return out;
}

type StreamToken =
  | {type: 'str'; value: string}
  | {type: 'hex'; value: string}
  | {type: 'name'; value: string}
  | {type: 'num'; value: number}
  | {type: 'arr'; items: StreamToken[]}
  | {type: 'dict'; raw: string}
  | {type: 'op'; value: string};

function extractBalancedDict(src: string, startIdx: number): {raw: string; nextIdx: number} {
  let depth = 0;
  let i = startIdx;
  while (i < src.length) {
    if (src[i] === '<' && src[i + 1] === '<') {
      depth += 1;
      i += 2;
    } else if (src[i] === '<' && src[i + 1] !== '<') {
      const hexEnd = src.indexOf('>', i + 1);
      i = hexEnd === -1 ? i + 1 : hexEnd + 1;
    } else if (src[i] === '>' && src[i + 1] === '>') {
      depth -= 1;
      i += 2;
      if (depth <= 0) {
        return {raw: src.slice(startIdx, i), nextIdx: i};
      }
    } else if (src[i] === '(') {
      let pDepth = 1;
      i += 1;
      while (i < src.length && pDepth > 0) {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '(') {
          pDepth += 1;
          i += 1;
        } else if (src[i] === ')') {
          pDepth -= 1;
          i += 1;
        } else {
          i += 1;
        }
      }
    } else {
      i += 1;
    }
  }
  return {raw: src.slice(startIdx), nextIdx: src.length};
}

function tokenizeContentStream(src: string): StreamToken[] {
  const tokens: StreamToken[] = [];
  let i = 0;
  const len = src.length;

  const isWs = (c: string) =>
    c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
  const isDelim = (c: string) =>
    isWs(c) ||
    c === '(' ||
    c === ')' ||
    c === '<' ||
    c === '>' ||
    c === '[' ||
    c === ']' ||
    c === '/' ||
    c === '%';

  while (i < len) {
    const c = src[i];
    if (isWs(c)) {
      i += 1;
      continue;
    }
    if (c === '%') {
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i += 1;
      continue;
    }
    if (c === '(') {
      let depth = 1;
      const start = i + 1;
      i += 1;
      while (i < len && depth > 0) {
        if (src[i] === '\\') {
          i += 2;
        } else if (src[i] === '(') {
          depth += 1;
          i += 1;
        } else if (src[i] === ')') {
          depth -= 1;
          if (depth === 0) break;
          i += 1;
        } else {
          i += 1;
        }
      }
      tokens.push({type: 'str', value: src.slice(start, i)});
      i += 1;
      continue;
    }
    if (c === '<') {
      if (src[i + 1] === '<') {
        const {raw, nextIdx} = extractBalancedDict(src, i);
        tokens.push({type: 'dict', raw});
        i = nextIdx;
        continue;
      }
      const end = src.indexOf('>', i + 1);
      if (end === -1) break;
      tokens.push({type: 'hex', value: src.slice(i + 1, end)});
      i = end + 1;
      continue;
    }
    if (c === '[') {
      const items: StreamToken[] = [];
      i += 1;
      while (i < len && src[i] !== ']') {
        const ch = src[i];
        if (isWs(ch)) {
          i += 1;
          continue;
        }
        if (ch === '(') {
          let depth = 1;
          const start = i + 1;
          i += 1;
          while (i < len && depth > 0) {
            if (src[i] === '\\') i += 2;
            else if (src[i] === '(') {
              depth += 1;
              i += 1;
            } else if (src[i] === ')') {
              depth -= 1;
              if (depth === 0) break;
              i += 1;
            } else {
              i += 1;
            }
          }
          items.push({type: 'str', value: src.slice(start, i)});
          i += 1;
        } else if (ch === '<') {
          const end = src.indexOf('>', i + 1);
          if (end === -1) break;
          items.push({type: 'hex', value: src.slice(i + 1, end)});
          i = end + 1;
        } else {
          const start = i;
          while (i < len && !isWs(src[i]) && src[i] !== ']' && src[i] !== '<' && src[i] !== '(') {
            i += 1;
          }
          const word = src.slice(start, i);
          const num = Number(word);
          if (word && Number.isFinite(num)) {
            items.push({type: 'num', value: num});
          }
        }
      }
      if (src[i] === ']') i += 1;
      tokens.push({type: 'arr', items});
      continue;
    }
    if (c === '/') {
      const start = i + 1;
      i += 1;
      while (i < len && !isDelim(src[i])) i += 1;
      tokens.push({type: 'name', value: src.slice(start, i)});
      continue;
    }
    const start = i;
    while (i < len && !isDelim(src[i])) i += 1;
    if (start === i) {
      i += 1;
      continue;
    }
    const word = src.slice(start, i);
    const num = Number(word);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word) && Number.isFinite(num)) {
      tokens.push({type: 'num', value: num});
    } else {
      tokens.push({type: 'op', value: word});
    }
  }
  return tokens;
}

function parseActualTextFromProps(raw: string): string | null {
  const hexMatch = /\/ActualText\s*<([0-9A-Fa-f\s]+)>/.exec(raw);
  if (hexMatch) {
    return decodePdfUtf16BeOrUtf8(decodeHexToBytes(hexMatch[1]));
  }
  const strMatch = /\/ActualText\s*\(([\s\S]*?)\)/.exec(raw);
  if (strMatch) {
    return decodePdfLiteralString(strMatch[1]);
  }
  return null;
}

type Matrix6 = [number, number, number, number, number, number];

function mulMat(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function transformPoint(m: Matrix6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function extractTextFromContentStream(
  streamText: string,
  fontMetrics: Map<string, FontMetrics>,
): string {
  const tokens = tokenizeContentStream(streamText);
  const operands: StreamToken[] = [];
  const mcStack: Array<{hasActualText: boolean; pendingText: string | null}> = [];
  const ctmStack: Matrix6[] = [];
  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];

  let currentFont = '';
  let currentFontSize = 12;
  let lastPageY: number | null = null;
  let lastPageX: number | null = null;
  let output = '';

  const activeActualFrame = () => {
    for (let i = mcStack.length - 1; i >= 0; i--) {
      if (mcStack[i].hasActualText) return mcStack[i];
    }
    return null;
  };

  const getScaleAndPos = () => {
    const trm = mulMat(tm, ctm);
    const [px, py] = transformPoint(ctm, tm[4], tm[5]);
    const scaleX = Math.hypot(trm[0], trm[1]) || 1;
    const effectiveFontPt = currentFontSize * scaleX;
    return {px, py, scaleX, effectiveFontPt};
  };

  const emitAtCurrentPos = (
    txt: string,
    advanceUnits: number,
    gapBefore = false,
    inActualText = false,
  ) => {
    const {px, py, scaleX, effectiveFontPt} = getScaleAndPos();
    const advancePx = (advanceUnits / 1000) * currentFontSize * scaleX;
    const effectiveAdvancePx =
      advancePx > 0 ? advancePx : inActualText ? effectiveFontPt * 0.55 : 0;

    if (txt) {
      if (lastPageY !== null && Math.abs(py - lastPageY) > Math.max(2, effectiveFontPt * 0.45)) {
        if (output && !output.endsWith('\n')) output += '\n';
        lastPageX = null;
      } else if (gapBefore && output && !/\s$/.test(output) && !/^\s/.test(txt)) {
        output += ' ';
      } else if (
        lastPageX !== null &&
        px - lastPageX > Math.max(1.5, effectiveFontPt * 0.24) &&
        output &&
        !/\s$/.test(output) &&
        !/^\s/.test(txt)
      ) {
        output += ' ';
      }
      output += txt;
      lastPageY = py;
      lastPageX = px + effectiveAdvancePx;
    } else if (effectiveAdvancePx > 0) {
      // Only update cursor position if we advanced past lastPageX on same line
      if (lastPageY !== null && Math.abs(py - lastPageY) <= Math.max(2, effectiveFontPt * 0.45)) {
        lastPageX = Math.max(lastPageX ?? px, px + effectiveAdvancePx);
      }
    }

    // Also advance Tm in text space
    const txAdvance = (advanceUnits / 1000) * currentFontSize;
    tm = mulMat([1, 0, 0, 1, txAdvance, 0], tm);
  };

  for (const tok of tokens) {
    if (tok.type !== 'op') {
      operands.push(tok);
      continue;
    }
    const op = tok.value;

    if (op === 'q') {
      ctmStack.push([...ctm]);
    } else if (op === 'Q') {
      if (ctmStack.length > 0) ctm = ctmStack.pop()!;
    } else if (op === 'cm' && operands.length >= 6) {
      const m: Matrix6 = [
        operands[operands.length - 6].type === 'num' ? (operands[operands.length - 6] as {num?: number; value: number}).value : 1,
        operands[operands.length - 5].type === 'num' ? (operands[operands.length - 5] as {value: number}).value : 0,
        operands[operands.length - 4].type === 'num' ? (operands[operands.length - 4] as {value: number}).value : 0,
        operands[operands.length - 3].type === 'num' ? (operands[operands.length - 3] as {value: number}).value : 1,
        operands[operands.length - 2].type === 'num' ? (operands[operands.length - 2] as {value: number}).value : 0,
        operands[operands.length - 1].type === 'num' ? (operands[operands.length - 1] as {value: number}).value : 0,
      ];
      ctm = mulMat(m, ctm);
    } else if (op === 'BT') {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
    } else if (op === 'ET') {
      // Do not blindly insert '\n' on ET because generators emit separate BT..ET blocks for words on the same line
    } else if (op === 'Tf' && operands.length >= 2) {
      const sizeTok = operands[operands.length - 1];
      const fontTok = operands[operands.length - 2];
      if (fontTok.type === 'name') currentFont = fontTok.value;
      if (sizeTok.type === 'num' && sizeTok.value > 0) currentFontSize = sizeTok.value;
    } else if (op === 'Tm' && operands.length >= 6) {
      const vals = operands.slice(-6).map((o) => (o.type === 'num' ? o.value : 0));
      tm = [vals[0], vals[1], vals[2], vals[3], vals[4], vals[5]];
      tlm = [...tm];
    } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
      const txTok = operands[operands.length - 2];
      const tyTok = operands[operands.length - 1];
      const tx = txTok.type === 'num' ? txTok.value : 0;
      const ty = tyTok.type === 'num' ? tyTok.value : 0;
      tlm = mulMat([1, 0, 0, 1, tx, ty], tlm);
      tm = [...tlm];
    } else if (op === 'T*') {
      if (output && !output.endsWith('\n')) output += '\n';
      tlm = mulMat([1, 0, 0, 1, 0, -currentFontSize * 1.2], tlm);
      tm = [...tlm];
      lastPageX = null;
    } else if (op === 'BDC') {
      const propsTok = operands[operands.length - 1];
      const actualText =
        propsTok && propsTok.type === 'dict' ? parseActualTextFromProps(propsTok.raw) : null;
      mcStack.push({hasActualText: actualText !== null, pendingText: actualText});
    } else if (op === 'BMC') {
      mcStack.push({hasActualText: false, pendingText: null});
    } else if (op === 'EMC') {
      if (mcStack.length > 0) {
        const popped = mcStack.pop()!;
        // Fallback if an ActualText span had no Tj/TJ inside
        if (popped.hasActualText && popped.pendingText) {
          emitAtCurrentPos(popped.pendingText, 0, false, true);
        }
      }
    } else if ((op === 'Tj' || op === "'" || op === '"') && operands.length >= 1) {
      if (op === "'" || op === '"') {
        if (output && !output.endsWith('\n')) output += '\n';
        tlm = mulMat([1, 0, 0, 1, 0, -currentFontSize * 1.2], tlm);
        tm = [...tlm];
        lastPageX = null;
      }
      const arg = operands[operands.length - 1];
      const fm = fontMetrics.get(currentFont);
      const advanceUnits =
        arg.type === 'hex'
          ? measureHexStringWidthUnits(arg.value, fm)
          : arg.type === 'str'
            ? measureLiteralStringWidthUnits(arg.value, fm)
            : 0;

      const actualFrame = activeActualFrame();
      if (actualFrame) {
        const txt = actualFrame.pendingText ?? '';
        actualFrame.pendingText = null;
        emitAtCurrentPos(txt, advanceUnits, false, true);
      } else {
        const txt =
          arg.type === 'hex'
            ? decodeHexStringWithCMap(arg.value, fm?.cmap, fm?.isTwoByte)
            : arg.type === 'str'
              ? decodeLiteralWithCMap(arg.value, fm?.cmap)
              : '';
        emitAtCurrentPos(txt, advanceUnits);
      }
    } else if (op === 'TJ' && operands.length >= 1) {
      const arg = operands[operands.length - 1];
      const fm = fontMetrics.get(currentFont);
      const actualFrame = activeActualFrame();
      if (arg.type === 'arr') {
        let buf = '';
        let bufUnits = 0;
        let prevNumGap = false;
        for (const item of arg.items) {
          if (item.type === 'num') {
            if (item.value < -180 && !actualFrame) {
              if (buf) {
                emitAtCurrentPos(buf, bufUnits, prevNumGap);
                buf = '';
                bufUnits = 0;
              }
              prevNumGap = true;
            }
            // Shift Tm horizontally by -item.value / 1000 * fontSize
            const shiftUnits = -item.value;
            if (buf) {
              bufUnits += shiftUnits;
            } else {
              const shiftX = (shiftUnits / 1000) * currentFontSize;
              tm = mulMat([1, 0, 0, 1, shiftX, 0], tm);
            }
          } else if (item.type === 'hex') {
            bufUnits += measureHexStringWidthUnits(item.value, fm);
            if (!actualFrame) buf += decodeHexStringWithCMap(item.value, fm?.cmap, fm?.isTwoByte);
          } else if (item.type === 'str') {
            bufUnits += measureLiteralStringWidthUnits(item.value, fm);
            if (!actualFrame) buf += decodeLiteralWithCMap(item.value, fm?.cmap);
          }
        }
        if (actualFrame) {
          const txt = actualFrame.pendingText ?? '';
          actualFrame.pendingText = null;
          emitAtCurrentPos(txt, bufUnits);
        } else if (buf || bufUnits > 0) {
          emitAtCurrentPos(buf, bufUnits, prevNumGap);
        }
      }
    }

    operands.length = 0;
  }

  return output
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function parseCidWidthsArray(raw: string): Map<number, number> {
  const widths = new Map<number, number>();
  const wStart = /\/W\s*\[/.exec(raw);
  if (!wStart) return widths;
  // Extract balanced [...] for /W
  let i = wStart.index + wStart[0].length;
  let depth = 1;
  const start = i;
  while (i < raw.length && depth > 0) {
    if (raw[i] === '[') depth += 1;
    else if (raw[i] === ']') depth -= 1;
    i += 1;
  }
  const inner = raw.slice(start, Math.max(start, i - 1));
  // Parse sequence: num [w1 w2...] OR num1 num2 w
  const tokens: Array<{type: 'num'; val: number} | {type: 'arr'; vals: number[]}> = [];
  let j = 0;
  while (j < inner.length) {
    const ch = inner[j];
    if (ch <= ' ') {
      j += 1;
      continue;
    }
    if (ch === '[') {
      const end = inner.indexOf(']', j + 1);
      if (end === -1) break;
      const arrVals = inner
        .slice(j + 1, end)
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      tokens.push({type: 'arr', vals: arrVals});
      j = end + 1;
    } else {
      const s = j;
      while (j < inner.length && inner[j] > ' ' && inner[j] !== '[') j += 1;
      const num = Number(inner.slice(s, j));
      if (Number.isFinite(num)) tokens.push({type: 'num', val: num});
    }
  }
  let k = 0;
  while (k < tokens.length) {
    const t0 = tokens[k];
    const t1 = tokens[k + 1];
    if (t0?.type === 'num' && t1?.type === 'arr') {
      for (let idx = 0; idx < t1.vals.length; idx++) {
        widths.set(t0.val + idx, t1.vals[idx]);
      }
      k += 2;
    } else if (t0?.type === 'num' && t1?.type === 'num' && tokens[k + 2]?.type === 'num') {
      const c1 = t0.val;
      const c2 = t1.val;
      const w = (tokens[k + 2] as {type: 'num'; val: number}).val;
      if (c2 >= c1 && c2 - c1 <= 4096) {
        for (let c = c1; c <= c2; c++) widths.set(c, w);
      }
      k += 3;
    } else {
      k += 1;
    }
  }
  return widths;
}

function extractFontWidths(
  fObj: PdfObjectEntry,
  objs: Map<number, PdfObjectEntry>,
): {widths: Map<number, number>; defaultWidth: number; widthScale: number; isTwoByte: boolean} {
  const isType0 = /\/Subtype\s*\/Type0\b/.test(fObj.dict);
  if (isType0) {
    const descMatch = /\/DescendantFonts\s*\[\s*(\d+)\s+\d+\s+R/.exec(fObj.dict);
    const descObj = descMatch ? objs.get(Number(descMatch[1])) : undefined;
    const dictSrc = descObj ? descObj.dict : fObj.dict;
    const dwMatch = /\/DW\s+(\d+(?:\.\d+)?)/.exec(dictSrc);
    const defaultWidth = dwMatch ? Number(dwMatch[1]) : 1000;
    const widths = parseCidWidthsArray(dictSrc);
    return {widths, defaultWidth, widthScale: 1, isTwoByte: true};
  }

  // Simple font (Type1 / TrueType / Type3)
  let widthScale = 1;
  if (/\/Subtype\s*\/Type3\b/.test(fObj.dict)) {
    const fmMatch = /\/FontMatrix\s*\[\s*([+-]?(?:\d+\.?\d*|\.\d+))/.exec(fObj.dict);
    if (fmMatch) {
      const m0 = Number(fmMatch[1]);
      if (Number.isFinite(m0) && m0 > 0) widthScale = m0 * 1000;
    }
  }
  const widths = new Map<number, number>();
  const fcMatch = /\/FirstChar\s+(\d+)/.exec(fObj.dict);
  const firstChar = fcMatch ? Number(fcMatch[1]) : 0;
  const wArrMatch = /\/Widths\s*\[([\s\S]*?)\]/.exec(fObj.dict);
  if (wArrMatch) {
    const nums = wArrMatch[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
    for (let i = 0; i < nums.length; i++) {
      widths.set(firstChar + i, nums[i]);
    }
  } else {
    const wRefMatch = /\/Widths\s+(\d+)\s+\d+\s+R/.exec(fObj.dict);
    const wObj = wRefMatch ? objs.get(Number(wRefMatch[1])) : undefined;
    if (wObj) {
      const inner = /\[([\s\S]*?)\]/.exec(wObj.dict);
      if (inner) {
        const nums = inner[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
        for (let i = 0; i < nums.length; i++) {
          widths.set(firstChar + i, nums[i]);
        }
      }
    }
  }
  return {widths, defaultWidth: 500, widthScale, isTwoByte: false};
}

function collectPageFontObjectIds(
  pageObj: PdfObjectEntry,
  objs: Map<number, PdfObjectEntry>,
): Map<string, number> {
  const fontRefs = new Map<string, number>();

  const scanResourceDict = (resDict: string) => {
    const fontInline = /\/Font\s*<<([\s\S]*?)>>/.exec(resDict);
    if (fontInline) {
      const refRe = /\/([A-Za-z0-9._-]+)\s+(\d+)\s+\d+\s+R/g;
      let fm: RegExpExecArray | null;
      while ((fm = refRe.exec(fontInline[1])) !== null) {
        if (!fontRefs.has(fm[1])) fontRefs.set(fm[1], Number(fm[2]));
      }
    }
    const fontInd = /\/Font\s+(\d+)\s+\d+\s+R/.exec(resDict);
    if (fontInd) {
      const fObj = objs.get(Number(fontInd[1]));
      if (fObj) {
        const refRe = /\/([A-Za-z0-9._-]+)\s+(\d+)\s+\d+\s+R/g;
        let fm: RegExpExecArray | null;
        while ((fm = refRe.exec(fObj.dict)) !== null) {
          if (!fontRefs.has(fm[1])) fontRefs.set(fm[1], Number(fm[2]));
        }
      }
    }
  };

  const inlineRes = /\/Resources\s*<<([\s\S]*?>>\s*>>|[\s\S]*?>>)/.exec(pageObj.dict);
  if (inlineRes) {
    scanResourceDict(inlineRes[0]);
  }
  const indRes = /\/Resources\s+(\d+)\s+\d+\s+R/.exec(pageObj.dict);
  if (indRes) {
    const rObj = objs.get(Number(indRes[1]));
    if (rObj) scanResourceDict(rObj.dict);
  }
  return fontRefs;
}

export async function extractPdfPages(pdfBytes: Uint8Array): Promise<PdfExtractionResult> {
  if (!isValidPdfBytes(pdfBytes)) {
    return {
      validPdf: false,
      pageCount: 0,
      extractedPagesCount: 0,
      failedPagesCount: 0,
      pages: [],
      error: 'Invalid or corrupted PDF binary signature.',
    };
  }

  try {
    const latin1 = bytesToLatin1(pdfBytes);
    const objs = parsePdfObjects(pdfBytes, latin1);
    const pageIds = collectPageIdsInOrder(objs, latin1);

    if (pageIds.length === 0) {
      return {
        validPdf: true,
        pageCount: 0,
        extractedPagesCount: 0,
        failedPagesCount: 0,
        pages: [],
        error: 'No readable PDF page objects were found.',
      };
    }

    const fontMetricsCache = new Map<number, FontMetrics>();
    const loadFontMetrics = async (fontObjId: number): Promise<FontMetrics> => {
      if (fontMetricsCache.has(fontObjId)) return fontMetricsCache.get(fontObjId)!;
      const fObj = objs.get(fontObjId);
      const empty: FontMetrics = {
        cmap: new Map(),
        widths: new Map(),
        defaultWidth: 500,
        widthScale: 1,
        isTwoByte: false,
      };
      if (!fObj) {
        fontMetricsCache.set(fontObjId, empty);
        return empty;
      }

      let cmap: ToUnicodeMap = new Map();
      const tuMatch = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(fObj.dict);
      if (tuMatch) {
        const tuObj = objs.get(Number(tuMatch[1]));
        if (tuObj && tuObj.streamBytes) {
          try {
            const plain = await decompressPdfStream(tuObj.streamBytes, tuObj.dict);
            cmap = parseToUnicodeCMap(bytesToLatin1(plain));
          } catch {
            cmap = new Map();
          }
        }
      }

      const wInfo = extractFontWidths(fObj, objs);
      const metrics: FontMetrics = {cmap, ...wInfo};
      fontMetricsCache.set(fontObjId, metrics);
      return metrics;
    };

    const pages: PdfExtractedPage[] = [];
    let extractedPagesCount = 0;
    let failedPagesCount = 0;

    for (let idx = 0; idx < pageIds.length; idx++) {
      const pageNumber = idx + 1;
      const pageObj = objs.get(pageIds[idx]);
      if (!pageObj) {
        failedPagesCount += 1;
        pages.push({
          pageNumber,
          rawText: '',
          charCount: 0,
          status: 'failed',
          error: 'Missing page object in PDF structure.',
        });
        continue;
      }

      try {
        const fontRefs = collectPageFontObjectIds(pageObj, objs);
        const pageFontMetrics = new Map<string, FontMetrics>();
        for (const [fontName, fontObjId] of fontRefs.entries()) {
          pageFontMetrics.set(fontName, await loadFontMetrics(fontObjId));
        }

        const contentIds: number[] = [];
        const singleContent = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(pageObj.dict);
        const arrContent = /\/Contents\s*\[([\s\S]*?)\]/.exec(pageObj.dict);
        if (arrContent) {
          const refRe = /(\d+)\s+\d+\s+R/g;
          let cm: RegExpExecArray | null;
          while ((cm = refRe.exec(arrContent[1])) !== null) {
            contentIds.push(Number(cm[1]));
          }
        } else if (singleContent) {
          contentIds.push(Number(singleContent[1]));
        }

        if (contentIds.length === 0) {
          pages.push({
            pageNumber,
            rawText: '',
            charCount: 0,
            status: 'empty',
            error: '',
          });
          continue;
        }

        const pageTexts: string[] = [];
        for (const cId of contentIds) {
          const cObj = objs.get(cId);
          if (!cObj || !cObj.streamBytes) {
            throw new Error(`Page content stream ${cId} is missing or unreadable.`);
          }
          const decompressed = await decompressPdfStream(cObj.streamBytes, cObj.dict);
          const streamStr = bytesToLatin1(decompressed);
          const txt = extractTextFromContentStream(streamStr, pageFontMetrics);
          if (txt) pageTexts.push(txt);
        }

        const combined = pageTexts.join('\n').trim();
        if (!combined) {
          pages.push({
            pageNumber,
            rawText: '',
            charCount: 0,
            status: 'empty',
            error: '',
          });
        } else {
          extractedPagesCount += 1;
          pages.push({
            pageNumber,
            rawText: combined,
            charCount: combined.length,
            status: 'extracted',
            error: '',
          });
        }
      } catch (err) {
        failedPagesCount += 1;
        pages.push({
          pageNumber,
          rawText: '',
          charCount: 0,
          status: 'failed',
          error: err instanceof Error ? err.message : 'Failed to decode page content stream.',
        });
      }
    }

    return {
      validPdf: true,
      pageCount: pageIds.length,
      extractedPagesCount,
      failedPagesCount,
      pages,
      error: '',
    };
  } catch (err) {
    return {
      validPdf: false,
      pageCount: 0,
      extractedPagesCount: 0,
      failedPagesCount: 0,
      pages: [],
      error: err instanceof Error ? err.message : 'Failed to parse PDF document.',
    };
  }
}

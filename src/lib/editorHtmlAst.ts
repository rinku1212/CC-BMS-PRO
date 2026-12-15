export interface HtmlAttrMap {
  [key: string]: string;
}

export interface HtmlStyleMap {
  [prop: string]: string;
}

export interface HtmlTextNode {
  type: 'text';
  text: string;
}

export interface HtmlElementNode {
  type: 'element';
  tag: string;
  attrs: HtmlAttrMap;
  styles: HtmlStyleMap;
  children: HtmlAstNode[];
}

export type HtmlAstNode = HtmlTextNode | HtmlElementNode;

const VOID_TAGS = new Set([
  'br',
  'hr',
  'img',
  'input',
  'meta',
  'link',
  'col',
  'area',
  'base',
  'embed',
  'param',
  'source',
  'track',
  'wbr',
]);

const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'textarea',
  'select',
  'button',
  'meta',
  'link',
  'svg',
  'math',
  'template',
  'base',
  'noscript',
]);

const NAMED_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'DC2626',
  blue: '2563EB',
  navy: '0F3557',
  orange: 'F26A10',
  green: '16A34A',
  gray: '64748B',
  grey: '64748B',
  yellow: 'FACC15',
  cyan: '06B6D4',
  magenta: 'DB2777',
  purple: '7C3AED',
  teal: '0D9488',
  amber: 'D97706',
  transparent: '',
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&nbsp;/gi, '\u00A0')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const UNSAFE_CSS_VALUE_RE =
  /url\s*\(|expression\s*\(|-moz-binding|behavior\s*:|@import|javascript\s*:|vbscript\s*:|data\s*:/i;

function normalizeCssValueForSecurityCheck(raw: string): string {
  // Strip CSS comments, control chars, and decode CSS backslash hex/literal escapes (e.g. \75 rl -> url)
  const withoutComments = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const decodedEscapes = withoutComments
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');
  return decodedEscapes.replace(/[\u0000-\u001f\u007f]+/g, '');
}

export function parseStyleString(styleStr: string | undefined): HtmlStyleMap {
  const map: HtmlStyleMap = {};
  if (!styleStr) return map;
  const parts = styleStr.split(';');
  for (const part of parts) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (!prop || !val) continue;
    if (!/^[a-z-]+$/.test(prop)) continue;
    const normalizedVal = normalizeCssValueForSecurityCheck(val);
    if (UNSAFE_CSS_VALUE_RE.test(val) || UNSAFE_CSS_VALUE_RE.test(normalizedVal)) continue;
    map[prop] = val;
  }
  return map;
}

export function serializeStyleMap(styles: HtmlStyleMap): string {
  return Object.entries(styles)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
}

export function normalizeHexColor(raw: string | undefined): string {
  if (!raw) return '';
  const v = raw.trim().toLowerCase();
  if (!v || v === 'transparent' || v === 'none' || v === 'inherit' || v === 'initial') return '';
  if (NAMED_COLORS[v] !== undefined) return NAMED_COLORS[v];

  const hex6 = v.match(/^#([0-9a-f]{6})$/i);
  if (hex6) return hex6[1].toUpperCase();

  const hex3 = v.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return `${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }

  const rgbMatch = v.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/i);
  if (rgbMatch) {
    if (rgbMatch[4] !== undefined && parseFloat(rgbMatch[4]) === 0) return '';
    const clampHex = (n: string) =>
      Math.max(0, Math.min(255, parseInt(n, 10) || 0))
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
    return `${clampHex(rgbMatch[1])}${clampHex(rgbMatch[2])}${clampHex(rgbMatch[3])}`;
  }
  return '';
}

export function parseCssLengthPt(raw: string | undefined): number | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  const ptMatch = v.match(/^([0-9.]+)\s*pt$/);
  if (ptMatch) return parseFloat(ptMatch[1]);
  const pxMatch = v.match(/^([0-9.]+)\s*px$/);
  if (pxMatch) return Number((parseFloat(pxMatch[1]) * 0.75).toFixed(1));
  const numMatch = v.match(/^([0-9.]+)$/);
  if (numMatch) return parseFloat(numMatch[1]);
  return null;
}

export function parseCssLengthPx(raw: string | undefined): number | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  const pxMatch = v.match(/^([0-9.]+)\s*px$/);
  if (pxMatch) return parseFloat(pxMatch[1]);
  const ptMatch = v.match(/^([0-9.]+)\s*pt$/);
  if (ptMatch) return parseFloat(ptMatch[1]) / 0.75;
  const mmMatch = v.match(/^([0-9.]+)\s*mm$/);
  if (mmMatch) return parseFloat(mmMatch[1]) * 3.7795275591;
  const numMatch = v.match(/^([0-9.]+)$/);
  if (numMatch) return parseFloat(numMatch[1]);
  return null;
}

export function isSafeUrl(url: string | undefined, allowDataImage = false): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:')) {
    return true;
  }
  if (
    allowDataImage &&
    /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=]+$/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function parseAttributes(attrRaw: string): HtmlAttrMap {
  const attrs: HtmlAttrMap = {};
  if (!attrRaw.trim()) return attrs;
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrRaw)) !== null) {
    const key = m[1].toLowerCase();
    if (key.startsWith('on')) continue; // strip inline JS handlers
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

/**
 * Pure-TS HTML AST parser safe in both browser & Node test environments.
 */
export function parseEditorHtmlToAst(html: string): HtmlAstNode[] {
  const root: HtmlElementNode = {
    type: 'element',
    tag: 'root',
    attrs: {},
    styles: {},
    children: [],
  };
  const stack: HtmlElementNode[] = [root];
  const src = html || '';
  const tagRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9:-]+)([^>]*?)(\/?)>/g;

  let cursor = 0;
  let match: RegExpExecArray | null;
  let blockedDepth = 0;

  while ((match = tagRe.exec(src)) !== null) {
    const matchStart = match.index;
    if (matchStart > cursor && blockedDepth === 0) {
      const textChunk = decodeHtmlEntities(src.slice(cursor, matchStart));
      if (textChunk) {
        stack[stack.length - 1].children.push({type: 'text', text: textChunk});
      }
    }
    cursor = tagRe.lastIndex;

    if (match[0].startsWith('<!--')) continue;

    const isClosing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrRaw = match[3] || '';
    const isSelfClosing = match[4] === '/' || VOID_TAGS.has(tag);

    if (BLOCKED_TAGS.has(tag)) {
      if (!isClosing && !isSelfClosing) blockedDepth += 1;
      else if (isClosing && blockedDepth > 0) blockedDepth -= 1;
      continue;
    }
    if (blockedDepth > 0) continue;

    if (isClosing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const attrs = parseAttributes(attrRaw);
    if (attrs.href && !isSafeUrl(attrs.href, false)) delete attrs.href;
    if (attrs.src && !isSafeUrl(attrs.src, true)) delete attrs.src;
    if (attrs.poster && !isSafeUrl(attrs.poster, true)) delete attrs.poster;
    if (attrs['xlink:href'] && !isSafeUrl(attrs['xlink:href'], false)) delete attrs['xlink:href'];
    if (attrs.formaction) delete attrs.formaction;
    if (attrs.srcset) {
      const safeSrcset = attrs.srcset
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => {
          const urlPart = entry.split(/\s+/)[0];
          return isSafeUrl(urlPart, true);
        });
      if (safeSrcset.length > 0) attrs.srcset = safeSrcset.join(', ');
      else delete attrs.srcset;
    }

    const styles = parseStyleString(attrs.style);
    const node: HtmlElementNode = {
      type: 'element',
      tag,
      attrs,
      styles,
      children: [],
    };
    stack[stack.length - 1].children.push(node);

    if (!isSelfClosing) {
      stack.push(node);
    }
  }

  if (cursor < src.length && blockedDepth === 0) {
    const tail = decodeHtmlEntities(src.slice(cursor));
    if (tail) {
      stack[stack.length - 1].children.push({type: 'text', text: tail});
    }
  }

  return root.children;
}

export function serializeHtmlAst(nodes: HtmlAstNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        return escapeHtml(node.text).replace(/\u00A0/g, '&nbsp;');
      }
      const attrs = {...node.attrs};
      const styleStr = serializeStyleMap(node.styles);
      if (styleStr) attrs.style = styleStr;
      else delete attrs.style;

      const attrParts = Object.entries(attrs)
        .filter(([k]) => !k.startsWith('on'))
        .map(([k, v]) => `${k}="${escapeHtml(v)}"`);
      const attrSuffix = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';
      if (VOID_TAGS.has(node.tag)) {
        return `<${node.tag}${attrSuffix} />`;
      }
      return `<${node.tag}${attrSuffix}>${serializeHtmlAst(node.children)}</${node.tag}>`;
    })
    .join('');
}

export function sanitizeEditorHtml(html: string): string {
  return serializeHtmlAst(parseEditorHtmlToAst(html));
}

export function extractPlainTextFromAst(nodes: HtmlAstNode[]): string {
  const parts: string[] = [];
  const walk = (list: HtmlAstNode[]) => {
    for (const n of list) {
      if (n.type === 'text') {
        parts.push(n.text);
      } else {
        if (n.tag === 'br' || n.tag === 'hr') parts.push('\n');
        walk(n.children);
        if (
          ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'tr', 'blockquote', 'figcaption'].includes(
            n.tag,
          )
        ) {
          parts.push('\n');
        }
      }
    }
  };
  walk(nodes);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export function countMatchesInHtml(html: string, query: string, caseSensitive = false): number {
  if (!query) return 0;
  const ast = parseEditorHtmlToAst(html);
  const needle = caseSensitive ? query : query.toLowerCase();
  let count = 0;
  const walk = (nodes: HtmlAstNode[]) => {
    for (const n of nodes) {
      if (n.type === 'text') {
        const hay = caseSensitive ? n.text : n.text.toLowerCase();
        let idx = 0;
        while ((idx = hay.indexOf(needle, idx)) !== -1) {
          count += 1;
          idx += needle.length;
        }
      } else {
        walk(n.children);
      }
    }
  };
  walk(ast);
  return count;
}

/**
 * Replaces text occurrences ONLY inside text nodes (supports Bangla Unicode + English),
 * never touching HTML tags, styles, attributes, or image data URIs.
 */
export function replaceTextInHtml(
  html: string,
  query: string,
  replacement: string,
  opts?: {caseSensitive?: boolean; occurrenceIndex?: number},
): {html: string; replacedCount: number} {
  if (!query) return {html, replacedCount: 0};
  const ast = parseEditorHtmlToAst(html);
  const caseSensitive = Boolean(opts?.caseSensitive);
  const targetIdx = typeof opts?.occurrenceIndex === 'number' ? opts.occurrenceIndex : null;
  const needle = caseSensitive ? query : query.toLowerCase();

  let globalMatchIndex = 0;
  let replacedCount = 0;

  const walk = (nodes: HtmlAstNode[]) => {
    for (const n of nodes) {
      if (n.type !== 'text') {
        walk(n.children);
        continue;
      }
      const hay = caseSensitive ? n.text : n.text.toLowerCase();
      if (!hay.includes(needle)) continue;

      let out = '';
      let cursor = 0;
      let idx = 0;
      while ((idx = hay.indexOf(needle, cursor)) !== -1) {
        out += n.text.slice(cursor, idx);
        if (targetIdx === null || globalMatchIndex === targetIdx) {
          out += replacement;
          replacedCount += 1;
        } else {
          out += n.text.slice(idx, idx + query.length);
        }
        globalMatchIndex += 1;
        cursor = idx + query.length;
      }
      out += n.text.slice(cursor);
      n.text = out;
    }
  };

  walk(ast);
  return {
    html: replacedCount > 0 ? serializeHtmlAst(ast) : html,
    replacedCount,
  };
}

/**
 * Safely wraps matching text fragments inside <mark data-search-match="true" class="search-match">
 * on HTML text nodes only, leaving tags, styles, and image URLs untouched.
 */
export function highlightQueryInHtml(html: string, query?: string): string {
  const q = (query || '').trim();
  if (!q) return sanitizeEditorHtml(html);
  const ast = parseEditorHtmlToAst(html);
  const needle = q.toLowerCase();

  const transformNodes = (nodes: HtmlAstNode[]): HtmlAstNode[] => {
    const out: HtmlAstNode[] = [];
    for (const n of nodes) {
      if (n.type !== 'text') {
        n.children = transformNodes(n.children);
        out.push(n);
        continue;
      }
      const lower = n.text.toLowerCase();
      if (!lower.includes(needle)) {
        out.push(n);
        continue;
      }
      let cursor = 0;
      let idx = 0;
      while ((idx = lower.indexOf(needle, cursor)) !== -1) {
        if (idx > cursor) {
          out.push({type: 'text', text: n.text.slice(cursor, idx)});
        }
        out.push({
          type: 'element',
          tag: 'mark',
          attrs: {'data-search-match': 'true', class: 'search-match'},
          styles: {},
          children: [{type: 'text', text: n.text.slice(idx, idx + q.length)}],
        });
        cursor = idx + q.length;
      }
      if (cursor < n.text.length) {
        out.push({type: 'text', text: n.text.slice(cursor)});
      }
    }
    return out;
  };

  return serializeHtmlAst(transformNodes(ast));
}


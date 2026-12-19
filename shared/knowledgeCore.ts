// Shared Technical Knowledge Normalization, Chunking, Bilingual Search & Citation Helpers
// Used identically across Express/SQLite, Cloudflare Worker/D1, and React UI previews.

export type KnowledgeDocStatus = 'draft' | 'indexed' | 'published' | 'archived';

export interface KnowledgeChunkDraft {
  pageNumber: number;
  chunkIndex: number;
  sectionHeading: string;
  chunkText: string;
  normalizedText: string;
  charCount: number;
}

export interface KnowledgeSearchCandidate {
  id: string;
  knowledge_doc_id: string;
  doc_slug: string;
  title_bn: string;
  title_en: string;
  category: string;
  document_type: string;
  language: string;
  doc_status: string;
  page_count: number;
  document_id?: string | null;
  page_number: number;
  section_heading: string;
  chunk_index: number;
  chunk_text: string;
  normalized_text: string;
  tags?: string[];
}

export interface KnowledgeSearchHit {
  chunkId: string;
  knowledgeDocId: string;
  documentId: string | null;
  slug: string;
  titleBn: string;
  titleEn: string;
  category: string;
  documentType: string;
  pageCount: number;
  pageNumber: number;
  sectionHeading: string;
  snippet: string;
  score: number;
  matchedTerms: string[];
}

/**
 * Strips dangerous control bytes (preserving newlines/tabs) and normalizes Unicode NFC.
 */
export function sanitizeExtractedText(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Produces a lowercase, Unicode-normalized searchable string for Bengali + English.
 * Also collapses common Bangla punctuation & zero-width joiner variations.
 */
export function normalizeKnowledgeSearchText(raw: string): string {
  return sanitizeExtractedText(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[।,;:|•·—–\-/\\()[\]{}"'“”‘’?!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Detects the most prominent chapter, appendix, or section heading from a page's extracted text.
 */
export function detectPageSectionHeading(rawText: string, pageNumber: number): string {
  const lines = sanitizeExtractedText(rawText)
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 0 &&
        !/^\d+\s*\/\s*\d+$/.test(l) &&
        !/^Page\s+\d+/i.test(l) &&
        !/\.{4,}/.test(l),
    );

  // Chapter cover pages: ["অধ্যায়", "01", "ভাগ 01 · ...", "Title line 1", ...]
  if (lines[0] === 'অধ্যায়' && lines[1] && /^[০-৯\d]{1,2}$/.test(lines[1])) {
    const chNum = lines[1];
    const titleCandidate = lines
      .slice(3, 6)
      .filter((l) => l !== 'অধ্যায়ের ভূমিকা')
      .slice(0, 2)
      .join(' ');
    const subtitle = titleCandidate || lines[2] || '';
    const combined = subtitle ? `অধ্যায় ${chNum} · ${subtitle}` : `অধ্যায় ${chNum}`;
    return combined.slice(0, 160);
  }

  // Appendix cover pages: ["পরিশিষ্ট", "A", "Title", ...]
  if (lines[0] === 'পরিশিষ্ট' && lines[1] && /^[A-Z]$/i.test(lines[1])) {
    const appLetter = lines[1];
    const title = lines[2] || '';
    const combined = title ? `পরিশিষ্ট ${appLetter} · ${title}` : `পরিশিষ্ট ${appLetter}`;
    return combined.slice(0, 160);
  }

  // Running chapter/appendix header plus an inline numbered subsection (e.g., "16.04 Tile Adhesive")
  if (lines[0] && /^(?:অধ্যায়\s+[০-৯\d]+|পরিশিষ্ট\s+[A-Z]|সূচিপত্র|তথ্যসূত্র|বিষয়সূচি)/.test(lines[0])) {
    const sub = lines
      .slice(1, 7)
      .find(
        (l) =>
          /^[০-৯\d]+\.[০-৯\d]+\s+/.test(l) ||
          /^(?:Technical Standards|FORM-\d+|T\d{3}|CC-F\d+)/i.test(l),
      );
    const combined = sub ? `${lines[0]} — ${sub}` : lines[0];
    return combined.slice(0, 160);
  }

  for (const line of lines.slice(0, 8)) {
    // Match numbered Bangla/English section headers like "১. ভূমিকা", "৩.২ Surface Powdering", "Section 4"
    if (
      /^[০-৯\d]+(?:\.[০-৯\d]+)?\s+/.test(line) ||
      /^চিত্র\s+[০-৯\d]+/.test(line) ||
      /^(?:Technical|Section|Step|Before|During|After|Wrong Idea)/i.test(line)
    ) {
      return line.slice(0, 160);
    }
  }
  return lines[0] ? lines[0].slice(0, 160) : `Page ${pageNumber}`;
}

/**
 * Extracts compact keyword summary for page indexing.
 */
export function extractPageKeywords(rawText: string, sectionHeading: string): string {
  const norm = normalizeKnowledgeSearchText(`${sectionHeading} ${rawText}`);
  const tokens = Array.from(
    new Set(
      norm
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !/^\d+$/.test(t)),
    ),
  );
  return tokens.slice(0, 60).join(', ');
}

/**
 * Splits a page's clean text into overlapping retrieval chunks (~700-900 chars)
 * while preserving exact page number and section heading.
 */
export function chunkPageText(
  rawText: string,
  pageNumber: number,
  sectionHeading: string,
  maxChunkChars = 850,
  overlapChars = 120,
): KnowledgeChunkDraft[] {
  const clean = sanitizeExtractedText(rawText);
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{1,2}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: KnowledgeChunkDraft[] = [];
  let buffer = '';

  const flushBuffer = () => {
    const trimmed = buffer.trim();
    if (!trimmed) return;
    chunks.push({
      pageNumber,
      chunkIndex: chunks.length,
      sectionHeading,
      chunkText: trimmed,
      normalizedText: normalizeKnowledgeSearchText(trimmed),
      charCount: trimmed.length,
    });
  };

  for (const para of paragraphs) {
    if (!buffer) {
      buffer = para;
      continue;
    }
    if (buffer.length + 1 + para.length <= maxChunkChars) {
      buffer += `\n${para}`;
    } else {
      flushBuffer();
      const tail = overlapChars > 0 ? buffer.slice(-overlapChars).trim() : '';
      buffer = tail ? `${tail}\n${para}` : para;
      // Handle exceptionally long single paragraph
      while (buffer.length > maxChunkChars * 1.4) {
        const piece = buffer.slice(0, maxChunkChars);
        chunks.push({
          pageNumber,
          chunkIndex: chunks.length,
          sectionHeading,
          chunkText: piece.trim(),
          normalizedText: normalizeKnowledgeSearchText(piece),
          charCount: piece.trim().length,
        });
        buffer = buffer.slice(Math.max(1, maxChunkChars - overlapChars)).trim();
      }
    }
  }
  flushBuffer();
  return chunks;
}

const STOP_WORDS = new Set([
  'the',
  'is',
  'are',
  'was',
  'were',
  'a',
  'an',
  'of',
  'to',
  'in',
  'on',
  'for',
  'and',
  'or',
  'with',
  'what',
  'why',
  'how',
  'when',
  'which',
  'can',
  'does',
  'do',
  'wall',
  'walls',
  'কি',
  'কী',
  'কেন',
  'কিভাবে',
  'কীভাবে',
  'হয়',
  'করে',
  'ও',
  'এবং',
  'জন্য',
  'থেকে',
  'এর',
  'না',
]);

// Cross-lingual technical concept expansion so English or Bangla field questions
// retrieve accurately across bilingual pages without inventing external facts.
const BILINGUAL_CONCEPT_MAP: Array<{triggers: string[]; expansions: string[]}> = [
  {
    triggers: ['powder', 'powdering', 'chalk', 'chalky', 'dust', 'পাউডার', 'চকচকে', 'হাত লাগালে'],
    expansions: ['surface powdering', 'chalking', 'dust', 'পাউডার', 'ধুলো', 'গুঁড়ো'],
  },
  {
    triggers: ['burnish', 'burnished', 'glossy', 'over-polish', 'overpolish', 'smooth', 'মসৃণ', 'পালিশ', 'স্টিল ট্রাওয়েল'],
    expansions: ['burnished surface', 'over-polishing', 'steel trowel', 'মসৃণকরণ', 'ট্রাওয়েল', 'porosity'],
  },
  {
    triggers: ['over-sand', 'oversand', 'excessive sanding', 'sanding', 'rubbing', 'ঘষা', 'ঘষামাজা', 'সিরিশ'],
    expansions: ['over-sanding', 'sanding scratches', 'surface erosion', 'ঘষামাজা', 'সিরিশ কাগজ', 'stone rubbing'],
  },
  {
    triggers: ['scratch', 'scratches', 'lines', 'দাগ', 'আঁচড়'],
    expansions: ['sanding scratches', 'scratch marks', 'দাগ', 'সিরিশ'],
  },
  {
    triggers: ['adhesion', 'peel', 'peeling', 'bonding', 'tape', 'cross-cut', 'আঠালো', 'খসে', 'টেপ'],
    expansions: ['adhesion test', 'cross-cut', 'pull-off', 'poor mechanical bonding', 'বন্ডিং', 'পেপিলিং'],
  },
  {
    triggers: ['repair', 'fix', 'corrective', 'remedy', 'primer', 'sealer', 'মেরামত', 'প্রাইমার', 'সমাধান'],
    expansions: ['corrective actions', 'stabilizing primer', 'sealer', 'মেরামত', 'প্রাইমার', 'সিলার'],
  },
  {
    triggers: ['stop', 'when to stop', 'থামাতে', 'কখন থামবেন'],
    expansions: ['when to stop sanding', 'থামাতে', 'সতর্কতা'],
  },
  {
    triggers: ['safety', 'mask', 'goggles', 'ppe', 'নিরাপত্তা', 'মাস্ক'],
    expansions: ['safety precautions', 'mask', 'respirator', 'goggles', 'নিরাপত্তা', 'মাস্ক'],
  },
  {
    triggers: ['uneven', 'absorption', 'patch', 'patchiness', 'আলো', 'উঁচু-নিচু', 'সাইড লাইট'],
    expansions: ['uneven absorption', 'side light inspection', 'patchiness', 'সাইড লাইট', 'অসমান'],
  },
  {
    triggers: ['waterproof', 'waterproofing', 'damp', 'dampness', 'seepage', 'leakage', 'ওয়াটারপ্রুফিং', 'আর্দ্রতা', 'ড্যাম্প', 'স্যাঁতসেঁতে', 'চুইয়ে'],
    expansions: ['waterproofing', 'dampness', 'seepage', 'leakage', 'ওয়াটারপ্রুফিং', 'আর্দ্রতা', 'চুইয়ে পড়া'],
  },
  {
    triggers: ['rising damp', 'dpc', 'capillary', 'salt', 'efflorescence', 'লবণ', 'নোনা', 'রাইজিং ড্যাম্প'],
    expansions: ['rising damp', 'dpc', 'capillary', 'efflorescence', 'salt', 'লবণ'],
  },
  {
    triggers: ['roof', 'terrace', 'slab', 'pond', 'ponding', 'ছাদ', 'স্ল্যাব', 'পানি জমে'],
    expansions: ['roof', 'terrace', 'slab', 'slope', 'ponding', 'ছাদ'],
  },
  {
    triggers: ['bathroom', 'toilet', 'wet area', 'grout', 'tile', 'adhesive', 'বাথরুম', 'টয়লেট', 'টাইলস', 'গ্রাউট'],
    expansions: ['bathroom', 'wet-area', 'grout', 'tile', 'adhesive', 'floor drain', 'বাথরুম'],
  },
  {
    triggers: ['basement', 'lateral', 'hydrostatic', 'retaining', 'বেজমেন্ট', 'ভূগর্ভস্থ'],
    expansions: ['basement', 'lateral damp', 'hydrostatic pressure', 'বেজমেন্ট'],
  },
  {
    triggers: ['crack', 'joint', 'backer rod', 'sealant', 'ফাটল', 'জয়েন্ট', 'সিল্যান্ট'],
    expansions: ['crack', 'expansion joint', 'construction joint', 'sealant', 'ফাটল'],
  },
  {
    triggers: ['moisture meter', 'meter', 'thermal', 'infrared', 'মিটার', 'থার্মাল'],
    expansions: ['moisture meter', 'thermal', 'inspection', 'মিটার'],
  },
  {
    triggers: ['spalling', 'rebar', 'corrosion', 'rust', 'রড', 'জং', 'খসে পড়া'],
    expansions: ['spalling', 'rebar', 'corrosion', 'রিবার'],
  },
  {
    triggers: ['tank', 'reservoir', 'overhead', 'underground', 'ট্যাংক', 'জলাধার'],
    expansions: ['water tank', 'overhead', 'underground', 'জলাধার'],
  },
];

export function tokenizeSearchQuery(query: string): {
  rawPhrase: string;
  primaryTerms: string[];
  expandedTerms: string[];
} {
  const rawPhrase = normalizeKnowledgeSearchText(query);
  const rawTokens = rawPhrase
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const primaryTerms = Array.from(
    new Set(rawTokens.filter((t) => !STOP_WORDS.has(t))),
  );
  const effectivePrimary = primaryTerms.length > 0 ? primaryTerms : rawTokens;

  const expanded = new Set<string>(effectivePrimary);
  for (const entry of BILINGUAL_CONCEPT_MAP) {
    if (entry.triggers.some((trig) => rawPhrase.includes(trig))) {
      for (const exp of entry.expansions) {
        expanded.add(exp.toLowerCase());
      }
    }
  }

  return {
    rawPhrase,
    primaryTerms: effectivePrimary,
    expandedTerms: Array.from(expanded),
  };
}

function buildSnippet(text: string, terms: string[], maxLen = 280): string {
  const clean = sanitizeExtractedText(text).replace(/\n+/g, ' ');
  if (clean.length <= maxLen) return clean;
  const lower = clean.toLowerCase();
  let bestPos = -1;
  for (const t of terms) {
    const pos = lower.indexOf(t.toLowerCase());
    if (pos !== -1) {
      bestPos = pos;
      break;
    }
  }
  if (bestPos <= 40) {
    return `${clean.slice(0, maxLen).trim()}...`;
  }
  const start = Math.max(0, bestPos - 80);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '...' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '...' : ''}`;
}

export function rankKnowledgeSearch(
  candidates: KnowledgeSearchCandidate[],
  query: string,
  options?: {limit?: number; docIdFilter?: string; languageFilter?: string},
): KnowledgeSearchHit[] {
  const {rawPhrase, primaryTerms, expandedTerms} = tokenizeSearchQuery(query);
  if (!rawPhrase) return [];

  const scored: KnowledgeSearchHit[] = [];
  for (const c of candidates) {
    if (options?.docIdFilter && c.knowledge_doc_id !== options.docIdFilter) continue;
    if (
      options?.languageFilter &&
      options.languageFilter !== 'All' &&
      !c.language.toLowerCase().includes(options.languageFilter.toLowerCase())
    ) {
      continue;
    }

    const hay = c.normalized_text || normalizeKnowledgeSearchText(c.chunk_text);
    const metaHay = normalizeKnowledgeSearchText(
      `${c.title_bn} ${c.title_en} ${c.section_heading} ${(c.tags || []).join(' ')}`,
    );

    let score = 0;
    const matchedTerms: string[] = [];

    if (rawPhrase.length >= 4 && hay.includes(rawPhrase)) {
      score += 30;
    }
    if (rawPhrase.length >= 4 && metaHay.includes(rawPhrase)) {
      score += 20;
    }

    for (const term of primaryTerms) {
      let termMatched = false;
      const isAsciiWord = /^[a-z0-9-]+$/i.test(term);
      const wordMatch = (target: string) => {
        if (!isAsciiWord) {
          // Bengali words often carry inflectional suffixes; match whole word or 4+ char prefix
          if (target.includes(term)) return true;
          if (term.length >= 5 && target.includes(term.slice(0, term.length - 1))) return true;
          if (term.length >= 6 && target.includes(term.slice(0, term.length - 2))) return true;
          return false;
        }
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(target)) return true;
        return term.length >= 5 && target.includes(term);
      };
      if (wordMatch(hay)) {
        score += 12;
        termMatched = true;
      }
      if (wordMatch(metaHay)) {
        score += 8;
        termMatched = true;
      }
      if (termMatched) matchedTerms.push(term);
    }

    for (const exp of expandedTerms) {
      if (primaryTerms.includes(exp)) continue;
      if (hay.includes(exp) || metaHay.includes(exp)) {
        score += 5;
        if (!matchedTerms.includes(exp)) matchedTerms.push(exp);
      }
    }

    if (score > 0) {
      scored.push({
        chunkId: c.id,
        knowledgeDocId: c.knowledge_doc_id,
        documentId: c.document_id ?? null,
        slug: c.doc_slug,
        titleBn: c.title_bn,
        titleEn: c.title_en,
        category: c.category,
        documentType: c.document_type,
        pageCount: c.page_count,
        pageNumber: c.page_number,
        sectionHeading: c.section_heading,
        snippet: buildSnippet(c.chunk_text, matchedTerms.length ? matchedTerms : primaryTerms),
        score,
        matchedTerms,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.pageNumber - b.pageNumber);
  const limit = options?.limit ?? 12;

  // Deduplicate keeping best chunk per (doc, page) first
  const seenDocPage = new Set<string>();
  const top: KnowledgeSearchHit[] = [];
  for (const hit of scored) {
    const key = `${hit.knowledgeDocId}:${hit.pageNumber}`;
    if (!seenDocPage.has(key)) {
      seenDocPage.add(key);
      top.push(hit);
      if (top.length >= limit) break;
    }
  }
  return top;
}

export const KNOWLEDGE_STATUS_VALUES: ReadonlySet<KnowledgeDocStatus> = new Set([
  'draft',
  'indexed',
  'published',
  'archived',
]);

export function isValidKnowledgeStatus(raw: string): raw is KnowledgeDocStatus {
  return KNOWLEDGE_STATUS_VALUES.has(raw as KnowledgeDocStatus);
}

export function canTransitionKnowledgeStatus(
  fromStatus: string,
  toStatus: KnowledgeDocStatus,
  extractedPagesCount: number,
): {allowed: true} | {allowed: false; error: string} {
  if (!isValidKnowledgeStatus(toStatus)) {
    return {allowed: false, error: 'Invalid knowledge document status.'};
  }
  if (toStatus === 'published' && extractedPagesCount <= 0) {
    return {
      allowed: false,
      error: 'Cannot publish a knowledge document until at least one page has been indexed.',
    };
  }
  if (fromStatus === toStatus) {
    return {allowed: true};
  }
  return {allowed: true};
}

export interface AiDoctorCitation {
  knowledgeDocId: string;
  documentId: string | null;
  docTitleBn: string;
  docTitleEn: string;
  pageNumber: number;
  pageCount: number;
  sectionHeading: string;
  quote: string;
  score: number;
}

export interface AiDoctorChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiDoctorAnswerPayload {
  answer: string;
  language: 'bn' | 'en' | 'bilingual';
  evidenceSufficient: boolean;
  generationMode: 'gemini' | 'grounded_retrieval';
  fallbackReason?: 'gemini_unconfigured' | 'gemini_timeout' | 'gemini_error' | 'citation_unverified';
  citations: AiDoctorCitation[];
  matchedPagesCount: number;
  disclaimer: string;
}

export function detectQueryLanguage(query: string): 'bn' | 'en' | 'bilingual' {
  const hasBn = /[\u0980-\u09FF]/.test(query);
  const hasEn = /[A-Za-z]{2,}/.test(query);
  if (hasBn && hasEn) return 'bilingual';
  if (hasBn) return 'bn';
  return 'en';
}

export const AI_DOCTOR_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    answer: {
      type: 'string',
      description:
        'Clear, structured, grounded engineering answer using ONLY the supplied verified document passages. Respond in the user query language (Bengali if Bengali was asked, English if English was asked, or bilingual). Include inline page references like (Page X).',
    },
    evidenceSufficient: {
      type: 'boolean',
      description:
        'True only if the supplied passages directly address the user question. False if the passages do not contain enough evidence.',
    },
    citedPassages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          knowledgeDocId: {type: 'string'},
          pageNumber: {type: 'integer'},
          quote: {type: 'string'},
        },
        required: ['knowledgeDocId', 'pageNumber', 'quote'],
      },
    },
  },
  required: ['answer', 'evidenceSufficient', 'citedPassages'],
} as const;

export function buildGeminiDoctorSystemInstruction(): string {
  return [
    'You are the CC BMS PRO AI Building Doctor, a strict technical building-diagnostic assistant for COLOUR CAT.',
    'GROUNDING RULES (MANDATORY):',
    '1. Answer ONLY using facts explicitly present in the provided retrieved knowledge passages.',
    '2. NEVER invent external technical standards, product names, authors, dates, mix ratios, or page numbers not explicitly stated in the supplied passages.',
    '3. If the supplied passages do not sufficiently answer the question, set evidenceSufficient=false and clearly state that the indexed Technical Knowledge Library does not contain verified evidence for that topic.',
    '4. Respond in the same language as the user question (Bengali if the user asked in Bengali, English if asked in English, or clear bilingual BN/EN if mixed).',
    '5. Every citedPassages entry MUST reference an exact knowledgeDocId and pageNumber from the provided passages.',
  ].join('\n');
}

export function buildGeminiDoctorPrompt(
  query: string,
  hits: Array<KnowledgeSearchHit & {fullPageText?: string}>,
  history?: AiDoctorChatTurn[],
): string {
  const passagesBlock = hits
    .map((h, idx) => {
      const body = sanitizeExtractedText(h.fullPageText || h.snippet).slice(0, 1400);
      return [
        `[PASSAGE ${idx + 1}]`,
        `knowledgeDocId: ${h.knowledgeDocId}`,
        `titleBn: ${h.titleBn}`,
        `titleEn: ${h.titleEn}`,
        `pageNumber: ${h.pageNumber} of ${h.pageCount}`,
        `sectionHeading: ${h.sectionHeading}`,
        `content:\n${body}`,
      ].join('\n');
    })
    .join('\n\n---\n\n');

  const cleanHistory = (history || [])
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && String(t.content || '').trim())
    .slice(-6)
    .map((t) => `${t.role === 'user' ? 'USER' : 'DOCTOR'}: ${sanitizeExtractedText(t.content).slice(0, 420)}`)
    .join('\n');

  const sections: string[] = [];
  if (cleanHistory) {
    sections.push(`PREVIOUS CONVERSATION CONTEXT (for follow-up continuity only — still ground all technical facts strictly in the passages below):\n${cleanHistory}`);
  }
  sections.push(`USER FIELD QUESTION:\n${query.trim()}`);
  sections.push(`VERIFIED KNOWLEDGE LIBRARY PASSAGES:\n${passagesBlock}`);
  return sections.join('\n\n');
}

export function verifyAndMapDoctorCitations(
  rawCitations: Array<{knowledgeDocId?: string; pageNumber?: number; quote?: string}> | undefined,
  allowedHits: KnowledgeSearchHit[],
): AiDoctorCitation[] {
  const hitByDocPage = new Map<string, KnowledgeSearchHit>();
  for (const h of allowedHits) {
    hitByDocPage.set(`${h.knowledgeDocId}:${h.pageNumber}`, h);
  }

  const verified: AiDoctorCitation[] = [];
  const seen = new Set<string>();
  for (const c of rawCitations || []) {
    const key = `${String(c.knowledgeDocId || '').trim()}:${Number(c.pageNumber)}`;
    const matched = hitByDocPage.get(key);
    if (!matched || seen.has(key)) continue;
    seen.add(key);
    verified.push({
      knowledgeDocId: matched.knowledgeDocId,
      documentId: matched.documentId,
      docTitleBn: matched.titleBn,
      docTitleEn: matched.titleEn,
      pageNumber: matched.pageNumber,
      pageCount: matched.pageCount,
      sectionHeading: matched.sectionHeading,
      quote: sanitizeExtractedText(String(c.quote || matched.snippet)).slice(0, 320) || matched.snippet,
      score: matched.score,
    });
  }

  if (verified.length === 0 && allowedHits.length > 0) {
    return allowedHits.slice(0, 3).map((h) => ({
      knowledgeDocId: h.knowledgeDocId,
      documentId: h.documentId,
      docTitleBn: h.titleBn,
      docTitleEn: h.titleEn,
      pageNumber: h.pageNumber,
      pageCount: h.pageCount,
      sectionHeading: h.sectionHeading,
      quote: h.snippet,
      score: h.score,
    }));
  }
  return verified;
}

export function buildInsufficientEvidenceDoctorResponse(
  query: string,
): AiDoctorAnswerPayload {
  const lang = detectQueryLanguage(query);
  const answer =
    lang === 'bn'
      ? 'বর্তমান প্রকাশিত টেকনিক্যাল নলেজ লাইব্রেরিতে আপনার প্রশ্নের সাথে সরাসরি মিল থাকা পর্যাপ্ত যাচাইকৃত তথ্য পাওয়া যায়নি। অনুগ্রহ করে দেয়ালে ঘষামাজা, সারফেস প্রিপারেশন, পাউডারিং, বার্নিশিং, অ্যাডহেশন টেস্ট বা মেরামত সংক্রান্ত প্রশ্ন করুন, অথবা প্রাসঙ্গিক টেকনিক্যাল গাইড আপলোড ও প্রকাশ করুন।'
      : 'No sufficient verified evidence was found in the currently published Technical Knowledge Library for this question. Please ask about wall surface preparation, over-sanding, powdering, burnishing, adhesion testing, or upload and publish the relevant technical guide.';

  return {
    answer,
    language: lang,
    evidenceSufficient: false,
    generationMode: 'grounded_retrieval',
    citations: [],
    matchedPagesCount: 0,
    disclaimer:
      lang === 'bn'
        ? 'শুধুমাত্র প্রকাশিত টেকনিক্যাল ডকুমেন্ট থেকে যাচাইকৃত তথ্য দেখানো হয়েছে।'
        : 'Only verified evidence from published Technical Knowledge Library documents is reported.',
  };
}

export function hasSufficientKnowledgeEvidence(
  query: string,
  hits: KnowledgeSearchHit[],
): boolean {
  if (!hits.length) return false;
  const {primaryTerms} = tokenizeSearchQuery(query);
  if (!primaryTerms.length) return false;
  const topHit = hits[0];
  const matchedPrimarySet = new Set<string>();
  for (const hit of hits.slice(0, 2)) {
    for (const t of hit.matchedTerms) {
      if (primaryTerms.includes(t)) matchedPrimarySet.add(t);
    }
  }
  if (primaryTerms.length === 1) {
    return topHit.score >= 12 && matchedPrimarySet.size >= 1;
  }
  if (primaryTerms.length === 2) {
    return topHit.score >= 15 && matchedPrimarySet.size >= 1;
  }
  return topHit.score >= 22 && matchedPrimarySet.size >= 2;
}

export function buildAiDoctorDeterministicAnswer(
  query: string,
  hits: Array<KnowledgeSearchHit & {fullPageText?: string}>,
): AiDoctorAnswerPayload {
  if (!hasSufficientKnowledgeEvidence(query, hits)) {
    return buildInsufficientEvidenceDoctorResponse(query);
  }

  const lang = detectQueryLanguage(query);
  const topHits = hits.slice(0, 4);
  const citations: AiDoctorCitation[] = topHits.map((h) => ({
    knowledgeDocId: h.knowledgeDocId,
    documentId: h.documentId,
    docTitleBn: h.titleBn,
    docTitleEn: h.titleEn,
    pageNumber: h.pageNumber,
    pageCount: h.pageCount,
    sectionHeading: h.sectionHeading,
    quote: h.snippet,
    score: h.score,
  }));

  const bulletLines = topHits.map((h) => {
    const cleanText = sanitizeExtractedText(h.fullPageText || h.snippet);
    const lines = cleanText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && l !== h.sectionHeading)
      .slice(0, 5);
    const excerpt = lines.join(' ').slice(0, 380);
    const docLabel = lang === 'bn' ? h.titleBn : h.titleEn || h.titleBn;
    return `• [${docLabel} — Page ${h.pageNumber}/${h.pageCount}: ${h.sectionHeading}]\n  ${excerpt}${excerpt.length >= 380 ? '...' : ''}`;
  });

  const header =
    lang === 'bn'
      ? 'প্রকাশিত টেকনিক্যাল নলেজ লাইব্রেরি থেকে প্রাপ্ত যাচাইকৃত তথ্য ও সমাধান:'
      : 'Verified findings from the published Technical Knowledge Library:';

  return {
    answer: `${header}\n\n${bulletLines.join('\n\n')}`,
    language: lang,
    evidenceSufficient: true,
    generationMode: 'grounded_retrieval',
    citations,
    matchedPagesCount: topHits.length,
    disclaimer:
      lang === 'bn'
        ? 'উপরের প্রতিটি পয়েন্ট সংযুক্ত ডকুমেন্টের নির্দিষ্ট পৃষ্ঠা নম্বর থেকে সরাসরি উদ্ধৃত।'
        : 'Every finding above is grounded directly in the cited pages of published Technical Knowledge Library documents.',
  };
}


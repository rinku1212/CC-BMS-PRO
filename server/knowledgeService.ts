import {GoogleGenAI} from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {sanitizeFileName} from '../shared/businessCore.ts';
import {
  AI_DOCTOR_RESPONSE_JSON_SCHEMA,
  buildAiDoctorDeterministicAnswer,
  buildGeminiDoctorPrompt,
  buildGeminiDoctorSystemInstruction,
  buildInsufficientEvidenceDoctorResponse,
  canTransitionKnowledgeStatus,
  chunkPageText,
  detectPageSectionHeading,
  detectQueryLanguage,
  extractPageKeywords,
  hasSufficientKnowledgeEvidence,
  isValidKnowledgeStatus,
  normalizeKnowledgeSearchText,
  rankKnowledgeSearch,
  sanitizeExtractedText,
  verifyAndMapDoctorCitations,
  type AiDoctorAnswerPayload,
  type KnowledgeDocStatus,
  type KnowledgeSearchCandidate,
  type KnowledgeSearchHit,
} from '../shared/knowledgeCore.ts';
import {extractPdfPages, isValidPdfBytes} from '../shared/pdfExtractor.ts';
import {computeSha256Hex} from '../shared/securityCore.ts';
import {makeId, nowIso, UPLOADS_DIR} from './db.ts';
import {MAX_UPLOAD_BYTES, resolveUploadPathSafe} from './v31Helpers.ts';

export const BUILTIN_TECHNICAL_PDF = {
  slug: 'cc-kb-wall-over-sanding-over-smoothing',
  assetRelativePath: 'public/assets/aistudio/_______________________________________________________db928c99.pdf',
  storedFileName: 'deyal-otirikto-ghoshamaja-o-mosrinkoronjonito-somossa.pdf',
  titleBn: 'দেয়ালে অতিরিক্ত ঘষামাজা ও অতিরিক্ত মসৃণকরণজনিত সমস্যা',
  titleEn: 'Problems Caused by Excessive Sanding and Over-Smoothing of Walls',
  category: 'Surface Preparation & Wall Finishing',
  documentType: 'Technical Guide',
  language: 'Bengali / English',
  minExtractedPages: 24,
  tags: [
    'over-sanding',
    'over-smoothing',
    'burnishing',
    'surface-powdering',
    'sanding-scratches',
    'adhesion-test',
    'wall-finishing',
    'surface-preparation',
    'primer',
    'sealer',
    'ghoshamaja',
  ],
} as const;

export const BUILTIN_HANDBOOK_V51_PDF = {
  slug: 'cc-kb-waterproofing-handbook-v51',
  assetRelativePath: 'public/assets/aistudio/COLOUR_CAT_Handbook_v51_Final_Edition_PRINT_300dpi_c86654f8.pdf',
  storedFileName: 'colour-cat-waterproofing-handbook-v51.pdf',
  titleBn: 'ভবনের আর্দ্রতা নির্ণয়, ওয়াটারপ্রুফিং, মেরামত ও প্রতিরোধ (হ্যান্ডবুক v51)',
  titleEn: 'Complete Building Damp Diagnosis, Waterproofing, Repair & Prevention Handbook (v51)',
  category: 'Waterproofing & Damp Repair',
  documentType: 'Technical Handbook',
  language: 'Bengali / English',
  minExtractedPages: 310,
  tags: [
    'waterproofing',
    'handbook-v51',
    'damp-diagnosis',
    'rising-damp',
    'dpc',
    'roof-leakage',
    'terrace-waterproofing',
    'bathroom-leakage',
    'wet-area',
    'grout',
    'tile-adhesive',
    'basement-seepage',
    'lateral-damp',
    'hydrostatic-pressure',
    'efflorescence',
    'crack-repair',
    'pu-injection',
    'epoxy',
    'acrylic-coating',
    'bituminous-membrane',
    'moisture-meter',
    'thermal-inspection',
    'overhead-tank',
    'expansion-joint',
    'rebar-corrosion',
    'spalling',
    'আর্দ্রতা',
    'ওয়াটারপ্রুফিং',
    'ড্যাম্প',
    'ছাদ',
    'বাথরুম',
  ],
} as const;

export const BUILTIN_TECHNICAL_DOCUMENTS = [
  BUILTIN_TECHNICAL_PDF,
  BUILTIN_HANDBOOK_V51_PDF,
] as const;

const MAX_BUILTIN_SEED_BYTES = 32 * 1024 * 1024;

export function resolveBuiltinKnowledgeAssetPath(
  sha256: string,
  slug?: string,
): string | null {
  for (const item of BUILTIN_TECHNICAL_DOCUMENTS) {
    if (slug && item.slug === slug) {
      const candidate = path.resolve(process.cwd(), item.assetRelativePath);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  if (!sha256) return null;
  for (const item of BUILTIN_TECHNICAL_DOCUMENTS) {
    const candidate = path.resolve(process.cwd(), item.assetRelativePath);
    if (!fs.existsSync(candidate)) continue;
    // Fast filename/size check or fallback on slug match; caller may verify SHA if needed
    if (slug && item.slug === slug) return candidate;
  }
  return null;
}

export async function resolveVerifiedBuiltinAssetBySha(sha256: string): Promise<string | null> {
  if (!sha256) return null;
  for (const item of BUILTIN_TECHNICAL_DOCUMENTS) {
    const candidate = path.resolve(process.cwd(), item.assetRelativePath);
    if (!fs.existsSync(candidate)) continue;
    const itemSha = await computeSha256Hex(fs.readFileSync(candidate));
    if (itemSha === sha256) return candidate;
  }
  return null;
}

export interface KnowledgeExtractionLogEntry {
  at: string;
  event: string;
  pageNumber?: number;
  status?: string;
  message: string;
}

export interface SerializedKnowledgeDocument {
  id: string;
  slug: string;
  document_id: string | null;
  title_bn: string;
  title_en: string;
  category: string;
  document_type: string;
  language: string;
  status: KnowledgeDocStatus;
  source_file_name: string;
  source_sha256: string;
  page_count: number;
  extracted_pages_count: number;
  failed_pages_count: number;
  extraction_log: KnowledgeExtractionLogEntry[];
  tags: string[];
  is_protected: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  file_size?: number;
  mime_type?: string;
}

function parseJsonArray<T>(raw: unknown, fallback: T[] = []): T[] {
  if (Array.isArray(raw)) return raw as T[];
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function formatKnowledgeDocumentRow(
  row: Record<string, unknown>,
): SerializedKnowledgeDocument {
  return {
    id: String(row.id),
    slug: String(row.slug || ''),
    document_id: row.document_id ? String(row.document_id) : null,
    title_bn: String(row.title_bn || ''),
    title_en: String(row.title_en || ''),
    category: String(row.category || 'Surface Preparation & Wall Finishing'),
    document_type: String(row.document_type || 'Technical Guide'),
    language: String(row.language || 'Bengali / English'),
    status: (String(row.status || 'draft') as KnowledgeDocStatus),
    source_file_name: String(row.source_file_name || ''),
    source_sha256: String(row.source_sha256 || ''),
    page_count: Number(row.page_count || 0),
    extracted_pages_count: Number(row.extracted_pages_count || 0),
    failed_pages_count: Number(row.failed_pages_count || 0),
    extraction_log: parseJsonArray<KnowledgeExtractionLogEntry>(row.extraction_log_json),
    tags: parseJsonArray<string>(row.tags_json),
    is_protected: Number(row.is_protected || 0),
    created_by: String(row.created_by || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    ...(row.file_size !== undefined ? {file_size: Number(row.file_size || 0)} : {}),
    ...(row.mime_type !== undefined ? {mime_type: String(row.mime_type || 'application/pdf')} : {}),
  };
}

function slugifyTitle(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return ascii || 'technical-guide';
}

export interface RegisterKnowledgePdfParams {
  slug?: string;
  titleBn?: string;
  titleEn?: string;
  category?: string;
  documentType?: string;
  language?: string;
  sourceFileName: string;
  pdfBytes: Uint8Array;
  maxBytes?: number;
  tags?: string[];
  requestedStatus?: KnowledgeDocStatus;
  skipIndex?: boolean;
  isProtected?: boolean;
  createdBy?: string;
  upsertBySlug?: boolean;
}

export async function registerAndIndexKnowledgePdf(
  db: DatabaseSync,
  uploadsDir: string,
  params: RegisterKnowledgePdfParams,
): Promise<
  | {ok: true; document: SerializedKnowledgeDocument; warning?: string}
  | {ok: false; statusCode: number; error: string}
> {
  const bytes = params.pdfBytes;
  const maxAllowedBytes = params.maxBytes ?? MAX_UPLOAD_BYTES;
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > maxAllowedBytes) {
    return {
      ok: false,
      statusCode: 400,
      error: `PDF size must be between 1 byte and ${Math.round(maxAllowedBytes / (1024 * 1024))} MB.`,
    };
  }
  if (!isValidPdfBytes(bytes)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Invalid PDF file: missing %PDF- header or valid PDF EOF structure.',
    };
  }

  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, {recursive: true});
  }

  const safeFileName = sanitizeFileName(params.sourceFileName || 'technical-guide.pdf');
  const finalFileName = safeFileName.toLowerCase().endsWith('.pdf')
    ? safeFileName
    : `${safeFileName}.pdf`;
  const titleBn = String(params.titleBn || '').trim();
  const titleEn = String(params.titleEn || '').trim();
  if (!titleBn && !titleEn) {
    return {ok: false, statusCode: 400, error: 'At least a Bengali or English document title is required.'};
  }

  const category = String(params.category || 'Surface Preparation & Wall Finishing').trim() || 'Surface Preparation & Wall Finishing';
  const documentType = String(params.documentType || 'Technical Guide').trim() || 'Technical Guide';
  const language = String(params.language || 'Bengali / English').trim() || 'Bengali / English';
  const tags = Array.from(
    new Set((params.tags || []).map((t) => String(t || '').trim()).filter(Boolean)),
  ).slice(0, 35);

  const sha256 = await computeSha256Hex(bytes);
  const now = nowIso();

  let existingKdoc: Record<string, unknown> | undefined;
  if (params.slug && params.upsertBySlug) {
    existingKdoc = db
      .prepare(`SELECT * FROM knowledge_documents WHERE slug = ?`)
      .get(params.slug) as Record<string, unknown> | undefined;
  } else {
    const dupByHash = db
      .prepare(`SELECT id, slug, title_bn, title_en FROM knowledge_documents WHERE source_sha256 = ?`)
      .get(sha256) as Record<string, unknown> | undefined;
    if (dupByHash) {
      return {
        ok: false,
        statusCode: 409,
        error: `Identical document content (SHA-256 match) is already indexed as "${String(dupByHash.title_bn || dupByHash.title_en || dupByHash.slug)}". Re-index the existing document instead of creating a duplicate.`,
      };
    }
  }

  const kdocId = existingKdoc ? String(existingKdoc.id) : makeId('kdoc');
  let slug = params.slug
    ? String(params.slug).trim()
    : `${slugifyTitle(titleEn || finalFileName)}-${kdocId.slice(-6)}`;
  if (!existingKdoc) {
    const slugDup = db.prepare(`SELECT id FROM knowledge_documents WHERE slug = ?`).get(slug);
    if (slugDup) {
      slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    }
  }

  // Extract PDF pages before modifying DB unless skipIndex=true (Draft registration)
  let pageCount = 0;
  let extractedPagesCount = 0;
  let failedPagesCount = 0;
  let warning: string | undefined;
  const logEntries: KnowledgeExtractionLogEntry[] = [
    {at: now, event: 'registered', message: `Registered source PDF (${finalFileName}, ${bytes.byteLength} bytes).`},
  ];
  const pageDrafts: Array<{
    pageNumber: number;
    sectionHeading: string;
    rawText: string;
    normalizedText: string;
    keywordsText: string;
    charCount: number;
    extractionStatus: 'extracted' | 'empty' | 'failed';
    errorMessage: string;
    chunks: ReturnType<typeof chunkPageText>;
  }> = [];

  if (!params.skipIndex) {
    const extraction = await extractPdfPages(bytes);
    pageCount = extraction.pageCount;
    extractedPagesCount = extraction.extractedPagesCount;
    failedPagesCount = extraction.failedPagesCount;

    if (!extraction.validPdf) {
      logEntries.push({
        at: now,
        event: 'extraction_failed',
        status: 'failed',
        message: extraction.error || 'PDF structure could not be parsed.',
      });
    } else {
      for (const p of extraction.pages) {
        const cleanRaw = sanitizeExtractedText(p.rawText);
        const sectionHeading = cleanRaw
          ? detectPageSectionHeading(cleanRaw, p.pageNumber)
          : `Page ${p.pageNumber}`;
        const normalizedText = cleanRaw ? normalizeKnowledgeSearchText(cleanRaw) : '';
        const keywordsText = cleanRaw ? extractPageKeywords(cleanRaw, sectionHeading) : '';
        const chunks = cleanRaw ? chunkPageText(cleanRaw, p.pageNumber, sectionHeading) : [];
        pageDrafts.push({
          pageNumber: p.pageNumber,
          sectionHeading,
          rawText: cleanRaw,
          normalizedText,
          keywordsText,
          charCount: cleanRaw.length,
          extractionStatus: p.status,
          errorMessage: p.error || '',
          chunks,
        });
        if (p.status === 'failed') {
          logEntries.push({
            at: now,
            event: 'page_extraction_failed',
            pageNumber: p.pageNumber,
            status: 'failed',
            message: p.error || `Page ${p.pageNumber} stream could not be decoded.`,
          });
        } else if (p.status === 'empty') {
          logEntries.push({
            at: now,
            event: 'page_empty',
            pageNumber: p.pageNumber,
            status: 'empty',
            message: `Page ${p.pageNumber} contains no selectable text.`,
          });
        }
      }
      logEntries.push({
        at: now,
        event: 'indexed',
        status: failedPagesCount > 0 ? 'partial' : 'complete',
        message: `Processed ${pageCount} pages (${extractedPagesCount} extracted, ${failedPagesCount} failed).`,
      });
    }
  } else {
    logEntries.push({
      at: now,
      event: 'draft_saved',
      status: 'draft',
      message: 'Document registered in Draft status; page indexing deferred.',
    });
  }

  let finalStatus: KnowledgeDocStatus = 'draft';
  if (params.skipIndex) {
    finalStatus = 'draft';
  } else if (extractedPagesCount > 0) {
    if (params.requestedStatus === 'published') {
      finalStatus = 'published';
    } else if (params.requestedStatus === 'archived') {
      finalStatus = 'archived';
    } else {
      finalStatus = 'indexed';
    }
  } else {
    finalStatus = 'draft';
    if (params.requestedStatus && params.requestedStatus !== 'draft') {
      warning =
        'No readable page text was extracted from this PDF; document saved as Draft with failure details logged.';
    }
  }

  // Persist file in central uploadsDir and link central documents record
  const docId = existingKdoc?.document_id ? String(existingKdoc.document_id) : makeId('doc');
  const storedName = `${docId}_${finalFileName}`;
  const targetPath = resolveUploadPathSafe(storedName, uploadsDir);
  if (!targetPath) {
    return {ok: false, statusCode: 400, error: 'Unsafe target filename.'};
  }

  const existingDocRow = existingKdoc?.document_id
    ? (db.prepare(`SELECT stored_name FROM documents WHERE id = ?`).get(String(existingKdoc.document_id)) as
        | {stored_name: string}
        | undefined)
    : undefined;

  let wroteNewFile = false;
  if (!existingDocRow || !resolveUploadPathSafe(existingDocRow.stored_name, uploadsDir) || !fs.existsSync(resolveUploadPathSafe(existingDocRow.stored_name, uploadsDir)!)) {
    fs.writeFileSync(targetPath, bytes);
    wroteNewFile = true;
  }

  const activeStoredName = existingDocRow?.stored_name && !wroteNewFile ? existingDocRow.stored_name : storedName;
  const isProtectedNum = Number(Boolean(params.isProtected));
  const createdBy = String(params.createdBy || existingKdoc?.created_by || 'staff');

  let txOpen = false;
  try {
    db.exec('BEGIN IMMEDIATE;');
    txOpen = true;

    const docExists = db.prepare(`SELECT id FROM documents WHERE id = ?`).get(docId);
    if (docExists) {
      db.prepare(
        `UPDATE documents SET category=?, title=?, file_name=?, stored_name=?, mime_type='application/pdf', file_size=?, is_protected=?, sha256=?, updated_at=? WHERE id=?`,
      ).run(
        'Technical Knowledge',
        titleBn || titleEn || finalFileName,
        finalFileName,
        activeStoredName,
        bytes.byteLength,
        isProtectedNum,
        sha256,
        now,
        docId,
      );
    } else {
      db.prepare(
        `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, storage_backend, r2_key, sha256, upload_status, created_at, updated_at)
         VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, 'Technical Knowledge', ?, ?, ?, 'application/pdf', ?, ?, ?, 0, ?, 'local', '', ?, 'committed', ?, ?)`,
      ).run(
        docId,
        titleBn || titleEn || finalFileName,
        finalFileName,
        activeStoredName,
        bytes.byteLength,
        titleEn || '',
        `Linked to Technical Knowledge Library (${slug})`,
        isProtectedNum,
        sha256,
        now,
        now,
      );
    }

    if (existingKdoc) {
      db.prepare(
        `UPDATE knowledge_documents
         SET document_id=?, title_bn=?, title_en=?, category=?, document_type=?, language=?, status=?,
             source_file_name=?, source_sha256=?, page_count=?, extracted_pages_count=?, failed_pages_count=?,
             extraction_log_json=?, tags_json=?, is_protected=?, updated_at=?
         WHERE id=?`,
      ).run(
        docId,
        titleBn,
        titleEn,
        category,
        documentType,
        language,
        finalStatus,
        finalFileName,
        sha256,
        pageCount,
        extractedPagesCount,
        failedPagesCount,
        JSON.stringify(logEntries),
        JSON.stringify(tags),
        isProtectedNum,
        now,
        kdocId,
      );
    } else {
      db.prepare(
        `INSERT INTO knowledge_documents
         (id, slug, document_id, title_bn, title_en, category, document_type, language, status, source_file_name, source_sha256, page_count, extracted_pages_count, failed_pages_count, extraction_log_json, tags_json, is_protected, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        kdocId,
        slug,
        docId,
        titleBn,
        titleEn,
        category,
        documentType,
        language,
        finalStatus,
        finalFileName,
        sha256,
        pageCount,
        extractedPagesCount,
        failedPagesCount,
        JSON.stringify(logEntries),
        JSON.stringify(tags),
        isProtectedNum,
        createdBy,
        now,
        now,
      );
    }

    // Idempotent page + chunk replacement
    db.prepare(`DELETE FROM knowledge_chunks WHERE knowledge_doc_id = ?`).run(kdocId);
    db.prepare(`DELETE FROM knowledge_pages WHERE knowledge_doc_id = ?`).run(kdocId);

    const insertPage = db.prepare(
      `INSERT INTO knowledge_pages
       (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text, char_count, extraction_status, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertChunk = db.prepare(
      `INSERT INTO knowledge_chunks
       (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const p of pageDrafts) {
      insertPage.run(
        makeId('kpg'),
        kdocId,
        p.pageNumber,
        p.sectionHeading,
        p.rawText,
        p.normalizedText,
        p.keywordsText,
        p.charCount,
        p.extractionStatus,
        p.errorMessage,
        now,
        now,
      );
      for (const ch of p.chunks) {
        insertChunk.run(
          makeId('kch'),
          kdocId,
          ch.pageNumber,
          ch.chunkIndex,
          ch.sectionHeading,
          ch.chunkText,
          ch.normalizedText,
          ch.charCount,
          now,
        );
      }
    }

    db.exec('COMMIT;');
    txOpen = false;
  } catch (err) {
    if (txOpen) db.exec('ROLLBACK;');
    if (wroteNewFile && fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    return {
      ok: false,
      statusCode: 500,
      error: err instanceof Error ? err.message : 'Failed to store knowledge document.',
    };
  }

  const saved = db
    .prepare(
      `SELECT kd.*, d.file_size, d.mime_type
       FROM knowledge_documents kd
       LEFT JOIN documents d ON d.id = kd.document_id
       WHERE kd.id = ?`,
    )
    .get(kdocId) as Record<string, unknown>;

  return {
    ok: true,
    document: formatKnowledgeDocumentRow(saved),
    ...(warning ? {warning} : {}),
  };
}

export async function reindexKnowledgeDocument(
  db: DatabaseSync,
  uploadsDir: string,
  knowledgeDocId: string,
): Promise<
  | {ok: true; document: SerializedKnowledgeDocument}
  | {ok: false; statusCode: number; error: string}
> {
  const kdoc = db
    .prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
    .get(knowledgeDocId) as Record<string, unknown> | undefined;
  if (!kdoc) {
    return {ok: false, statusCode: 404, error: 'Knowledge document not found.'};
  }
  if (!kdoc.document_id) {
    return {ok: false, statusCode: 404, error: 'Linked PDF binary record not found.'};
  }
  const docRow = db
    .prepare(`SELECT * FROM documents WHERE id = ?`)
    .get(String(kdoc.document_id)) as Record<string, unknown> | undefined;
  if (!docRow) {
    return {ok: false, statusCode: 404, error: 'Linked PDF file metadata missing.'};
  }
  let filePath = resolveUploadPathSafe(String(docRow.stored_name || ''), uploadsDir);
  if ((!filePath || !fs.existsSync(filePath)) && Number(kdoc.is_protected) === 1) {
    filePath = await resolveVerifiedBuiltinAssetBySha(String(kdoc.source_sha256 || ''));
  }
  if (!filePath || !fs.existsSync(filePath)) {
    return {ok: false, statusCode: 404, error: 'Source PDF file missing from storage.'};
  }

  const bytes = fs.readFileSync(filePath);
  const now = nowIso();
  const prevLog = parseJsonArray<KnowledgeExtractionLogEntry>(kdoc.extraction_log_json);

  if (!isValidPdfBytes(bytes)) {
    const failedLog = [
      ...prevLog,
      {at: now, event: 'reindex_failed', status: 'failed', message: 'Source PDF header/EOF validation failed.'},
    ].slice(-40);
    db.prepare(
      `UPDATE knowledge_documents SET failed_pages_count = MAX(1, failed_pages_count), extraction_log_json = ?, updated_at = ? WHERE id = ?`,
    ).run(JSON.stringify(failedLog), now, knowledgeDocId);
    return {ok: false, statusCode: 400, error: 'Source PDF file failed structural validation.'};
  }

  const extraction = await extractPdfPages(bytes);
  const logAdditions: KnowledgeExtractionLogEntry[] = [];
  const pageDrafts: Array<{
    pageNumber: number;
    sectionHeading: string;
    rawText: string;
    normalizedText: string;
    keywordsText: string;
    charCount: number;
    extractionStatus: 'extracted' | 'empty' | 'failed';
    errorMessage: string;
    chunks: ReturnType<typeof chunkPageText>;
  }> = [];

  if (!extraction.validPdf) {
    logAdditions.push({
      at: now,
      event: 'reindex_failed',
      status: 'failed',
      message: extraction.error || 'PDF extraction aborted.',
    });
  } else {
    for (const p of extraction.pages) {
      const cleanRaw = sanitizeExtractedText(p.rawText);
      const sectionHeading = cleanRaw
        ? detectPageSectionHeading(cleanRaw, p.pageNumber)
        : `Page ${p.pageNumber}`;
      const normalizedText = cleanRaw ? normalizeKnowledgeSearchText(cleanRaw) : '';
      const keywordsText = cleanRaw ? extractPageKeywords(cleanRaw, sectionHeading) : '';
      const chunks = cleanRaw ? chunkPageText(cleanRaw, p.pageNumber, sectionHeading) : [];
      pageDrafts.push({
        pageNumber: p.pageNumber,
        sectionHeading,
        rawText: cleanRaw,
        normalizedText,
        keywordsText,
        charCount: cleanRaw.length,
        extractionStatus: p.status,
        errorMessage: p.error || '',
        chunks,
      });
      if (p.status === 'failed') {
        logAdditions.push({
          at: now,
          event: 'page_extraction_failed',
          pageNumber: p.pageNumber,
          status: 'failed',
          message: p.error || `Page ${p.pageNumber} stream error.`,
        });
      }
    }
    logAdditions.push({
      at: now,
      event: 'reindexed',
      status: extraction.failedPagesCount > 0 ? 'partial' : 'complete',
      message: `Re-indexed ${extraction.pageCount} pages (${extraction.extractedPagesCount} extracted, ${extraction.failedPagesCount} failed).`,
    });
  }

  const currentStatus = String(kdoc.status || 'draft') as KnowledgeDocStatus;
  let nextStatus: KnowledgeDocStatus = currentStatus;
  if (extraction.extractedPagesCount > 0 && currentStatus === 'draft') {
    nextStatus = 'indexed';
  } else if (extraction.extractedPagesCount === 0 && currentStatus === 'published') {
    nextStatus = 'draft';
  }

  const mergedLog = [...prevLog, ...logAdditions].slice(-40);
  let txOpen = false;
  try {
    db.exec('BEGIN IMMEDIATE;');
    txOpen = true;
    db.prepare(
      `UPDATE knowledge_documents
       SET status=?, page_count=?, extracted_pages_count=?, failed_pages_count=?, extraction_log_json=?, updated_at=?
       WHERE id=?`,
    ).run(
      nextStatus,
      extraction.pageCount,
      extraction.extractedPagesCount,
      extraction.failedPagesCount,
      JSON.stringify(mergedLog),
      now,
      knowledgeDocId,
    );

    if (extraction.validPdf) {
      db.prepare(`DELETE FROM knowledge_chunks WHERE knowledge_doc_id = ?`).run(knowledgeDocId);
      db.prepare(`DELETE FROM knowledge_pages WHERE knowledge_doc_id = ?`).run(knowledgeDocId);

      const insertPage = db.prepare(
        `INSERT INTO knowledge_pages
         (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text, char_count, extraction_status, error_message, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertChunk = db.prepare(
        `INSERT INTO knowledge_chunks
         (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const p of pageDrafts) {
        insertPage.run(
          makeId('kpg'),
          knowledgeDocId,
          p.pageNumber,
          p.sectionHeading,
          p.rawText,
          p.normalizedText,
          p.keywordsText,
          p.charCount,
          p.extractionStatus,
          p.errorMessage,
          now,
          now,
        );
        for (const ch of p.chunks) {
          insertChunk.run(
            makeId('kch'),
            knowledgeDocId,
            ch.pageNumber,
            ch.chunkIndex,
            ch.sectionHeading,
            ch.chunkText,
            ch.normalizedText,
            ch.charCount,
            now,
          );
        }
      }
    }

    db.exec('COMMIT;');
    txOpen = false;
  } catch (err) {
    if (txOpen) db.exec('ROLLBACK;');
    return {
      ok: false,
      statusCode: 500,
      error: err instanceof Error ? err.message : 'Re-indexing failed.',
    };
  }

  const updated = db
    .prepare(
      `SELECT kd.*, d.file_size, d.mime_type
       FROM knowledge_documents kd
       LEFT JOIN documents d ON d.id = kd.document_id
       WHERE kd.id = ?`,
    )
    .get(knowledgeDocId) as Record<string, unknown>;
  return {ok: true, document: formatKnowledgeDocumentRow(updated)};
}

export async function ensureBuiltinKnowledgeDocuments(
  db: DatabaseSync,
  uploadsDir: string = UPLOADS_DIR,
): Promise<SerializedKnowledgeDocument | null> {
  let primaryDoc: SerializedKnowledgeDocument | null = null;

  for (const item of BUILTIN_TECHNICAL_DOCUMENTS) {
    const assetPath = path.resolve(process.cwd(), item.assetRelativePath);
    if (!fs.existsSync(assetPath)) {
      console.warn(`Built-in technical knowledge PDF not found at ${assetPath}`);
      continue;
    }

    const bytes = fs.readFileSync(assetPath);
    const sha256 = await computeSha256Hex(bytes);

    const existing = db
      .prepare(
        `SELECT kd.*, d.stored_name, d.file_size, d.mime_type
         FROM knowledge_documents kd
         LEFT JOIN documents d ON d.id = kd.document_id
         WHERE kd.slug = ?`,
      )
      .get(item.slug) as Record<string, unknown> | undefined;

    if (
      existing &&
      String(existing.source_sha256 || '') === sha256 &&
      Number(existing.extracted_pages_count || 0) >= item.minExtractedPages &&
      String(existing.status || '') === 'published' &&
      existing.stored_name
    ) {
      const filePath = resolveUploadPathSafe(String(existing.stored_name), uploadsDir);
      if (filePath && fs.existsSync(filePath)) {
        const formatted = formatKnowledgeDocumentRow(existing);
        if (!primaryDoc) primaryDoc = formatted;
        continue;
      }
    }

    const res = await registerAndIndexKnowledgePdf(db, uploadsDir, {
      slug: item.slug,
      titleBn: item.titleBn,
      titleEn: item.titleEn,
      category: item.category,
      documentType: item.documentType,
      language: item.language,
      sourceFileName: item.storedFileName,
      pdfBytes: bytes,
      maxBytes: MAX_BUILTIN_SEED_BYTES,
      tags: [...item.tags],
      requestedStatus: 'published',
      isProtected: true,
      createdBy: 'system',
      upsertBySlug: true,
    });
    if (!res.ok) {
      console.error(`Failed to seed built-in technical knowledge PDF (${item.slug}): ${res.error}`);
      continue;
    }
    if (!primaryDoc) primaryDoc = res.document;
  }

  return primaryDoc;
}

export function listKnowledgeDocuments(
  db: DatabaseSync,
  filters?: {status?: string; category?: string; language?: string; q?: string},
): SerializedKnowledgeDocument[] {
  let sql = `SELECT kd.*, d.file_size, d.mime_type
             FROM knowledge_documents kd
             LEFT JOIN documents d ON d.id = kd.document_id
             WHERE 1=1`;
  const params: string[] = [];

  if (filters?.status && filters.status !== 'all' && isValidKnowledgeStatus(filters.status)) {
    sql += ` AND kd.status = ?`;
    params.push(filters.status);
  }
  if (filters?.category && filters.category !== 'All') {
    sql += ` AND kd.category = ?`;
    params.push(filters.category);
  }
  if (filters?.language && filters.language !== 'All') {
    sql += ` AND kd.language LIKE ?`;
    params.push(`%${filters.language}%`);
  }
  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    sql += ` AND (kd.title_bn LIKE ? OR kd.title_en LIKE ? OR kd.category LIKE ? OR kd.tags_json LIKE ?)`;
    params.push(like, like, like, like);
  }
  sql += ` ORDER BY kd.is_protected DESC, kd.updated_at DESC`;
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map(formatKnowledgeDocumentRow);
}

export function getKnowledgeDocumentDetail(
  db: DatabaseSync,
  id: string,
): {
  document: SerializedKnowledgeDocument;
  pages: Array<{
    id: string;
    page_number: number;
    section_heading: string;
    raw_text: string;
    keywords_text: string;
    char_count: number;
    extraction_status: string;
    error_message: string;
  }>;
} | null {
  const row = db
    .prepare(
      `SELECT kd.*, d.file_size, d.mime_type
       FROM knowledge_documents kd
       LEFT JOIN documents d ON d.id = kd.document_id
       WHERE kd.id = ? OR kd.slug = ?`,
    )
    .get(id, id) as Record<string, unknown> | undefined;
  if (!row) return null;

  const pages = db
    .prepare(
      `SELECT id, page_number, section_heading, raw_text, keywords_text, char_count, extraction_status, error_message
       FROM knowledge_pages
       WHERE knowledge_doc_id = ?
       ORDER BY page_number ASC`,
    )
    .all(String(row.id)) as Array<{
    id: string;
    page_number: number;
    section_heading: string;
    raw_text: string;
    keywords_text: string;
    char_count: number;
    extraction_status: string;
    error_message: string;
  }>;

  return {
    document: formatKnowledgeDocumentRow(row),
    pages,
  };
}

export function transitionKnowledgeDocumentStatus(
  db: DatabaseSync,
  id: string,
  nextStatusRaw: string,
):
  | {ok: true; document: SerializedKnowledgeDocument}
  | {ok: false; statusCode: number; error: string} {
  const existing = db
    .prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    return {ok: false, statusCode: 404, error: 'Knowledge document not found.'};
  }
  if (!isValidKnowledgeStatus(nextStatusRaw)) {
    return {ok: false, statusCode: 400, error: 'Invalid status. Expected draft, indexed, published, or archived.'};
  }
  const check = canTransitionKnowledgeStatus(
    String(existing.status || 'draft'),
    nextStatusRaw,
    Number(existing.extracted_pages_count || 0),
  );
  if (check.allowed === false) {
    return {ok: false, statusCode: 400, error: check.error};
  }

  const now = nowIso();
  const prevLog = parseJsonArray<KnowledgeExtractionLogEntry>(existing.extraction_log_json);
  const nextLog = [
    ...prevLog,
    {
      at: now,
      event: 'status_changed',
      status: nextStatusRaw,
      message: `Workflow status changed from ${String(existing.status)} to ${nextStatusRaw}.`,
    },
  ].slice(-40);

  db.prepare(
    `UPDATE knowledge_documents SET status = ?, extraction_log_json = ?, updated_at = ? WHERE id = ?`,
  ).run(nextStatusRaw, JSON.stringify(nextLog), now, id);

  const updated = db
    .prepare(
      `SELECT kd.*, d.file_size, d.mime_type
       FROM knowledge_documents kd
       LEFT JOIN documents d ON d.id = kd.document_id
       WHERE kd.id = ?`,
    )
    .get(id) as Record<string, unknown>;
  return {ok: true, document: formatKnowledgeDocumentRow(updated)};
}

export function deleteKnowledgeDocument(
  db: DatabaseSync,
  uploadsDir: string,
  id: string,
): {ok: true} | {ok: false; statusCode: number; error: string} {
  const existing = db
    .prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    return {ok: false, statusCode: 404, error: 'Knowledge document not found.'};
  }
  if (Number(existing.is_protected) === 1) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Protected technical reference document cannot be permanently deleted. Archive it instead.',
    };
  }

  const docId = existing.document_id ? String(existing.document_id) : null;
  let filePathToDelete: string | null = null;
  if (docId) {
    const docRow = db
      .prepare(`SELECT stored_name, is_protected FROM documents WHERE id = ?`)
      .get(docId) as {stored_name: string; is_protected: number} | undefined;
    if (docRow && Number(docRow.is_protected) !== 1) {
      filePathToDelete = resolveUploadPathSafe(docRow.stored_name, uploadsDir);
    }
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`DELETE FROM knowledge_documents WHERE id = ?`).run(id);
    if (docId) {
      db.prepare(`DELETE FROM documents WHERE id = ? AND is_protected = 0`).run(docId);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    return {
      ok: false,
      statusCode: 500,
      error: err instanceof Error ? err.message : 'Failed to delete knowledge document.',
    };
  }

  if (filePathToDelete && fs.existsSync(filePathToDelete)) {
    try {
      fs.unlinkSync(filePathToDelete);
    } catch {
      // Ignore post-commit file cleanup error
    }
  }
  return {ok: true};
}

export function searchKnowledgeLibrary(
  db: DatabaseSync,
  params: {
    query: string;
    status?: string;
    category?: string;
    language?: string;
    docId?: string;
    includeUnpublished?: boolean;
    limit?: number;
  },
): KnowledgeSearchHit[] {
  let sql = `SELECT kc.id, kc.knowledge_doc_id, kc.page_number, kc.chunk_index, kc.section_heading,
                    kc.chunk_text, kc.normalized_text,
                    kd.slug as doc_slug, kd.document_id, kd.title_bn, kd.title_en,
                    kd.category, kd.document_type, kd.language, kd.status as doc_status,
                    kd.page_count, kd.tags_json
             FROM knowledge_chunks kc
             JOIN knowledge_documents kd ON kd.id = kc.knowledge_doc_id
             WHERE 1=1`;
  const sqlParams: string[] = [];

  if (params.status && params.status !== 'all' && isValidKnowledgeStatus(params.status)) {
    sql += ` AND kd.status = ?`;
    sqlParams.push(params.status);
  } else if (!params.includeUnpublished) {
    sql += ` AND kd.status = 'published'`;
  }

  if (params.category && params.category !== 'All') {
    sql += ` AND kd.category = ?`;
    sqlParams.push(params.category);
  }
  if (params.docId && params.docId !== 'all') {
    sql += ` AND kd.id = ?`;
    sqlParams.push(params.docId);
  }

  const rows = db.prepare(sql).all(...sqlParams) as Array<
    Omit<KnowledgeSearchCandidate, 'tags'> & {tags_json?: string}
  >;
  const candidates: KnowledgeSearchCandidate[] = rows.map((r) => ({
    ...r,
    tags: parseJsonArray<string>(r.tags_json),
  }));

  return rankKnowledgeSearch(candidates, params.query, {
    limit: params.limit ?? 12,
    docIdFilter: params.docId && params.docId !== 'all' ? params.docId : undefined,
    languageFilter: params.language,
  });
}

export async function askAiBuildingDoctor(
  db: DatabaseSync,
  params: {
    query: string;
    docId?: string;
    language?: string;
    history?: Array<{role: 'user' | 'assistant'; content: string}>;
  },
  options?: {geminiApiKey?: string},
): Promise<AiDoctorAnswerPayload> {
  const query = String(params.query || '').trim();
  if (!query) {
    return buildInsufficientEvidenceDoctorResponse('');
  }

  const safeHistory = Array.isArray(params.history)
    ? params.history
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0,
        )
        .slice(-6)
        .map((m) => ({role: m.role, content: m.content.trim().slice(0, 600)}))
    : [];

  // For short follow-up questions, blend the last user question into retrieval keywords.
  let retrievalQuery = query;
  if (query.length < 40 && safeHistory.length > 0) {
    const prevUser = [...safeHistory].reverse().find((m) => m.role === 'user');
    if (prevUser) {
      retrievalQuery = `${prevUser.content.slice(0, 160)} ${query}`;
    }
  }

  // Strictly retrieve from PUBLISHED technical knowledge documents only
  const hits = searchKnowledgeLibrary(db, {
    query: retrievalQuery,
    status: 'published',
    docId: params.docId,
    includeUnpublished: false,
    limit: 6,
  });

  if (!hasSufficientKnowledgeEvidence(query, hits) && !hasSufficientKnowledgeEvidence(retrievalQuery, hits)) {
    return buildInsufficientEvidenceDoctorResponse(query);
  }

  const pageStmt = db.prepare(
    `SELECT raw_text FROM knowledge_pages WHERE knowledge_doc_id = ? AND page_number = ?`,
  );
  const enrichedHits = hits.map((h) => {
    const pRow = pageStmt.get(h.knowledgeDocId, h.pageNumber) as {raw_text?: string} | undefined;
    return {
      ...h,
      fullPageText: pRow?.raw_text ? sanitizeExtractedText(pRow.raw_text) : h.snippet,
    };
  });

  const apiKey = String(options?.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const hasRealGeminiKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
  let fallbackReason: AiDoctorAnswerPayload['fallbackReason'] = hasRealGeminiKey
    ? 'citation_unverified'
    : 'gemini_unconfigured';

  if (hasRealGeminiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });
      const prompt = buildGeminiDoctorPrompt(query, enrichedHits, safeHistory);
      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: prompt,
          system_instruction: buildGeminiDoctorSystemInstruction(),
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: JSON.parse(JSON.stringify(AI_DOCTOR_RESPONSE_JSON_SCHEMA)),
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini request timed out after 15s')), 15000),
        ),
      ]);

      const rawOutput = interaction.output_text?.trim();
      if (rawOutput) {
        const parsed = JSON.parse(rawOutput) as {
          answer?: string;
          evidenceSufficient?: boolean;
          citedPassages?: Array<{knowledgeDocId?: string; pageNumber?: number; quote?: string}>;
        };
        const lang = detectQueryLanguage(query);
        if (parsed.evidenceSufficient === false) {
          const fallbackInsuff = buildInsufficientEvidenceDoctorResponse(query);
          return {
            ...fallbackInsuff,
            generationMode: 'gemini',
            ...(parsed.answer?.trim() ? {answer: sanitizeExtractedText(parsed.answer)} : {}),
          };
        }
        const verifiedCitations = verifyAndMapDoctorCitations(parsed.citedPassages, enrichedHits);
        if (parsed.answer?.trim() && verifiedCitations.length > 0) {
          return {
            answer: sanitizeExtractedText(parsed.answer),
            language: lang,
            evidenceSufficient: true,
            generationMode: 'gemini',
            citations: verifiedCitations,
            matchedPagesCount: enrichedHits.length,
            disclaimer:
              lang === 'bn'
                ? 'উপরের উত্তর এবং প্রতিটি পৃষ্ঠা-উদ্ধৃতি প্রকাশিত টেকনিক্যাল নলেজ লাইব্রেরি থেকে যাচাইকৃত।'
                : 'Answer and every page citation above are grounded in verified passages from the published Technical Knowledge Library.',
          };
        }
        fallbackReason = 'citation_unverified';
      } else {
        fallbackReason = 'gemini_error';
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      fallbackReason = msg.toLowerCase().includes('timed out') ? 'gemini_timeout' : 'gemini_error';
      console.warn(
        'AI Building Doctor Gemini synthesis fell back to deterministic grounded retrieval:',
        msg,
      );
    }
  }

  return {
    ...buildAiDoctorDeterministicAnswer(query, enrichedHits),
    fallbackReason,
  };
}

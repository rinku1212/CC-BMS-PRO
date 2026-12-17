import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import {DatabaseSync} from 'node:sqlite';

import {createApiApp} from '../server/apiApp.ts';
import {createIsolatedDb} from '../server/db.ts';
import {
  BUILTIN_HANDBOOK_V51_PDF,
  BUILTIN_TECHNICAL_PDF,
  ensureBuiltinKnowledgeDocuments,
} from '../server/knowledgeService.ts';
import {extractPdfPages} from '../shared/pdfExtractor.ts';
import {verifyAndMapDoctorCitations} from '../shared/knowledgeCore.ts';
import worker, {type Env} from '../cloudflare/worker.ts';
import type {
  D1Database,
  D1PreparedStatement,
  R2Bucket,
  R2ObjectBody,
  R2ObjectHead,
} from '../cloudflare/workerHelpers.ts';

function buildMinimalTextPdf(pagesText: string[], corruptStream = false): Buffer {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages
  const pageObjNums: number[] = [];
  const fontObjNum = 3 + pagesText.length * 2;
  for (let i = 0; i < pagesText.length; i++) {
    pageObjNums.push(3 + i * 2);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pagesText.length} >>\nendobj\n`,
  );

  for (let i = 0; i < pagesText.length; i++) {
    const pNum = 3 + i * 2;
    const cNum = pNum + 1;
    const safeEsc = pagesText[i].replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const streamBody = `BT /F1 12 Tf 72 720 Td (${safeEsc}) Tj ET`;
    objects.push(
      `${pNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${cNum} 0 R >>\nendobj\n`,
    );
    if (corruptStream) {
      objects.push(
        `${cNum} 0 obj\n<< /Length 14 /Filter /FlateDecode >>\nstream\nCORRUPT_ZLIB!!\nendstream\nendobj\n`,
      );
    } else {
      objects.push(
        `${cNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
      );
    }
  }

  objects.push(
    `${fontObjNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  );

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function createSqliteBackedD1(db: DatabaseSync): D1Database {
  function bindStmt(query: string, params: unknown[]): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return bindStmt(query, values);
      },
      async all<T = Record<string, unknown>>() {
        const rows = db.prepare(query).all(...(params as any[])) as T[];
        return {results: rows};
      },
      async first<T = Record<string, unknown>>() {
        const row = db.prepare(query).get(...(params as any[])) as T | undefined;
        return row ?? null;
      },
      async run() {
        const res = db.prepare(query).run(...(params as any[]));
        return {success: true, meta: {changes: Number(res.changes || 0)}};
      },
    };
  }
  return {
    prepare(query: string) {
      return bindStmt(query, []);
    },
  };
}

function createMemoryR2Bucket(): R2Bucket & {store: Map<string, Uint8Array>} {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key, value) {
      const bytes =
        value instanceof Uint8Array
          ? value
          : typeof value === 'string'
            ? new TextEncoder().encode(value)
            : new Uint8Array(value as ArrayBuffer);
      store.set(key, bytes);
      return {key, size: bytes.byteLength} as R2ObjectHead;
    },
    async get(key) {
      const b = store.get(key);
      if (!b) return null;
      return {
        size: b.byteLength,
        async arrayBuffer() {
          return b.slice().buffer;
        },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(b);
            controller.close();
          },
        }),
      } as R2ObjectBody;
    },
    async head(key) {
      const b = store.get(key);
      if (!b) return null;
      return {key, size: b.byteLength} as R2ObjectHead;
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
    async list(options) {
      const prefix = options?.prefix || '';
      const objects = Array.from(store.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, b]) => ({key, size: b.byteLength}));
      return {objects, truncated: false};
    },
  };
}

describe('Technical Knowledge Library & AI Building Doctor Integration', () => {
  const TEST_SECRET = 'knowledge_test_secret_at_least_32_bytes_long';
  let db: DatabaseSync;
  let uploadsDir: string;
  let server: http.Server;
  let baseUrl = '';
  let adminToken = '';
  let staffToken = '';
  let viewerToken = '';
  let builtinDocId = '';
  let builtinCentralDocId = '';
  const prevGeminiKey = process.env.GEMINI_API_KEY;

  before(async () => {
    delete process.env.GEMINI_API_KEY;
    db = createIsolatedDb();
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-kb-uploads-'));
    const seeded = await ensureBuiltinKnowledgeDocuments(db, uploadsDir);
    assert.ok(seeded, 'Built-in 24-page Bengali/English PDF must seed cleanly');
    builtinDocId = seeded.id;
    builtinCentralDocId = seeded.document_id || '';

    const app = createApiApp(db, uploadsDir, {
      sessionSecret: TEST_SECRET,
      rateLimitOverride: {
        auth_login: {max: 100, windowMs: 60_000},
        admin: {max: 500, windowMs: 60_000},
        upload: {max: 500, windowMs: 60_000},
        write: {max: 2000, windowMs: 60_000},
        read: {max: 5000, windowMs: 60_000},
      },
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as {port: number};
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        email: 'kb-admin@colourcat.local',
        display_name: 'KB Admin',
        password: 'StrongKbAdminPassword123!',
      }),
    });
    assert.equal(bootRes.status, 200);
    adminToken = ((await bootRes.json()) as any).token;

    const createUser = async (email: string, role: 'staff' | 'viewer') => {
      const pw = `Strong${role}Password123!`;
      const cu = await fetch(`${baseUrl}/api/auth/users`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({email, role, auth_provider: 'password', password: pw}),
      });
      assert.equal(cu.status, 200);
      const lr = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, password: pw}),
      });
      assert.equal(lr.status, 200);
      return ((await lr.json()) as any).token as string;
    };

    staffToken = await createUser('kb-staff@colourcat.local', 'staff');
    viewerToken = await createUser('kb-viewer@colourcat.local', 'viewer');
  });

  after(async () => {
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(uploadsDir, {recursive: true, force: true});
  });

  async function apiCall(method: string, pathname: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      // raw
    }
    return {status: res.status, headers: res.headers, data};
  }

  it('extracts all 24 pages of the supplied Bengali/English PDF with exact page fidelity', async () => {
    const pdfPath = path.resolve(process.cwd(), BUILTIN_TECHNICAL_PDF.assetRelativePath);
    const bytes = new Uint8Array(fs.readFileSync(pdfPath));
    const parsed = await extractPdfPages(bytes);
    assert.equal(parsed.validPdf, true);
    assert.equal(parsed.pageCount, 24);
    assert.equal(parsed.extractedPagesCount, 24);
    assert.equal(parsed.failedPagesCount, 0);

    const detail = await apiCall('GET', `/api/knowledge/documents/${builtinDocId}`, undefined, adminToken);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.document.title_bn, BUILTIN_TECHNICAL_PDF.titleBn);
    assert.equal(detail.data.document.title_en, BUILTIN_TECHNICAL_PDF.titleEn);
    assert.equal(detail.data.document.status, 'published');
    assert.equal(detail.data.document.page_count, 24);
    assert.equal(detail.data.document.extracted_pages_count, 24);
    assert.equal(detail.data.pages.length, 24);

    // Check sampled pages for Bengali/English preservation and exact page numbers
    const p1 = detail.data.pages.find((p: any) => p.page_number === 1);
    const p13 = detail.data.pages.find((p: any) => p.page_number === 13);
    const p18 = detail.data.pages.find((p: any) => p.page_number === 18);
    const p24 = detail.data.pages.find((p: any) => p.page_number === 24);
    assert.ok(p1 && p1.raw_text.includes('দেয়ালে'));
    assert.ok(p13 && p13.raw_text.length > 200);
    assert.ok(p18 && p18.raw_text.length > 200);
    assert.ok(p24 && /ASTM/i.test(p24.raw_text));
  });

  it('indexes Waterproofing Handbook v51 (314 pages) idempotently with chapter/appendix traceability and bilingual BN/EN search', async () => {
    const listRes = await apiCall('GET', '/api/knowledge/documents', undefined, viewerToken);
    assert.equal(listRes.status, 200);
    const handbook = listRes.data.documents.find(
      (d: any) => d.slug === BUILTIN_HANDBOOK_V51_PDF.slug,
    );
    assert.ok(handbook, 'Waterproofing Handbook v51 must be registered and published');
    assert.equal(handbook.title_bn, BUILTIN_HANDBOOK_V51_PDF.titleBn);
    assert.equal(handbook.title_en, BUILTIN_HANDBOOK_V51_PDF.titleEn);
    assert.equal(handbook.category, 'Waterproofing & Damp Repair');
    assert.equal(handbook.status, 'published');
    assert.equal(handbook.is_protected, 1);
    assert.equal(handbook.page_count, 314);
    assert.equal(handbook.extracted_pages_count, 313);
    assert.equal(handbook.failed_pages_count, 0);

    // Idempotent re-seed must not create duplicate records
    await ensureBuiltinKnowledgeDocuments(db, uploadsDir);
    const afterList = await apiCall('GET', '/api/knowledge/documents', undefined, viewerToken);
    const matches = afterList.data.documents.filter(
      (d: any) => d.slug === BUILTIN_HANDBOOK_V51_PDF.slug,
    );
    assert.equal(matches.length, 1);

    const detail = await apiCall('GET', `/api/knowledge/documents/${handbook.id}`, undefined, viewerToken);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.pages.length, 314);

    const p33 = detail.data.pages.find((p: any) => p.page_number === 33);
    const p155 = detail.data.pages.find((p: any) => p.page_number === 155);
    const p274 = detail.data.pages.find((p: any) => p.page_number === 274);
    const p311 = detail.data.pages.find((p: any) => p.page_number === 311);
    assert.ok(p33 && p33.section_heading.includes('অধ্যায় 01') && p33.raw_text.includes('আগে নির্ণয়, তারপর মেরামত'));
    assert.ok(p155 && p155.section_heading.includes('16.04 Tile Adhesive'));
    assert.ok(p274 && p274.section_heading.includes('পরিশিষ্ট A'));
    assert.ok(p311 && p311.raw_text.includes('World Health Organization'));

    const enSearch = await apiCall(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('efflorescence rising damp')}&doc_id=${encodeURIComponent(handbook.id)}`,
      undefined,
      viewerToken,
    );
    assert.equal(enSearch.status, 200);
    assert.ok(enSearch.data.hits.length >= 1);
    assert.equal(enSearch.data.hits[0].pageCount, 314);

    const bnSearch = await apiCall(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('বাথরুম লিকেজ গ্রাউট')}&doc_id=${encodeURIComponent(handbook.id)}`,
      undefined,
      viewerToken,
    );
    assert.equal(bnSearch.status, 200);
    assert.ok(bnSearch.data.hits.length >= 1);
    assert.ok(bnSearch.data.hits[0].pageNumber >= 1 && bnSearch.data.hits[0].pageNumber <= 314);
  });

  it('supports bilingual Bengali and English keyword search with page numbers and snippets', async () => {
    const enSearch = await apiCall(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('burnished surface')}`,
      undefined,
      viewerToken,
    );
    assert.equal(enSearch.status, 200);
    assert.ok(enSearch.data.hits.length >= 1);
    assert.ok(enSearch.data.hits[0].pageNumber >= 1 && enSearch.data.hits[0].pageNumber <= 24);
    assert.equal(enSearch.data.hits[0].pageCount, 24);

    const bnSearch = await apiCall(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('পাউডার প্রাইমার')}`,
      undefined,
      viewerToken,
    );
    assert.equal(bnSearch.status, 200);
    assert.ok(bnSearch.data.hits.length >= 1);
    assert.ok(bnSearch.data.hits[0].snippet.length > 10);
  });

  it('answers field diagnostics via AI Building Doctor with verified page citations and detects insufficient evidence', async () => {
    const bnAsk = await apiCall(
      'POST',
      '/api/ai-doctor/ask',
      {query: 'হাত লাগালে দেয়াল থেকে পাউডারের মতো গুঁড়ো পড়ছে কেন?'},
      viewerToken,
    );
    assert.equal(bnAsk.status, 200);
    assert.equal(bnAsk.data.evidenceSufficient, true);
    assert.equal(bnAsk.data.language, 'bn');
    assert.ok(bnAsk.data.citations.length >= 1);
    assert.ok(bnAsk.data.citations[0].pageNumber >= 1 && bnAsk.data.citations[0].pageNumber <= 24);
    assert.equal(bnAsk.data.citations[0].docTitleBn, BUILTIN_TECHNICAL_PDF.titleBn);

    const enAsk = await apiCall(
      'POST',
      '/api/ai-doctor/ask',
      {query: 'What happens when a wall is burnished with a steel trowel?'},
      staffToken,
    );
    assert.equal(enAsk.status, 200);
    assert.equal(enAsk.data.evidenceSufficient, true);
    assert.ok(enAsk.data.citations.length >= 1);

    // Off-topic question must explicitly report insufficient evidence with zero fabricated citations
    const offTopic = await apiCall(
      'POST',
      '/api/ai-doctor/ask',
      {query: 'Boeing 747 jet turbine fuel nozzle torque specification'},
      viewerToken,
    );
    assert.equal(offTopic.status, 200);
    assert.equal(offTopic.data.evidenceSufficient, false);
    assert.equal(offTopic.data.citations.length, 0);
    assert.match(offTopic.data.answer, /insufficient|verified evidence/i);

    // Citation guard drops any hallucinated page/docId
    const sanitizedCites = verifyAndMapDoctorCitations(
      [
        {knowledgeDocId: 'fake-doc', pageNumber: 99, quote: 'Made up'},
        {knowledgeDocId: enAsk.data.citations[0].knowledgeDocId, pageNumber: enAsk.data.citations[0].pageNumber, quote: 'Verified quote'},
      ],
      enAsk.data.citations.map((c: any) => ({
        chunkId: 'c1',
        knowledgeDocId: c.knowledgeDocId,
        documentId: c.documentId,
        slug: 's',
        titleBn: c.docTitleBn,
        titleEn: c.docTitleEn,
        category: 'c',
        documentType: 't',
        pageCount: c.pageCount,
        pageNumber: c.pageNumber,
        sectionHeading: c.sectionHeading,
        snippet: c.quote,
        score: c.score,
        matchedTerms: [],
      })),
    );
    assert.equal(sanitizedCites.length, 1);
    assert.equal(sanitizedCites[0].pageNumber, enAsk.data.citations[0].pageNumber);
  });

  it('rejects spoofed non-PDF files, logs corrupted stream errors gracefully, and enforces Draft -> Indexed -> Published workflow + idempotent re-index', async () => {
    // Disguised PNG renamed to .pdf rejected with 400
    const spoofed = await apiCall(
      'POST',
      '/api/knowledge/documents',
      {
        title_en: 'Spoofed PDF',
        file_name: 'fake.pdf',
        content_base64: Buffer.from('\x89PNG\r\n\x1a\nnot-a-pdf').toString('base64'),
      },
      staffToken,
    );
    assert.equal(spoofed.status, 400);

    // Corrupted FlateDecode stream logs failure without silent partial success
    const corruptPdf = buildMinimalTextPdf(['Broken stream'], true);
    const corruptUpload = await apiCall(
      'POST',
      '/api/knowledge/documents',
      {
        title_en: 'Corrupt Stream PDF',
        file_name: 'corrupt.pdf',
        content_base64: corruptPdf.toString('base64'),
        status: 'published',
      },
      staffToken,
    );
    assert.equal(corruptUpload.status, 200);
    assert.equal(corruptUpload.data.document.status, 'draft');
    assert.equal(corruptUpload.data.document.extracted_pages_count, 0);
    assert.equal(corruptUpload.data.document.failed_pages_count, 1);
    assert.ok(corruptUpload.data.document.extraction_log.some((l: any) => l.status === 'failed'));

    // Cleanup corrupt doc as admin
    const delCorrupt = await apiCall(
      'DELETE',
      `/api/knowledge/documents/${corruptUpload.data.document.id}`,
      undefined,
      adminToken,
    );
    assert.equal(delCorrupt.status, 200);

    // Multi-page Draft -> Indexed -> Published workflow + idempotent re-index
    const customPdf = buildMinimalTextPdf([
      'Page One Waterproofing Membrane Primer Check',
      'Page Two Crack Bridging Elastomeric Coat Guide <script>alert(1)</script>',
    ]);
    const draftRes = await apiCall(
      'POST',
      '/api/knowledge/documents',
      {
        title_bn: 'টেস্ট গাইড <img onerror=alert(1)>',
        title_en: 'Elastomeric Coating Guide',
        file_name: 'elastomeric.pdf',
        content_base64: customPdf.toString('base64'),
        skip_index: true,
      },
      staffToken,
    );
    assert.equal(draftRes.status, 200);
    assert.equal(draftRes.data.document.status, 'draft');
    const customId = draftRes.data.document.id;

    // Cannot publish Draft with 0 extracted pages
    const pubBeforeIdx = await apiCall(
      'PATCH',
      `/api/knowledge/documents/${customId}/status`,
      {status: 'published'},
      staffToken,
    );
    assert.equal(pubBeforeIdx.status, 400);

    // Viewer cannot see Draft document
    const viewerDraftGet = await apiCall(
      'GET',
      `/api/knowledge/documents/${customId}`,
      undefined,
      viewerToken,
    );
    assert.equal(viewerDraftGet.status, 403);

    // Reindex twice -> idempotent page & chunk counts
    const idx1 = await apiCall('POST', `/api/knowledge/documents/${customId}/reindex`, {}, staffToken);
    assert.equal(idx1.status, 200);
    assert.equal(idx1.data.document.status, 'indexed');
    assert.equal(idx1.data.document.page_count, 2);
    assert.equal(idx1.data.document.extracted_pages_count, 2);

    const chunksBefore = (
      db
        .prepare(`SELECT COUNT(*) as c FROM knowledge_chunks WHERE knowledge_doc_id = ?`)
        .get(customId) as {c: number}
    ).c;

    const idx2 = await apiCall('POST', `/api/knowledge/documents/${customId}/reindex`, {}, staffToken);
    assert.equal(idx2.status, 200);
    const pagesAfter = (
      db
        .prepare(`SELECT COUNT(*) as c FROM knowledge_pages WHERE knowledge_doc_id = ?`)
        .get(customId) as {c: number}
    ).c;
    const chunksAfter = (
      db
        .prepare(`SELECT COUNT(*) as c FROM knowledge_chunks WHERE knowledge_doc_id = ?`)
        .get(customId) as {c: number}
    ).c;
    assert.equal(pagesAfter, 2);
    assert.equal(chunksAfter, chunksBefore);

    // Publish -> succeeds and searchable
    const pubRes = await apiCall(
      'PATCH',
      `/api/knowledge/documents/${customId}/status`,
      {status: 'published'},
      staffToken,
    );
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.data.document.status, 'published');

    const hitElastomeric = await apiCall(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('Elastomeric')}`,
      undefined,
      viewerToken,
    );
    assert.equal(hitElastomeric.status, 200);
    assert.ok(hitElastomeric.data.hits.some((h: any) => h.knowledgeDocId === customId && h.pageNumber === 2));

    // Duplicate identical PDF upload is blocked with 409 Conflict
    const dupUpload = await apiCall(
      'POST',
      '/api/knowledge/documents',
      {
        title_en: 'Duplicate Elastomeric Guide',
        file_name: 'elastomeric-dup.pdf',
        content_base64: customPdf.toString('base64'),
      },
      staffToken,
    );
    assert.equal(dupUpload.status, 409);

    // Staff cannot delete; Admin can delete non-protected doc
    const staffDel = await apiCall('DELETE', `/api/knowledge/documents/${customId}`, undefined, staffToken);
    assert.equal(staffDel.status, 403);
    const adminDel = await apiCall('DELETE', `/api/knowledge/documents/${customId}`, undefined, adminToken);
    assert.equal(adminDel.status, 200);
  });

  it('enforces authentication on PDF preview/download and protects the built-in reference guide from deletion', async () => {
    assert.equal((await apiCall('GET', '/api/knowledge/documents')).status, 401);
    assert.equal((await apiCall('POST', '/api/ai-doctor/ask', {query: 'powdering'})).status, 401);
    assert.equal((await apiCall('GET', `/api/documents/${builtinCentralDocId}/file`)).status, 401);

    const authFile = await fetch(`${baseUrl}/api/documents/${builtinCentralDocId}/file`, {
      headers: {Authorization: `Bearer ${viewerToken}`},
    });
    assert.equal(authFile.status, 200);
    assert.match(authFile.headers.get('content-security-policy') || '', /sandbox/i);
    assert.equal(authFile.headers.get('x-content-type-options'), 'nosniff');

    // Viewer cannot upload or reindex
    assert.equal(
      (await apiCall('POST', `/api/knowledge/documents/${builtinDocId}/reindex`, {}, viewerToken)).status,
      403,
    );

    // Admin cannot permanently delete is_protected=1 reference PDF
    const delProtected = await apiCall(
      'DELETE',
      `/api/knowledge/documents/${builtinDocId}`,
      undefined,
      adminToken,
    );
    assert.equal(delProtected.status, 403);
  });

  it('preserves knowledge tables across Backup/Restore and cleanly upgrades 0001..0004 DBs to 0005', async () => {
    const bak = await apiCall('GET', '/api/backup', undefined, adminToken);
    assert.equal(bak.status, 200);
    assert.equal(bak.data.knowledge_documents.length, 2);
    assert.equal(bak.data.knowledge_pages.length, 338);
    assert.ok(bak.data.knowledge_chunks.length >= 338);

    // Restore overwrite preserves all 338 pages (24 + 314) + uploaded PDF
    const restore = await apiCall(
      'POST',
      '/api/restore',
      {mode: 'overwrite', backup: bak.data},
      adminToken,
    );
    assert.equal(restore.status, 200);
    assert.equal(restore.data.counts.knowledge_documents, 2);

    const postRestoreDetail = await apiCall(
      'GET',
      `/api/knowledge/documents/${builtinDocId}`,
      undefined,
      adminToken,
    );
    assert.equal(postRestoreDetail.status, 200);
    assert.equal(postRestoreDetail.data.pages.length, 24);

    const postRestoreHandbook = await apiCall(
      'GET',
      `/api/knowledge/documents/${BUILTIN_HANDBOOK_V51_PDF.slug}`,
      undefined,
      adminToken,
    );
    assert.equal(postRestoreHandbook.status, 200);
    assert.equal(postRestoreHandbook.data.pages.length, 314);

    // Migration 0001..0004 -> 0005 upgrade integrity check
    const migDb = new DatabaseSync(':memory:');
    migDb.exec('PRAGMA foreign_keys = ON;');
    for (const file of [
      '0001_initial.sql',
      '0002_business_management.sql',
      '0003_worker_contact_book.sql',
      '0004_v32_schema_auth_r2_parity.sql',
      '0005_knowledge_library.sql',
    ]) {
      migDb.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', file), 'utf8'));
    }
    const integrity = migDb.prepare('PRAGMA integrity_check').all() as Array<{integrity_check: string}>;
    assert.equal(integrity[0]?.integrity_check, 'ok');
    migDb.close();
  });

  it('verifies full Cloudflare Worker D1 + R2 parity for Knowledge Library & AI Building Doctor', async () => {
    const d1Sqlite = new DatabaseSync(':memory:');
    d1Sqlite.exec('PRAGMA foreign_keys = ON;');
    for (const file of [
      '0001_initial.sql',
      '0002_business_management.sql',
      '0003_worker_contact_book.sql',
      '0004_v32_schema_auth_r2_parity.sql',
      '0005_knowledge_library.sql',
    ]) {
      d1Sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', file), 'utf8'));
    }
    const r2 = createMemoryR2Bucket();
    const env: Env = {
      DB: createSqliteBackedD1(d1Sqlite),
      DOCS_BUCKET: r2,
      ASSETS: {fetch: async () => new Response('ok', {status: 200})},
      AUTH_SESSION_SECRET: TEST_SECRET,
      rateLimitOverride: {
        auth_login: {max: 100, windowMs: 60_000},
        upload: {max: 500, windowMs: 60_000},
        write: {max: 1000, windowMs: 60_000},
        read: {max: 2000, windowMs: 60_000},
      },
    };

    const callWorker = async (method: string, pathname: string, body?: unknown, token?: string) => {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await worker.fetch(
        new Request(`https://worker.colourcat.example${pathname}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        }),
        env,
      );
      const data = await res.json();
      return {status: res.status, data};
    };

    const boot = await callWorker('POST', '/api/auth/bootstrap-admin', {
      email: 'cf-kb@colourcat.local',
      password: 'CloudflareKbAdminPassword123!',
    });
    assert.equal(boot.status, 200);
    const wToken = boot.data.token as string;

    const samplePdf = buildMinimalTextPdf([
      'Wall Surface Powdering Diagnostics and Stabilizing Primer',
      'Steel Trowel Burnished Plaster Remedies',
    ]);
    const up = await callWorker(
      'POST',
      '/api/knowledge/documents',
      {
        title_bn: 'দেয়ালে অতিরিক্ত ঘষামাজা টেস্ট',
        title_en: 'Worker Knowledge Parity Guide',
        file_name: 'worker-kb.pdf',
        content_base64: samplePdf.toString('base64'),
        status: 'published',
      },
      wToken,
    );
    assert.equal(up.status, 200);
    assert.equal(up.data.document.page_count, 2);
    assert.equal(up.data.document.status, 'published');
    assert.equal(r2.store.size, 1);

    const search = await callWorker(
      'GET',
      `/api/knowledge/search?q=${encodeURIComponent('Burnished')}`,
      undefined,
      wToken,
    );
    assert.equal(search.status, 200);
    assert.equal(search.data.hits[0].pageNumber, 2);

    const ask = await callWorker(
      'POST',
      '/api/ai-doctor/ask',
      {query: 'What causes wall surface powdering?'},
      wToken,
    );
    assert.equal(ask.status, 200);
    assert.equal(ask.data.evidenceSufficient, true);
    assert.equal(ask.data.citations[0].pageNumber, 1);

    const bak = await callWorker('GET', '/api/backup', undefined, wToken);
    assert.equal(bak.status, 200);
    assert.equal(bak.data.knowledge_documents.length, 1);
    assert.equal(bak.data.knowledge_pages.length, 2);

    d1Sqlite.close();
  });
});

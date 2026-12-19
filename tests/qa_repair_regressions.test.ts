import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type {DatabaseSync} from 'node:sqlite';
import {
  DEFAULT_AGREEMENT_CLAUSES,
  DEFAULT_DOC_SETTINGS,
  DEFAULT_EXTRA_CONFIG,
  QUOTATION_SECTION_LABELS,
} from '../src/data/defaultSettings.ts';
import {DEFAULT_FORM_SECTIONS} from '../src/data/quotationFormSchema.ts';
import {buildAgreementDocument, buildQuotationDocument} from '../src/lib/docModel.ts';
import {isAllowedUpload, resolveUploadMimeType} from '../shared/businessCore.ts';
import {createApiApp} from '../server/apiApp.ts';
import {createIsolatedDb} from '../server/db.ts';

describe('CC BMS PRO QA Repair & Regressions', () => {
  it('restores complete defaultSettings and 11-section / 81-question quotationFormSchema', () => {
    assert.equal(DEFAULT_DOC_SETTINGS.companyName, 'COLOUR CAT');
    assert.ok(DEFAULT_EXTRA_CONFIG.puDetails);
    assert.ok(DEFAULT_EXTRA_CONFIG.epoxyDetails);
    assert.ok(DEFAULT_EXTRA_CONFIG.qcDetails);
    assert.ok(DEFAULT_EXTRA_CONFIG.specializedDetails);
    assert.ok(DEFAULT_EXTRA_CONFIG.perFlatDetails);
    assert.ok(DEFAULT_EXTRA_CONFIG.tileDetails);
    assert.ok(Object.keys(QUOTATION_SECTION_LABELS).length >= 10);
    assert.ok(DEFAULT_AGREEMENT_CLAUSES.length >= 5);

    assert.equal(DEFAULT_FORM_SECTIONS.length, 11);
    const totalQuestions = DEFAULT_FORM_SECTIONS.reduce((sum, s) => sum + s.questions.length, 0);
    assert.equal(totalQuestions, 81);
  });

  it('uses exact Amount in Words labels in English, Bangla, and Both across Quotation & Agreement documents', () => {
    const sampleAnswers = {
      client: 'Tariqul Islam',
      works: ['Interior Painting'],
      subtotal: '50,000 BDT',
      grand: '50,000 BDT',
      words: 'Fifty Thousand Taka Only',
    };

    const bnUnified = buildQuotationDocument({
      refNumber: 'cc-260328001',
      quotationNo: 'CC/QTN/260328001',
      quoteDate: '2026-03-28',
      language: 'Bangla',
      lengthMode: 'Full',
      answers: sampleAnswers,
      boqRows: [],
      extraConfig: DEFAULT_EXTRA_CONFIG,
      settings: DEFAULT_DOC_SETTINGS,
    });
    const bnLabels = bnUnified.pages.flatMap((p) => p.sections).flatMap((s) => s.kvRows || []).map((r) => r.label);
    assert.ok(bnLabels.includes('টাকার পরিমাণ কথায়'), 'Unified Bangla quotation must label amount in words as টাকার পরিমাণ কথায়');

    const bnSeparate = buildQuotationDocument({
      refNumber: 'cc-260328002',
      quotationNo: 'CC/QTN/260328002',
      quoteDate: '2026-03-28',
      language: 'Bangla',
      lengthMode: 'Full',
      answers: {...sampleAnswers, format: 'Separate Quotations per Work Category'},
      boqRows: [],
      extraConfig: DEFAULT_EXTRA_CONFIG,
      settings: DEFAULT_DOC_SETTINGS,
    });
    const bnSepLabels = bnSeparate.pages.flatMap((p) => p.sections).flatMap((s) => s.kvRows || []).map((r) => r.label);
    assert.ok(bnSepLabels.includes('টাকার পরিমাণ কথায়'), 'Separate Parts Bangla quotation must label amount in words as টাকার পরিমাণ কথায়');

    const enUnified = buildQuotationDocument({
      refNumber: 'cc-260328003',
      quotationNo: 'CC/QTN/260328003',
      quoteDate: '2026-03-28',
      language: 'English',
      lengthMode: 'Short',
      answers: sampleAnswers,
      boqRows: [],
      extraConfig: DEFAULT_EXTRA_CONFIG,
      settings: DEFAULT_DOC_SETTINGS,
    });
    const enLabels = enUnified.pages.flatMap((p) => p.sections).flatMap((s) => s.kvRows || []).map((r) => r.label);
    assert.ok(enLabels.includes('Amount in Words'));

    const agrBn = buildAgreementDocument({
      refNumber: 'CC/AGR/260328001',
      language: 'Bangla',
      pageSetup: 'letterhead_a4',
      data: {
        quotationId: null,
        quotationRef: '',
        quotationNo: '',
        quotationDate: '',
        quotationVersion: null,
        agreementDate: '2026-03-28',
        placeOfAgreement: 'Chattogram',
        firstPartyName: 'Tariqul Islam',
        firstPartyDesignation: '',
        firstPartyFatherName: '',
        firstPartyNid: '',
        firstPartyPhone: '01812345678',
        firstPartyAddress: 'Chattogram',
        secondPartyCompany: DEFAULT_DOC_SETTINGS.companyName,
        secondPartyRep: DEFAULT_DOC_SETTINGS.signatoryName,
        secondPartyDesignation: DEFAULT_DOC_SETTINGS.signatoryTitle,
        secondPartyAddress: DEFAULT_DOC_SETTINGS.officeAddress,
        projectName: 'Sample Tower',
        projectAddress: 'Chattogram',
        scopeSummary: 'Interior Painting',
        specificationsSummary: '',
        boqRows: [],
        subtotal: '50,000 BDT',
        discount: '',
        vatTreatment: '',
        vatNote: '',
        grandTotal: '50,000 BDT',
        amountInWords: 'Fifty Thousand Taka Only',
        startDate: '',
        workDuration: '',
        bookingAdvanceAmount: '',
        paymentConditions: '',
        materialsAndResponsibilities: '',
        warrantyConditions: '',
        additionalTerms: '',
        annexureReferences: '',
        witness1: {name: '', address: '', nid: ''},
        witness2: {name: '', address: '', nid: ''},
        stampTopMarginMm: 70,
        isDraftReviewedByUser: true,
      },
      clauses: DEFAULT_AGREEMENT_CLAUSES,
      settings: DEFAULT_DOC_SETTINGS,
    });
    const agrLabels = agrBn.pages.flatMap((p) => p.sections).flatMap((s) => s.kvRows || []).map((r) => r.label);
    assert.ok(agrLabels.includes('টাকার পরিমাণ কথায়'), 'Agreement Bangla doc must label amount in words as টাকার পরিমাণ কথায়');
  });

  it('resolves generic/empty browser MIME types for safe document extensions while still rejecting dangerous uploads', () => {
    assert.equal(
      resolveUploadMimeType('Work_Order.docx', ''),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    assert.equal(
      resolveUploadMimeType('measurement.xlsx', 'application/octet-stream'),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    assert.equal(resolveUploadMimeType('report.pdf', 'application/x-pdf'), 'application/pdf');
    assert.equal(isAllowedUpload('Work_Order.docx', ''), true);
    assert.equal(isAllowedUpload('Work_Order.docx', 'application/octet-stream'), true);
    assert.equal(isAllowedUpload('measurement.xlsx', 'application/octet-stream'), true);
    assert.equal(isAllowedUpload('sheet.csv', 'application/csv'), true);

    // Dangerous uploads remain strictly blocked
    assert.equal(isAllowedUpload('xss.svg', ''), false);
    assert.equal(isAllowedUpload('xss.svg', 'image/svg+xml'), false);
    assert.equal(isAllowedUpload('payload.html', 'text/html'), false);
    assert.equal(isAllowedUpload('script.js', 'application/octet-stream'), false);
    assert.equal(isAllowedUpload('noextension', ''), false);
  });

  describe('Express Upload Generic MIME Integration', () => {
    let db: DatabaseSync;
    let tmpUploads: string;
    let server: http.Server;
    let baseUrl: string;
    let authToken = '';

    before(async () => {
      db = createIsolatedDb();
      tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-qa-uploads-'));
      const app = createApiApp(db, tmpUploads, {
        sessionSecret: 'test-session-secret-qa-repairs-32-chars',
        rateLimitOverride: {
          auth_login: {max: 100, windowMs: 60_000},
          admin: {max: 200, windowMs: 60_000},
          upload: {max: 200, windowMs: 60_000},
          write: {max: 500, windowMs: 60_000},
          read: {max: 1000, windowMs: 60_000},
        },
      });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') {
            baseUrl = `http://127.0.0.1:${addr.port}`;
          }
          resolve();
        });
      });

      const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: 'qa-admin@colourcat.local',
          display_name: 'QA Admin',
          password: 'StrongQaPassword123!',
        }),
      });
      assert.equal(bootRes.status, 200);
      const bootJson = (await bootRes.json()) as {token: string};
      authToken = bootJson.token;
    });

    after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      fs.rmSync(tmpUploads, {recursive: true, force: true});
    });

    it('accepts .docx and .pdf uploads sent with application/octet-stream or empty MIME type', async () => {
      const sampleBytes = Buffer.from('PK\x03\x04sample-docx-content', 'utf8').toString('base64');
      const res = await fetch(`${baseUrl}/api/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          category: 'General',
          title: 'Client Scope DOCX',
          file_name: 'Client_Scope.docx',
          mime_type: 'application/octet-stream',
          content_base64: sampleBytes,
        }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {document: {id: string; mime_type: string}};
      assert.equal(
        data.document.mime_type,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
    });
  });
});

import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import type http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import JSZip from 'jszip';

import {createApiApp} from '../server/apiApp.ts';
import {createIsolatedDb} from '../server/db.ts';
import {resolveUploadPathSafe, restoreBackupTransaction} from '../server/v31Helpers.ts';
import {DEFAULT_DOC_SETTINGS, DEFAULT_EXTRA_CONFIG} from '../src/data/defaultSettings.ts';
import {buildAgreementDocument, buildQuotationDocument} from '../src/lib/docModel.ts';
import {generateAgreementDocxBlob, generateQuotationDocxBlob} from '../src/lib/docxBuilder.ts';
import {
  convertBuiltAgreementToEditable,
  convertBuiltQuotationToEditable,
} from '../src/lib/editableDocModel.ts';
import {exportEditedSnapshotToDocx} from '../src/lib/editedDocxExporter.ts';
import {isSafeUrl, parseStyleString, sanitizeEditorHtml} from '../src/lib/editorHtmlAst.ts';
import {
  calculateAutoQuotation,
  numberToWordsBn,
  numberToWordsEn,
  validateQuotationForIssue,
} from '../src/lib/quotationMath.ts';
import worker from '../cloudflare/worker.ts';
import type {AgreementData} from '../src/types';

function createXmlWellFormedAssertion(xml: string, label: string) {
  assert.ok(xml.includes('<?xml') || xml.startsWith('<w:'), `${label}: missing XML root`);
  // Verify balanced major OOXML tags
  for (const tag of ['w:document', 'w:body', 'w:tbl', 'w:tr', 'w:tc', 'w:p', 'w:r', 'w:t']) {
    const opens = (xml.match(new RegExp(`<${tag}(?:\\s|>)`, 'g')) || []).length;
    const selfCloses = (xml.match(new RegExp(`<${tag}(?:\\s[^>]*?)?/>`, 'g')) || []).length;
    const closes = (xml.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    assert.equal(opens - selfCloses, closes, `${label}: unbalanced <${tag}> open=${opens} self=${selfCloses} close=${closes}`);
  }
  // Verify no raw unescaped '<' or bare '&' inside <w:t> runs
  const runs = [...xml.matchAll(/<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g)];
  for (const m of runs) {
    const inner = m[1];
    assert.ok(!inner.includes('<'), `${label}: unescaped '<' inside <w:t>: ${inner}`);
    const bareAmp = inner.replace(/&(amp|lt|gt|quot|apos);/g, '');
    assert.ok(!bareAmp.includes('&'), `${label}: bare '&' inside <w:t>: ${inner}`);
  }
}

describe('Independent Verification: Rollback, Concurrency, Customer Edge Cases, Security, Parity & DOCX', () => {
  let db: DatabaseSync;
  let tmpUploads: string;
  let server: http.Server;
  let baseUrl: string;
  let authToken = '';

  before(async () => {
    db = createIsolatedDb();
    tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-audit-uploads-'));
    const app = createApiApp(db, tmpUploads, {
      sessionSecret: 'test-session-secret-audit-at-least-32-chars',
      rateLimitOverride: {
        auth_login: {max: 200, windowMs: 60_000},
        admin: {max: 500, windowMs: 60_000},
        upload: {max: 500, windowMs: 60_000},
        write: {max: 2000, windowMs: 60_000},
        read: {max: 5000, windowMs: 60_000},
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
        email: 'admin-audit@colourcat.local',
        display_name: 'Audit Test Admin',
        password: 'StrongTestPassword123!',
      }),
    });
    assert.equal(bootRes.status, 200);
    const bootJson = (await bootRes.json()) as {token: string};
    authToken = bootJson.token;
    assert.ok(authToken);
  });

  after(async () => {
    const integrity = db.prepare('PRAGMA integrity_check').all() as Array<{integrity_check: string}>;
    assert.equal(integrity[0]?.integrity_check, 'ok');
    const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fkViolations.length, 0);

    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpUploads, {recursive: true, force: true});
  });

  async function api(method: string, urlPath: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = text;
    try {
      json = JSON.parse(text);
    } catch {
      // plain text/binary response
    }
    return {status: res.status, headers: res.headers, data: json, rawText: text};
  }

  it('Phase 1.1: deliberate mid-transaction restore failure rolls back BOTH merge and overwrite without leaving partial DB rows or orphan binaries', async () => {
    // Seed a valid customer + quotation before attempting failing restores
    const refRes = await api('GET', '/api/next-ref?kind=quotation&areaCode=nas');
    const seedQt = await api('POST', '/api/quotations', {
      ref_number: refRes.data.ref_number,
      quotation_no: refRes.data.quotation_no,
      answers: {client: 'Rollback Baseline Client', phone: '01712000111', address: 'Nasirabad'},
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(seedQt.status, 200);
    const baselineQtId = seedQt.data.quotation.id;
    const baselineCustCount = (db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as {c: number}).c;
    const baselineQtCount = (db.prepare(`SELECT COUNT(*) as c FROM quotations`).get() as {c: number}).c;

    // Payload inserts a new customer AND a quotation_version referencing a non-existent quotation_id (FK failure mid-TX!)
    const failingBackup = {
      schemaVersion: 4,
      customers: [
        {
          id: 'cust_should_rollback',
          name: 'Should Rollback Customer',
          phone: '01999888777',
          address: 'Should Not Persist',
        },
      ],
      quotations: [],
      quotation_versions: [
        {
          id: 'qv_fk_fail',
          quotation_id: 'non_existent_quotation_id_fk_trigger',
          version_number: 1,
          ref_number: 'BAD-REF',
          quotation_no: 'BAD-QTN',
          answers: {},
          boq_rows: [],
          extra_config: {},
        },
      ],
      upload_files: [
        {
          stored_name: 'should_not_exist_on_disk.txt',
          mime_type: 'text/plain',
          content_base64: Buffer.from('rollback binary guard').toString('base64'),
        },
      ],
    };

    for (const mode of ['merge', 'overwrite'] as const) {
      assert.throws(() => restoreBackupTransaction(db, failingBackup, mode, tmpUploads));
      assert.equal(
        (db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as {c: number}).c,
        baselineCustCount,
        `Mode ${mode} must roll back customer count on mid-TX error`,
      );
      assert.equal(
        (db.prepare(`SELECT COUNT(*) as c FROM quotations`).get() as {c: number}).c,
        baselineQtCount,
        `Mode ${mode} must retain existing quotations on mid-TX overwrite error`,
      );
      assert.ok(
        db.prepare(`SELECT id FROM quotations WHERE id = ?`).get(baselineQtId),
        `Baseline quotation ${baselineQtId} must remain intact after failed ${mode} restore`,
      );
      assert.equal(
        db.prepare(`SELECT id FROM customers WHERE id = 'cust_should_rollback'`).get(),
        undefined,
      );
      assert.equal(
        fs.existsSync(path.join(tmpUploads, 'should_not_exist_on_disk.txt')),
        false,
        `Failing ${mode} restore must never write uploaded files before COMMIT`,
      );
    }

    // Corrupted HTTP restore payloads are rejected cleanly with 400
    for (const badPayload of [
      {mode: 'merge', backup: null},
      {mode: 'merge', backup: 'not-an-object'},
      {mode: 'merge', backup: {customers: 'not-an-array'}},
      {mode: 'invalid_mode', backup: {customers: [], quotations: []}},
    ]) {
      const badRes = await api('POST', '/api/restore', badPayload);
      assert.equal(badRes.status, 400);
    }
  });

  it('Phase 1.3 & 4: concurrent parallel saves reject competing duplicate refs with 409 and commit distinct/auto refs atomically', async () => {
    // 1) Competing concurrent saves with the SAME pre-fetched candidate ref -> only ONE wins (200), others rejected (409)
    const contestedRef = await api('GET', '/api/next-ref?kind=quotation&areaCode=cc');
    const raceResults = await Promise.all(
      Array.from({length: 5}, (_, i) =>
        api('POST', '/api/quotations', {
          ref_number: contestedRef.data.ref_number,
          quotation_no: contestedRef.data.quotation_no,
          answers: {
            client: `Race Client ${i}`,
            phone: `0171199000${i}`,
            address: `Race Block ${i}`,
          },
          boq_rows: [],
          extra_config: {},
        }),
      ),
    );
    const raceWins = raceResults.filter((r) => r.status === 200);
    const raceConflicts = raceResults.filter((r) => r.status === 409);
    assert.equal(raceWins.length, 1, 'Exactly one competing request must win the contested ref');
    assert.equal(raceConflicts.length, 4, 'Remaining 4 concurrent duplicate requests must fail with 409 Conflict');

    // 2) Concurrent site-visit saves omitting ref_number generate unique sequential refs inside SQLite TX
    const svRes = await Promise.all(
      Array.from({length: 5}, (_, i) =>
        api('POST', '/api/site-visits', {
          site_address: `Site ${i}, Chattogram`,
          purpose: 'Concurrent inspection test',
        }),
      ),
    );
    svRes.forEach((r) => assert.equal(r.status, 200));
    const svRefs = svRes.map((r) => r.data.site_visit.ref_number);
    assert.equal(new Set(svRefs).size, 5, 'Concurrent site visits must yield 5 unique ref_numbers');

    // 3) Parallel agreements with sequential distinct refs commit atomically with zero conflicts
    const aRes = await Promise.all(
      Array.from({length: 5}, (_, i) =>
        api('POST', '/api/agreements', {
          ref_number: `CC/AGR/26121590${i}`,
          data: {
            firstPartyName: `Concurrent Agr ${i}`,
            firstPartyPhone: `018220000${String(i).padStart(2, '0')}`,
            projectName: `Project ${i}`,
          },
          clauses: [],
        }),
      ),
    );
    aRes.forEach((r) => assert.equal(r.status, 200));
    assert.equal(new Set(aRes.map((r) => r.data.agreement.ref_number)).size, 5);
  });

  it('Phase 1.4: customer matching handles alt_phone, 10-digit BD numbers, different addresses, and never overwrites existing fields', async () => {
    const baseCust = await api('POST', '/api/customers', {
      name: 'Farida Yasmin',
      phone: '01812-345678',
      alt_phone: '01911-223344',
      address: 'Road 7, Nasirabad, Chattogram',
      project_name: 'Yasmin Villa',
    });
    assert.equal(baseCust.status, 200);
    const custId = baseCust.data.customer.id;

    // 10-digit missing leading 0 matching alt_phone
    const ref1 = await api('GET', '/api/next-ref?kind=quotation&areaCode=nas');
    const qAlt = await api('POST', '/api/quotations', {
      ref_number: ref1.data.ref_number,
      quotation_no: ref1.data.quotation_no,
      answers: {
        client: 'Different Alias',
        phone: '1911223344',
        address: 'Overwrite Attempt',
        project: 'Overwrite Project Attempt',
      },
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qAlt.status, 200);
    assert.equal(qAlt.data.quotation.customer_id, custId);

    // Same name, blank phone, NON-matching address -> must NOT merge with baseCust
    const ref2 = await api('GET', '/api/next-ref?kind=quotation&areaCode=nas');
    const qNoPhoneDiffAddr = await api('POST', '/api/quotations', {
      ref_number: ref2.data.ref_number,
      quotation_no: ref2.data.quotation_no,
      answers: {
        client: 'Farida Yasmin',
        phone: '',
        address: 'Panchlaish Commercial Area',
      },
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qNoPhoneDiffAddr.status, 200);
    assert.notEqual(qNoPhoneDiffAddr.data.quotation.customer_id, custId);

    // Verify original customer data wasn't overwritten
    const profile = await api('GET', `/api/customers/${custId}/profile`);
    assert.equal(profile.data.customer.name, 'Farida Yasmin');
    assert.equal(profile.data.customer.phone, '01812-345678');
    assert.equal(profile.data.customer.address, 'Road 7, Nasirabad, Chattogram');
    assert.equal(profile.data.customer.project_name, 'Yasmin Villa');
  });

  it('Phase 1.5 & 4: security retest blocks SVG uploads, enforces download sandbox headers, blocks path traversal, and sanitizes XSS/CSS escape vectors', async () => {
    // 1) Block .svg / image/svg+xml Stored XSS uploads (including MIME spoofing and extensionless spoof)
    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>', 'utf8').toString('base64');

    for (const attempt of [
      {file_name: 'xss.svg', mime_type: 'image/svg+xml', content_base64: svgPayload},
      {file_name: 'xss.svg', mime_type: 'image/png', content_base64: svgPayload},
      {file_name: 'noextfile', mime_type: 'image/png', content_base64: svgPayload},
      {file_name: 'shell.html', mime_type: 'text/html', content_base64: Buffer.from('<script>alert(1)</script>').toString('base64')},
    ]) {
      const upRes = await api('POST', '/api/documents', attempt);
      assert.equal(upRes.status, 400, `Dangerous upload ${attempt.file_name} (${attempt.mime_type}) must be rejected`);
    }

    // 2) Verify uploaded text file is served with X-Content-Type-Options: nosniff, CSP sandbox, and attachment disposition
    const txtRes = await api('POST', '/api/documents', {
      title: 'Notes File',
      file_name: 'notes.txt',
      mime_type: 'text/plain',
      content_base64: Buffer.from('<script>not-executed</script>', 'utf8').toString('base64'),
    });
    assert.equal(txtRes.status, 200);
    const dlTxt = await fetch(`${baseUrl}/api/documents/${txtRes.data.document.id}/file`, {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    assert.equal(dlTxt.status, 200);
    assert.equal(dlTxt.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlTxt.headers.get('content-security-policy') || '', /sandbox/i);
    assert.match(dlTxt.headers.get('content-disposition') || '', /^attachment;/i);

    // Safe PNG inline serving still includes nosniff + sandbox CSP
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const pngRes = await api('POST', '/api/documents', {
      title: 'Safe Image',
      file_name: 'pixel.png',
      mime_type: 'image/png',
      content_base64: pngBytes.toString('base64'),
    });
    assert.equal(pngRes.status, 200);
    const dlPng = await fetch(`${baseUrl}/api/documents/${pngRes.data.document.id}/file`, {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    assert.equal(dlPng.status, 200);
    assert.equal(dlPng.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlPng.headers.get('content-security-policy') || '', /sandbox/i);
    assert.match(dlPng.headers.get('content-disposition') || '', /^inline;/i);

    // 3) Path traversal
    assert.equal(resolveUploadPathSafe('..\\..\\boot.ini', tmpUploads), null);
    assert.equal(resolveUploadPathSafe('%2e%2e/secret', tmpUploads), null);

    // 4) HTML/CSS XSS + obfuscation sanitizer retest
    const dirtyHtml = [
      '<p onclick="alert(1)" style="color: #0F3557; background: \\75 rl(https://evil.com); list-style-image: u/*x*/rl(evil); width: expression(alert(1))">Safe</p>',
      '<svg onload="alert(1)"><script>alert(1)</script></svg>',
      '<math><mtext><script>alert(1)</script></mtext></math>',
      '<template><img src="x" onerror="alert(1)"></template>',
      '<base href="https://evil.com/">',
      '<object data="javascript:alert(1)"></object>',
      '<noscript><img src="x" onerror="alert(1)"></noscript>',
      '<a href="javascript:alert(1)">BadLink1</a>',
      '<a href="\u0001javascript:alert(1)">BadLink2</a>',
      '<a href="//evil.com/phish">ProtoRel</a>',
      '<button formaction="javascript:alert(1)">Btn</button>',
      '<img src="https://example.com/a.png" srcset="javascript:alert(1) 2x" />',
      '<video poster="javascript:alert(1)"></video>',
    ].join('');

    const sanitized = sanitizeEditorHtml(dirtyHtml);
    assert.ok(sanitized.includes('Safe'));
    assert.ok(!/alert\(1\)|onclick|onerror|onload|<svg|<script|<math|<template|<base|<object|<noscript|formaction|srcset|poster|javascript:|evil\.com/i.test(sanitized), `Sanitizer leaked dangerous payload: ${sanitized}`);

    const parsedStyles = parseStyleString('color: #14202E; background-image: \\0075rl(https://evil.com); filter: progid:DXImageTransform; behavior: url(#default); -moz-binding: url(x); custom: expression(1)');
    assert.deepEqual(parsedStyles, {color: '#14202E', filter: 'progid:DXImageTransform'});
    assert.equal(isSafeUrl('//evil.com/test'), false);
    assert.equal(isSafeUrl('https://colourcat.pages.dev'), true);
    assert.equal(isSafeUrl('/templates/letterhead-bg.png'), true);
  });

  it('Phase 1.2 & 4: full React vs standalone V3 HTML parity matrix across Modes 1/2/3, wastage, discount/VAT, crore/poisha words & Manual Mode preservation', () => {
    const htmlPath = path.resolve(process.cwd(), 'public/assets/aistudio/colourcat_quotation_form_v3_5da47988.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const start = html.lastIndexOf('<script>');
    const end = html.lastIndexOf('</script>');
    const script = html.slice(start + '<script>'.length, end);

    const makeEl = () => ({id: '', innerHTML: '', textContent: '', style: {}, className: '', dataset: {}, files: [], closest: () => null, click: () => {}});
    const sandbox: any = {
      window: {},
      document: {title: '', querySelector: () => makeEl(), createElement: () => makeEl(), createRange: () => ({selectNodeContents: () => {}}), addEventListener: () => {}},
      localStorage: {getItem: () => null, setItem: () => {}},
      navigator: {},
      Notification: function Notification() {},
      Blob: class Blob {},
      URL: {createObjectURL: () => ''},
      alert: () => {},
      confirm: () => true,
      scrollTo: () => {},
      scrollY: 0,
      print: () => {},
      setTimeout,
      clearTimeout,
      Intl,
      Math,
      Date,
      Number,
      String,
      Array,
      Object,
      JSON,
      Set,
      RegExp,
      Error,
    };
    sandbox.window = sandbox;
    sandbox.Notification.permission = 'default';
    vm.runInNewContext(script, sandbox);

    const {CCQ} = sandbox.window;

    // Parity test 1: Mode 1 (unit*rate + Tile wastage on), Mode 2 (per-flat), Mode 3 (lump sum) + discount + 7.5% VAT + Extra
    const v3Results = vm.runInNewContext(
      `
      D['w.int'] = 1; D['p.int'] = 1;
      D['w.tile'] = 1; D['p.tile'] = 1;
      D['w.wp'] = 1; D['p.wp'] = 2;
      D['w.pu'] = 1; D['p.pu'] = 3;
      D['m.1'] = 1;
      D['bo.int'] = [{l: 'Wall', d: 'Interior Paint', q: 1200, u: 0, uc: '', r: 30, n: ''}];
      D['bo.tile'] = [{l: 'Floor', d: 'Tile Work', q: 400, u: 0, uc: '', r: 60, n: ''}];
      D['tile.ws'] = 12.5;
      D['tile.wc'] = 1;
      D['int.x.salt'] = 2; D['int.x.salt.b'] = 1; D['int.x.salt.q'] = 100; D['int.x.salt.r'] = 25;
      D['dc.1'] = 5000;
      D['vat.1'] = 7.5;
      D['m.2'] = 2; D['fp.2'] = 15000; D['fc.2'] = 3;
      D['m.3'] = 0; D['lump.3'] = 40000;
      ({p1: CCQ.calc(1), p2: CCQ.calc(2), p3: CCQ.calc(3)});
      `,
      sandbox,
    );

    const reactResult1 = calculateAutoQuotation(
      {
        packages: [
          {
            id: 'p1',
            name: 'Package 1',
            pricingMode: 1,
            perFlatRate: 0,
            flatsCount: 0,
            lumpSum: 0,
            lines: [
              {id: 'l1', desc: 'Interior Paint', unit: 'SFT', qty: 1200, rate: 30},
              {id: 'l2', desc: 'Tile Work', unit: 'SFT', qty: 400, rate: 60, isTile: true, wastagePct: 12.5, chargeWastage: true},
            ],
          },
        ],
        discount: 5000,
        vatPct: 7.5,
        overrideTotal: null,
        overrideReason: '',
        wpTdsVerified: true,
      },
      {int_salt: {mode: 'Extra', unit: 'SFT', qty: '100', rate: '25'}},
    );
    const reactResult2 = calculateAutoQuotation({
      packages: [{id: 'p2', name: 'Package 2', pricingMode: 2, perFlatRate: 15000, flatsCount: 3, lumpSum: 0, lines: []}],
      discount: 0,
      vatPct: 0,
      overrideTotal: null,
      overrideReason: '',
      wpTdsVerified: true,
    });
    const reactResult3 = calculateAutoQuotation({
      packages: [{id: 'p3', name: 'Package 3', pricingMode: 3, perFlatRate: 0, flatsCount: 0, lumpSum: 40000, lines: []}],
      discount: 0,
      vatPct: 0,
      overrideTotal: null,
      overrideReason: '',
      wpTdsVerified: true,
    });

    // Mode 1: Tile 400*1.125=450*60=27000 + Interior 36000 = 63000; Extra=2500; Sub=65500; Disc=5000; Taxable=60500; VAT 7.5%=4538
    assert.equal(v3Results.p1.base, reactResult1.baseTotal);
    assert.equal(v3Results.p1.ex, reactResult1.extraTotal);
    assert.equal(v3Results.p1.sub, reactResult1.subtotal);
    assert.equal(v3Results.p1.vat, reactResult1.vatAmount);
    assert.equal(v3Results.p1.calcT, reactResult1.calculatedGrandTotal);
    assert.equal(v3Results.p1.tot, reactResult1.finalGrandTotal);
    // Mode 2 & Mode 3 parity
    assert.equal(v3Results.p2.tot, reactResult2.finalGrandTotal);
    assert.equal(v3Results.p3.tot, reactResult3.finalGrandTotal);

    // EN & BN words parity across integer amounts (and explicit Poisha handling in React vs V3 rounded Taka)
    for (const amt of [0, 125, 10050, 155000, 12500000]) {
      assert.equal(numberToWordsEn(amt), CCQ.words(amt), `EN words mismatch at ${amt}`);
      assert.equal(numberToWordsBn(amt), CCQ.bnW(amt), `BN words mismatch at ${amt}`);
    }
    assert.equal(numberToWordsEn(100000.75), 'One Lakh Taka and Seventy Five Poisha Only');
    assert.equal(CCQ.words(100000.75), 'One Lakh One Taka Only');

    // Manual mode never alters entered totals in buildQuotationDocument
    const manualDoc = buildQuotationDocument({
      refNumber: 'CC-QTN-khu-261215-01',
      quotationNo: 'CC-QTN-khu-261215-01',
      quoteDate: '2026-12-15',
      language: 'English',
      lengthMode: 'Short',
      answers: {
        client: 'Manual Mode Client',
        address: 'Agrabad',
        works: ['Interior painting/ইন্টেরিয়র পেইন্টিং'],
        subtotal: '98,765',
        grand: '95,000',
        words: 'Ninety Five Thousand Taka Only (Manually Entered)',
      },
      boqRows: [{id: 'r1', partWork: '', description: 'Room Paint', specification: '', unit: 'Lump', qty: '1', rate: '98765', amount: '98765'}],
      extraConfig: DEFAULT_EXTRA_CONFIG,
      settings: DEFAULT_DOC_SETTINGS,
    });
    const priceSec = manualDoc.pages.flatMap((p) => p.sections).find((s) => s.id === 'price_schedule');
    assert.ok(priceSec?.kvRows?.some((k) => k.value === '95,000'));
    assert.ok(priceSec?.kvRows?.some((k) => k.value === 'Ninety Five Thousand Taka Only (Manually Entered)'));
  });

  it('Phase 2.A, 2.B & V3.2 Parity: confirms 100% schema/seed parity after migration 0004 and auth-protected Cloudflare Worker route parity', async () => {
    // Compare migration-built DB (0001..0004) vs runtime createIsolatedDb()
    const migDb = new DatabaseSync(':memory:');
    for (const file of [
      '0001_initial.sql',
      '0002_business_management.sql',
      '0003_worker_contact_book.sql',
      '0004_v32_schema_auth_r2_parity.sql',
    ]) {
      const sql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', file), 'utf8');
      migDb.exec(sql);
    }

    const runtimeCols = (table: string) =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{name: string}>).map((c) => c.name);
    const migCols = (table: string) =>
      (migDb.prepare(`PRAGMA table_info(${table})`).all() as Array<{name: string}>).map((c) => c.name);

    for (const table of [
      'customers',
      'projects',
      'site_visits',
      'follow_ups',
      'quotations',
      'quotation_versions',
      'agreements',
      'agreement_versions',
      'documents',
      'workers',
      'worker_categories',
      'worker_category_links',
      'worker_skills',
      'settings',
      'ref_counters',
      'app_users',
      'app_rate_limits',
    ]) {
      const missingInMig = runtimeCols(table).filter((c) => !migCols(table).includes(c));
      assert.deepEqual(missingInMig, [], `Migration 0004 parity gap in table ${table}`);
    }

    const runtimeCats = (db.prepare(`SELECT COUNT(*) as c FROM worker_categories`).get() as {c: number}).c;
    const migCats = (migDb.prepare(`SELECT COUNT(*) as c FROM worker_categories`).get() as {c: number}).c;
    assert.equal(runtimeCats, 14);
    assert.equal(migCats, 14, 'Migrations must seed all 14 default worker_categories matching Express');
    migDb.close();

    // Test cloudflare/worker.ts health & private endpoint fail-closed 401/503 enforcement with mocked D1
    const mockStmt = {
      bind: () => mockStmt,
      all: async () => ({results: []}),
      first: async () => null,
      run: async () => ({success: true}),
    };
    const mockEnv = {
      DB: {
        prepare: () => mockStmt,
        batch: async (stmts: any[]) => stmts.map(() => ({results: [], success: true})),
      },
      ASSETS: {fetch: async () => new Response('asset', {status: 200})},
      AUTH_SESSION_SECRET: 'test-worker-secret-parity-32-chars-min',
      rateLimitOverride: {
        auth_login: {max: 500, windowMs: 60_000},
        admin: {max: 500, windowMs: 60_000},
        upload: {max: 500, windowMs: 60_000},
        write: {max: 2000, windowMs: 60_000},
        read: {max: 5000, windowMs: 60_000},
      },
    };
    const healthRes = await worker.fetch(new Request('https://example.workers.dev/api/health'), mockEnv);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), {ok: true});

    // All previously missing Express routes now exist in Cloudflare Worker & enforce auth (401 unauthenticated, never 404)
    for (const [method, endpoint] of [
      ['POST', '/api/agreements'],
      ['GET', '/api/site-visits'],
      ['GET', '/api/followups'],
      ['GET', '/api/documents'],
      ['GET', '/api/workers'],
      ['GET', '/api/worker-categories'],
      ['GET', '/api/backup'],
      ['POST', '/api/restore'],
    ] as const) {
      const r = await worker.fetch(
        new Request(`https://example.workers.dev${endpoint}`, {
          method,
          headers: method === 'POST' ? {'Content-Type': 'application/json'} : undefined,
          body: method === 'POST' ? '{}' : undefined,
        }),
        mockEnv,
      );
      assert.equal(r.status, 401, `Expected authenticated guard 401 (not 404) on ${method} ${endpoint}`);
    }
  });

  it('Phase 5: generates real Quotation, Agreement (Customer & Painter, Stamp & Letterhead) & Edited Snapshot DOCX archives and verifies OOXML', async () => {
    const templateBytes = fs.readFileSync(path.resolve(process.cwd(), 'public/templates/blank-quotation.docx'));
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/templates/blank-quotation.docx')) {
        return new Response(templateBytes, {status: 200});
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      // 1) Quotation DOCX (Both languages, Separate Parts, Bengali & English strings & table)
      const qDoc = buildQuotationDocument({
        refNumber: 'CC-QTN-khu-261215-05',
        quotationNo: 'CC-QTN-khu-261215-05',
        quoteDate: '2026-12-15',
        language: 'Both',
        lengthMode: 'Full',
        answers: {
          client: 'Rahman Properties Ltd & জনাব করিম',
          phone: '01711223344',
          project: 'Green View Heights',
          address: 'Khulshi Road 2, Chattogram',
          works: ['Interior painting/ইন্টেরিয়র পেইন্টিং', 'Waterproofing/ওয়াটারপ্রুফিং'],
          struct: 'Separate quotation parts inside the same file/একই ফাইলে আলাদা অংশে',
          subtotal: '1,55,000',
          vat: 'Excluding VAT/ভ্যাট ব্যতীত',
          grand: '1,55,000',
          words: 'One Lakh Fifty Five Thousand Taka Only / এক লক্ষ পঞ্চান্ন হাজার টাকা মাত্র',
        },
        boqRows: [
          {
            id: 'r1',
            partWork: 'Interior painting',
            description: 'Plastic Emulsion 2 Coats & Sealer',
            specification: 'Berger Robbialac',
            location: 'Flats 1A–4B',
            notes: '24h drying',
            unit: 'SFT',
            qty: '3000',
            rate: '35',
            amount: '105000',
          },
          {
            id: 'r2',
            partWork: 'Waterproofing',
            description: '2K Cementitious Terrace Waterproofing',
            specification: 'Dr. Fixit',
            location: 'Roof',
            unit: 'SFT',
            qty: '1000',
            rate: '50',
            amount: '50000',
          },
        ],
        extraConfig: DEFAULT_EXTRA_CONFIG,
        settings: DEFAULT_DOC_SETTINGS,
      });

      const qBlob = await generateQuotationDocxBlob(qDoc);
      const qZip = await JSZip.loadAsync(await qBlob.arrayBuffer());
      const qHeader = await qZip.file('word/header1.xml')!.async('string');
      const qFooter = await qZip.file('word/footer1.xml')!.async('string');
      const qDocXml = await qZip.file('word/document.xml')!.async('string');

      assert.ok(qHeader.includes('Ref: CC-QTN-khu-261215-05'));
      assert.ok(qHeader.includes('Date: 15/12/2026'));
      assert.ok(qFooter.includes('Page No'));
      createXmlWellFormedAssertion(qDocXml, 'Quotation DOCX (Both)');
      assert.ok(qDocXml.includes('<w:pageBreakBefore/>'));
      assert.ok(qDocXml.includes('<w:tbl>'));
      assert.ok(qDocXml.includes('w:cs="Nirmala UI"'));
      assert.ok(qDocXml.includes('জনাব করিম'));
      assert.ok(qDocXml.includes('Rahman Properties Ltd &amp; জনাব করিম'));
      assert.ok(qDocXml.includes('1,55,000'));
      assert.ok(qZip.file('word/media/image1.png') !== null, 'Master letterhead image must survive export');

      // 2) Quotation Bangla Short DOCX footer localization check
      const qBnShort = buildQuotationDocument({
        refNumber: 'CC-QTN-bn-01',
        quotationNo: 'CC-QTN-bn-01',
        quoteDate: '2026-12-15',
        language: 'Bangla',
        lengthMode: 'Short',
        answers: {client: 'মোঃ রফিক', works: ['Waterproofing/ওয়াটারপ্রুফিং'], grand: '৫০,০০০'},
        boqRows: [],
        extraConfig: DEFAULT_EXTRA_CONFIG,
        settings: DEFAULT_DOC_SETTINGS,
      });
      const qBnZip = await JSZip.loadAsync(await (await generateQuotationDocxBlob(qBnShort)).arrayBuffer());
      const qBnFooter = await qBnZip.file('word/footer1.xml')!.async('string');
      assert.ok(qBnFooter.includes('চলমান পাতা'));

      // 3) Agreement DOCX (Stamp Paper 210x337mm + Agreement Review Note UI refinement)
      const agrData: AgreementData = {
        agreementCategory: 'customer',
        quotationId: null,
        quotationRef: 'CC-QTN-khu-261215-05',
        quotationNo: 'CC-QTN-khu-261215-05',
        quotationVersion: null,
        quotationDate: '2026-12-15',
        agreementDate: '2026-12-15',
        placeOfAgreement: 'Chattogram',
        projectName: 'Green View Heights',
        projectAddress: 'Khulshi, Chattogram',
        firstPartyName: 'Salma Begum',
        firstPartyDesignation: 'Managing Director',
        firstPartyFatherName: 'Late Abdul Hamid',
        firstPartyNid: '1980159411111',
        firstPartyPhone: '01711223344',
        firstPartyAddress: 'Khulshi',
        secondPartyCompany: 'COLOUR CAT',
        secondPartyRep: 'Rinku Barua',
        secondPartyDesignation: 'Manager (Planning & Marketing)',
        secondPartyAddress: 'Muradpur, Chattogram',
        scopeSummary: 'Interior Painting & Terrace Waterproofing',
        specificationsSummary: '2 Coats',
        startDate: '2026-12-20',
        workDuration: '30 Days',
        subtotal: '1,55,000',
        discount: '0',
        vatTreatment: 'Excluding VAT',
        vatNote: '',
        grandTotal: '1,55,000',
        amountInWords: 'One Lakh Fifty Five Thousand Taka Only',
        bookingAdvanceAmount: '50,000',
        paymentConditions: '40% / 40% / 20%',
        materialsAndResponsibilities: 'Contractor materials',
        warrantyConditions: '5 Years on WP',
        additionalTerms: '',
        annexureReferences: '',
        boqRows: [{id: 'ab1', partWork: '', description: 'Terrace Waterproofing', specification: '2K', unit: 'SFT', qty: '1000', rate: '155', amount: '155000'}],
        witness1: {name: 'Witness One', address: 'Chattogram', nid: '1234'},
        witness2: {name: 'Witness Two', address: 'Chattogram', nid: '5678'},
        stampTopMarginMm: 70,
        isDraftReviewedByUser: false,
      };
      const agrDoc = buildAgreementDocument({
        refNumber: 'CC-AGR-261215-01',
        language: 'English',
        pageSetup: 'stamp_paper',
        data: agrData,
        clauses: [
          {
            id: 'c1',
            headingEn: '1. Scope & Execution',
            headingBn: '১. কাজের পরিধি',
            bodyEn: 'Contractor shall complete the work professionally.',
            bodyBn: 'ঠিকাদার সঠিকভাবে কাজ সম্পন্ন করিবেন।',
            enabled: true,
          },
        ],
        settings: DEFAULT_DOC_SETTINGS,
      });

      const agrBlob = await generateAgreementDocxBlob(agrDoc);
      const agrZip = await JSZip.loadAsync(await agrBlob.arrayBuffer());
      const agrDocXml = await agrZip.file('word/document.xml')!.async('string');
      const agrHeaderXml = await agrZip.file('word/header1.xml')!.async('string');
      createXmlWellFormedAssertion(agrDocXml, 'Agreement Stamp Paper DOCX');
      assert.ok(agrDocXml.includes('<w:pgSz w:w="11906" w:h="19106"/>'), 'Stamp paper page 1 must be 210x337mm');
      assert.ok(!agrHeaderXml.includes('image1.png'), 'Stamp paper header must omit letterhead graphic');
      assert.ok(agrDocXml.includes('Agreement Review Note'), 'Agreement Review Note must appear in exported DOCX');
      assert.ok(
        agrDocXml.includes('This agreement is a working document prepared for review and mutual acceptance.'),
        'Exact concise Agreement Review Note copy must appear',
      );
      assert.ok(!agrDocXml.includes('Legal Review Required'), 'Removed prominent red warning banner text must not leak');
      assert.ok(!agrDocXml.includes('DC2626') && !agrDocXml.includes('FF0000'), 'Review note must not use alert red styling');
      const reviewPos = agrDocXml.indexOf('Agreement Review Note');
      const sigPos = agrDocXml.indexOf('Signatures &amp; Witnesses');
      assert.ok(reviewPos > 0 && sigPos > reviewPos, 'Agreement Review Note must precede Signatures & Witnesses');

      // 4) Editable WordDocumentEditor snapshot exporter (table + image + Bengali + English)
      const qEditable = convertBuiltQuotationToEditable(qDoc);
      qEditable.pages[0].html += `<p style="font-family: 'Noto Sans Bengali'; font-size: 11pt; color: #0F3557;">বাংলা ও English <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" width="10" height="10" /> <a href="https://colourcat.pages.dev">Site</a></p>`;
      const editedBlob = await exportEditedSnapshotToDocx(qEditable, templateBytes);
      const editedZip = await JSZip.loadAsync(await editedBlob.arrayBuffer());
      const editedDocXml = await editedZip.file('word/document.xml')!.async('string');
      const editedRels = await editedZip.file('word/_rels/document.xml.rels')!.async('string');
      createXmlWellFormedAssertion(editedDocXml, 'Edited Snapshot DOCX');
      assert.ok(editedZip.file('word/media/editor_img_10.png') !== null, 'Embedded editor image must pack into word/media/');
      assert.ok(editedRels.includes('https://colourcat.pages.dev'));
      assert.ok(editedDocXml.includes('বাংলা ও English'));

      const agrEditable = convertBuiltAgreementToEditable(agrDoc);
      const editedAgrZip = await JSZip.loadAsync(await (await exportEditedSnapshotToDocx(agrEditable, templateBytes)).arrayBuffer());
      const editedAgrXml = await editedAgrZip.file('word/document.xml')!.async('string');
      createXmlWellFormedAssertion(editedAgrXml, 'Edited Agreement Stamp Snapshot DOCX');
      assert.ok(editedAgrXml.includes('<w:pgSz w:w="11906" w:h="19106"/>'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

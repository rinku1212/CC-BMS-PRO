import {describe, it, before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type {DatabaseSync} from 'node:sqlite';
import {createIsolatedDb} from '../server/db.ts';
import {createApiApp} from '../server/apiApp.ts';
import {getDhakaDateStr} from '../server/dhakaTime.ts';
import {resolveUploadPathSafe, validateBackupPayload} from '../server/v31Helpers.ts';

describe('V3.1 Backend Reliability, Backup/Restore, Snapshots & Matching', () => {
  let db: DatabaseSync;
  let tmpUploads: string;
  let server: http.Server;
  let baseUrl: string;
  let authToken = '';

  before(async () => {
    db = createIsolatedDb();
    tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-v31-uploads-'));
    const app = createApiApp(db, tmpUploads, {
      sessionSecret: 'test-session-secret-v31-at-least-32-chars',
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
        email: 'admin-v31@colourcat.local',
        display_name: 'V31 Test Admin',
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
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return {status: res.status, data: json};
  }

  it('ISS-05: uses Asia/Dhaka date when visit_date / quote_date / agreement_date are omitted', async () => {
    const dhakaToday = getDhakaDateStr();
    assert.match(dhakaToday, /^\d{4}-\d{2}-\d{2}$/);

    const svRes = await api('POST', '/api/site-visits', {
      site_address: 'Nasirabad Housing, Chattogram',
      purpose: 'Inspection',
    });
    assert.equal(svRes.status, 200);
    assert.equal(svRes.data.site_visit.visit_date, dhakaToday);

    const refRes = await api('GET', '/api/next-ref?kind=quotation&areaCode=nas');
    const qtRes = await api('POST', '/api/quotations', {
      ref_number: refRes.data.ref_number,
      quotation_no: refRes.data.quotation_no,
      answers: {client: 'Dhaka Time Client', phone: '01711112233', address: 'Nasirabad'},
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qtRes.status, 200);
    assert.equal(qtRes.data.quotation.quote_date, dhakaToday);

    const agrRefRes = await api('GET', '/api/next-ref?kind=agreement');
    const agrRes = await api('POST', '/api/agreements', {
      ref_number: agrRefRes.data.ref_number,
      data: {firstPartyName: 'Agreement Dhaka Test', projectName: 'Project D'},
      clauses: [],
    });
    assert.equal(agrRes.status, 200);
    assert.equal(agrRes.data.agreement.agreement_date, dhakaToday);
  });

  it('ISS-07: GET /api/next-ref never burns counters, failed validation never bumps counter, and saves commit atomically', async () => {
    const before1 = await api('GET', '/api/next-ref?kind=quotation&areaCode=khu');
    const before2 = await api('GET', '/api/next-ref?kind=quotation&areaCode=khu');
    assert.equal(before1.data.quotation_no, before2.data.quotation_no);

    // Failed validation must NOT increment ref_counters
    const badSave = await api('POST', '/api/quotations', {ref_number: '', quotation_no: ''});
    assert.equal(badSave.status, 400);

    const afterBad = await api('GET', '/api/next-ref?kind=quotation&areaCode=khu');
    assert.equal(afterBad.data.quotation_no, before1.data.quotation_no);

    // Valid commit increments counter
    const goodSave = await api('POST', '/api/quotations', {
      ref_number: before1.data.ref_number,
      quotation_no: before1.data.quotation_no,
      answers: {client: 'Counter Client', phone: '01811223344', address: 'Khulshi'},
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(goodSave.status, 200);

    const afterGood = await api('GET', '/api/next-ref?kind=quotation&areaCode=khu');
    assert.notEqual(afterGood.data.quotation_no, before1.data.quotation_no);

    // Reusing same ref without id is rejected 409 Conflict
    const dupSave = await api('POST', '/api/quotations', {
      ref_number: before1.data.ref_number,
      quotation_no: before1.data.quotation_no,
      answers: {client: 'Other Client', phone: '01811223355'},
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(dupSave.status, 409);
  });

  it('ISS-06: matches existing customer safely by normalized phone or (name + exact address), filling only blank fields', async () => {
    const custRes = await api('POST', '/api/customers', {
      name: 'Abdul Karim',
      phone: '01755667788',
      address: 'Existing Road 5, Halishahar',
      project_name: '',
    });
    assert.equal(custRes.status, 200);
    const existingId = custRes.data.customer.id;

    // Quotation with same phone formatted as +880 & Bangla digits, omitting customer_id
    const ref1 = await api('GET', '/api/next-ref?kind=quotation&areaCode=hal');
    const qt1 = await api('POST', '/api/quotations', {
      ref_number: ref1.data.ref_number,
      quotation_no: ref1.data.quotation_no,
      answers: {
        client: 'Karim Enterprise',
        phone: '+880 ১৭৫৫-৬৬৭৭৮৮',
        address: 'New Overwrite Attempt Address',
        project: 'Karim Heights',
      },
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qt1.status, 200);
    assert.equal(qt1.data.quotation.customer_id, existingId);

    // Existing non-empty address preserved; blank project_name filled
    const profile = await api('GET', `/api/customers/${existingId}/profile`);
    assert.equal(profile.data.customer.address, 'Existing Road 5, Halishahar');
    assert.equal(profile.data.customer.project_name, 'Karim Heights');

    // Same name + DIFFERENT phone creates a distinct customer (never wrongly merged)
    const ref2 = await api('GET', '/api/next-ref?kind=quotation&areaCode=hal');
    const qt2 = await api('POST', '/api/quotations', {
      ref_number: ref2.data.ref_number,
      quotation_no: ref2.data.quotation_no,
      answers: {
        client: 'Abdul Karim',
        phone: '01988776655',
        address: 'Agrabad C/A',
      },
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qt2.status, 200);
    assert.notEqual(qt2.data.quotation.customer_id, existingId);

    // Blank phone + same exact name + same exact address links existing customer
    const ref3 = await api('GET', '/api/next-ref?kind=quotation&areaCode=hal');
    const qt3 = await api('POST', '/api/quotations', {
      ref_number: ref3.data.ref_number,
      quotation_no: ref3.data.quotation_no,
      answers: {
        client: 'Abdul Karim',
        phone: '',
        address: 'Agrabad C/A',
      },
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(qt3.status, 200);
    assert.equal(qt3.data.quotation.customer_id, qt2.data.quotation.customer_id);
  });

  it('ISS-04: persists settings_snapshot per version and blocks Final/Approved revert back to Draft (409)', async () => {
    const putSettings1 = await api('PUT', '/api/settings/doc_settings', {
      value: {companyName: 'COLOUR CAT OLD', mobileBody: '01900000001'},
    });
    assert.equal(putSettings1.status, 200);

    const refRes = await api('GET', '/api/next-ref?kind=quotation&areaCode=khu');
    const saveQt = await api('POST', '/api/quotations', {
      ref_number: refRes.data.ref_number,
      quotation_no: refRes.data.quotation_no,
      status: 'Draft',
      answers: {client: 'Snapshot Client', phone: '01612345678', address: 'GEC Circle'},
      boq_rows: [],
      extra_config: {},
    });
    assert.equal(saveQt.status, 200);
    const qtId = saveQt.data.quotation.id;

    // Update global settings after saving v1
    await api('PUT', '/api/settings/doc_settings', {
      value: {companyName: 'COLOUR CAT NEW', mobileBody: '01900000002'},
    });

    // Historical version retains old snapshot
    const detail1 = await api('GET', `/api/quotations/${qtId}`);
    assert.equal(detail1.data.versions[0].settings_snapshot.companyName, 'COLOUR CAT OLD');

    // Finalize Draft -> Final works
    const finalizeRes = await api('PATCH', `/api/quotations/${qtId}/status`, {status: 'Final'});
    assert.equal(finalizeRes.status, 200);
    assert.equal(finalizeRes.data.quotation.status, 'Final');

    // Reverting Final -> Draft is rejected with 409 Conflict
    const revertRes = await api('PATCH', `/api/quotations/${qtId}/status`, {status: 'Draft'});
    assert.equal(revertRes.status, 409);

    // Same guard for Agreements
    const agrRef = await api('GET', '/api/next-ref?kind=agreement');
    const saveAgr = await api('POST', '/api/agreements', {
      ref_number: agrRef.data.ref_number,
      status: 'Approved',
      data: {firstPartyName: 'Snapshot Agr Client', projectName: 'Tower A'},
      clauses: [],
    });
    assert.equal(saveAgr.status, 200);
    const agrId = saveAgr.data.agreement.id;
    const agrDetail = await api('GET', `/api/agreements/${agrId}`);
    assert.equal(agrDetail.data.versions[0].settings_snapshot.companyName, 'COLOUR CAT NEW');

    const revertAgr = await api('PATCH', `/api/agreements/${agrId}/status`, {status: 'Draft'});
    assert.equal(revertAgr.status, 409);
  });

  it('ISS-01 & ISS-02: prevents path traversal, backs up binary uploads & ref_counters, supports atomic merge/overwrite restore & V3 HTML backups', async () => {
    // Path traversal guard check
    assert.equal(resolveUploadPathSafe('../../etc/passwd', tmpUploads), null);
    assert.equal(resolveUploadPathSafe('sub/evil.png', tmpUploads), null);
    const unsafeCheck = validateBackupPayload(
      {
        customers: [],
        quotations: [],
        upload_files: [{stored_name: '../escape.txt', mime_type: 'text/plain', content_base64: 'SGk='}],
      },
      tmpUploads,
    );
    assert.equal(unsafeCheck.ok, false);

    // Upload a real document binary
    const sampleBytes = Buffer.from('COLOUR CAT binary payload test', 'utf8');
    const uploadRes = await api('POST', '/api/documents', {
      title: 'Site Sketch',
      file_name: 'site_sketch.txt',
      mime_type: 'text/plain',
      content_base64: sampleBytes.toString('base64'),
    });
    assert.equal(uploadRes.status, 200);
    const docId = uploadRes.data.document.id;
    const storedName = uploadRes.data.document.stored_name;

    // Export full backup
    const backupRes = await api('GET', '/api/backup');
    assert.equal(backupRes.status, 200);
    const backup = backupRes.data;
    assert.equal(backup.schemaVersion, 4);
    assert.ok(Array.isArray(backup.ref_counters) && backup.ref_counters.length > 0);
    assert.ok(
      backup.upload_files.some((u: any) => u.stored_name === storedName),
      'Backup must include uploaded binary file',
    );

    // Simulate file loss + extra customer before merge vs overwrite
    const fileOnDisk = path.join(tmpUploads, storedName);
    assert.ok(fs.existsSync(fileOnDisk));
    fs.unlinkSync(fileOnDisk);

    const extraCust = await api('POST', '/api/customers', {
      name: 'Post-Backup Customer',
      phone: '01511223344',
    });
    assert.equal(extraCust.status, 200);

    // Merge restore restores deleted binary file & preserves Post-Backup Customer
    const mergeRes = await api('POST', '/api/restore', {mode: 'merge', backup});
    assert.equal(mergeRes.status, 200);
    assert.ok(fs.existsSync(fileOnDisk));
    assert.equal(fs.readFileSync(fileOnDisk, 'utf8'), sampleBytes.toString('utf8'));

    const postCustomers = await api('GET', '/api/customers');
    assert.ok(
      postCustomers.data.customers.some((c: any) => c.id === extraCust.data.customer.id),
      'Merge restore must preserve newer local customers',
    );

    // Download endpoint serves restored file cleanly with Bearer auth
    const dlRes = await fetch(`${baseUrl}/api/documents/${docId}/file`, {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), sampleBytes.toString('utf8'));

    // V3 Standalone HTML Backup import via merge
    const v3HtmlBackup = {
      app: 'colourcat-quotation',
      ver: 3,
      customers: [{id: 'v3c_1', name: 'Pitu Barua', mob: '01712345678', adr: 'Chattogram', arch: 0}],
      issued: [
        {
          ref: 'CC-QTN-2026-099',
          y: 2026,
          sn: 99,
          pkg: 1,
          cid: 'v3c_1',
          name: 'Pitu Barua',
          loc: 'Fatikchhari',
          tot: 155000,
          fu: '2026-12-30',
          na: 'Call client for confirmation',
          st: 0,
          date: '2026-12-14',
          rev: 1,
          snap: {'c.name': 'Pitu Barua', 'c.mob': '01712345678', 'c.bld': 'Villa Pitu', 'c.fl': 3},
        },
      ],
      settings: {x: []},
      draft: {},
    };
    const v3Restore = await api('POST', '/api/restore', {mode: 'merge', backup: v3HtmlBackup});
    assert.equal(v3Restore.status, 200);
    assert.equal(v3Restore.data.migratedFrom, 'colourcat-quotation');
    assert.equal(v3Restore.data.counts.quotations, 1);

    // Overwrite restore removes extra Post-Backup Customer & keeps backed-up ref_counters
    fs.unlinkSync(fileOnDisk);
    const overwriteRes = await api('POST', '/api/restore', {mode: 'overwrite', backup});
    assert.equal(overwriteRes.status, 200);
    assert.ok(fs.existsSync(fileOnDisk));
    const afterOverwriteCusts = await api('GET', '/api/customers');
    assert.ok(
      !afterOverwriteCusts.data.customers.some((c: any) => c.id === extraCust.data.customer.id),
      'Overwrite restore must reset DB to snapshot state',
    );
  });
});

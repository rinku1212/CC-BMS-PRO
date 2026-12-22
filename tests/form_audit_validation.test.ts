import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import {
  clampIntRange,
  filterRecordsByCustomer,
  hasSnapshotChanged,
  reconcileLinkedChildId,
  sanitizeAreaCodeInput,
  validateEmailOptional,
  validatePhoneOptional,
  validatePhoneRequired,
} from '../src/lib/formValidation';
import {DEFAULT_FORM_SECTIONS} from '../src/data/quotationFormSchema';
import {DEFAULT_EXTRA_CONFIG} from '../src/data/defaultSettings';
import {parseQuickEntryText, QUICK_ENTRY_SAMPLE_EN} from '../src/lib/quickEntryParser';
import {localizeOption} from '../src/lib/docModel';
import {computeExtraTreatmentsTotals, validateQuotationForIssue} from '../src/lib/quotationMath';
import {createIsolatedDb} from '../server/db';
import {createApiApp} from '../server/apiApp';

test('validatePhoneOptional accepts empty strings, valid BD mobiles, +8801 prefixes, and landlines', () => {
  assert.equal(validatePhoneOptional(''), null);
  assert.equal(validatePhoneOptional('   '), null);
  assert.equal(validatePhoneOptional('01712345678'), null);
  assert.equal(validatePhoneOptional('+880 1812-345678'), null);
  assert.equal(validatePhoneOptional('8801912345678'), null);
  assert.equal(validatePhoneOptional('031-654321'), null);
  assert.equal(validatePhoneOptional('+44 20 7946 0958'), null);
});

test('validatePhoneOptional rejects malformed BD mobiles, short/long digits, and alphabetic inputs', () => {
  assert.match(validatePhoneOptional('12345', 'Mobile') || '', /6 and 15 digits/);
  assert.match(validatePhoneOptional('017123456789012345', 'Mobile') || '', /6 and 15 digits/);
  assert.match(validatePhoneOptional('017123abc90', 'Mobile') || '', /cannot contain letters/);
  assert.match(validatePhoneOptional('0171234567', 'Mobile') || '', /valid 11-digit Bangladesh mobile/);
  assert.match(validatePhoneOptional('01212345678', 'Mobile') || '', /valid 11-digit Bangladesh mobile/);
});

test('validatePhoneRequired requires non-empty phone numbers', () => {
  assert.equal(validatePhoneRequired('', 'Primary Mobile'), 'Primary Mobile is required.');
  assert.equal(validatePhoneRequired('01711223344', 'Primary Mobile'), null);
});

test('validateEmailOptional validates optional emails cleanly', () => {
  assert.equal(validateEmailOptional(''), null);
  assert.equal(validateEmailOptional('help@colourcat.com'), null);
  assert.match(validateEmailOptional('not-an-email', 'Reply-To') || '', /valid email address/);
  assert.match(validateEmailOptional('user@invalid', 'Reply-To') || '', /valid email address/);
});

test('sanitizeAreaCodeInput lowercases, strips symbols, and caps at 6 chars', () => {
  assert.equal(sanitizeAreaCodeInput(' Khu-01/A '), 'khu01a');
  assert.equal(sanitizeAreaCodeInput('DHA123456'), 'dha123');
});

test('filterRecordsByCustomer scopes linked child records cleanly', () => {
  const rows = [
    {id: 'p1', customer_id: 'c1'},
    {id: 'p2', customer_id: 'c2'},
    {id: 'p3', customer_id: null},
  ];
  assert.deepEqual(filterRecordsByCustomer(rows, null), rows);
  assert.deepEqual(filterRecordsByCustomer(rows, 'c1'), [{id: 'p1', customer_id: 'c1'}]);
});

test('reconcileLinkedChildId keeps compatible ID and clears incompatible customer links', () => {
  const projects = [
    {id: 'p1', customer_id: 'c1'},
    {id: 'p2', customer_id: 'c2'},
  ];
  assert.equal(reconcileLinkedChildId('p1', projects, 'c1'), 'p1');
  assert.equal(reconcileLinkedChildId('p1', projects, 'c2'), null);
  assert.equal(reconcileLinkedChildId('p1', projects, null), 'p1');
  assert.equal(reconcileLinkedChildId('missing', projects, 'c1'), null);
});

test('clampIntRange clamps within min/max bounds and falls back on invalid inputs', () => {
  assert.equal(clampIntRange('70', 20, 140, 70), 70);
  assert.equal(clampIntRange('5', 20, 140, 70), 20);
  assert.equal(clampIntRange('999', 20, 140, 70), 140);
  assert.equal(clampIntRange('abc', 20, 140, 70), 70);
});

test('hasSnapshotChanged detects object edits deterministically', () => {
  assert.equal(hasSnapshotChanged({a: 1, b: 'x'}, {a: 1, b: 'x'}), false);
  assert.equal(hasSnapshotChanged({a: 1, b: 'x'}, {a: 1, b: 'y'}), true);
});

test('DEFAULT_FORM_SECTIONS has canonical 11 sections, 81 unique questions, and Quick Entry option alignment', () => {
  assert.equal(DEFAULT_FORM_SECTIONS.length, 11);
  const allQuestions = DEFAULT_FORM_SECTIONS.flatMap((s) => s.questions);
  assert.equal(allQuestions.length, 81);
  const ids = allQuestions.map((q) => q.id);
  assert.equal(new Set(ids).size, 81, 'All question IDs must be unique');

  const qById = new Map(allQuestions.map((q) => [q.id, q]));
  const parsed = parseQuickEntryText(
    `${QUICK_ENTRY_SAMPLE_EN}\nProperty: Office\nLabour: Client\nScaffolding: Owner`,
  );

  for (const w of parsed.patchAnswers.works || []) {
    assert.ok(qById.get('works')?.options?.includes(w), `Quick Entry work option not in schema: ${w}`);
  }
  assert.ok(qById.get('vat')?.options?.includes(String(parsed.patchAnswers.vat)));
  assert.ok(qById.get('warr')?.options?.includes(String(parsed.patchAnswers.warr)));
  assert.ok(qById.get('btype')?.options?.includes(String(parsed.patchAnswers.btype)));
  assert.ok(qById.get('pay')?.options?.includes(String(parsed.patchAnswers.pay)));
  assert.ok(qById.get('labour')?.options?.includes(String(parsed.patchAnswers.labour)));
  assert.ok(qById.get('scaf')?.options?.includes(String(parsed.patchAnswers.scaf)));

  const parsedZeroVat = parseQuickEntryText('VAT: 0\nWarranty: none');
  assert.ok(qById.get('vat')?.options?.includes(String(parsedZeroVat.patchAnswers.vat)));
  assert.ok(qById.get('warr')?.options?.includes(String(parsedZeroVat.patchAnswers.warr)));
});

test('localizeOption splits bilingual options with embedded slashes cleanly at the Bengali boundary', () => {
  assert.equal(localizeOption('PVC/WPC/পিভিসি/ডব্লিউপিসি', 'English'), 'PVC/WPC');
  assert.equal(localizeOption('PVC/WPC/পিভিসি/ডব্লিউপিসি', 'Bangla'), 'পিভিসি/ডব্লিউপিসি');
  assert.equal(localizeOption('Bathroom/wet area/বাথরুম/ভেজা স্থান', 'English'), 'Bathroom/wet area');
  assert.equal(localizeOption('Bathroom/wet area/বাথরুম/ভেজা স্থান', 'Bangla'), 'বাথরুম/ভেজা স্থান');
  assert.equal(localizeOption('Terrace/ছাদ/টেরেস', 'English'), 'Terrace');
  assert.equal(localizeOption('Terrace/ছাদ/টেরেস', 'Bangla'), 'ছাদ/টেরেস');
  assert.equal(localizeOption('Custom / Other / কাস্টম / অন্যান্য', 'English'), 'Custom / Other');
  assert.equal(localizeOption('Custom / Other / কাস্টম / অন্যান্য', 'Bangla'), 'কাস্টম / অন্যান্য');
  assert.equal(localizeOption('COLOUR CAT/ক্লায়েন্টকে নয়, COLOUR CAT দেবে', 'English'), 'COLOUR CAT');
  assert.equal(localizeOption('COLOUR CAT/ক্লায়েন্টকে নয়, COLOUR CAT দেবে', 'Bangla'), 'ক্লায়েন্টকে নয়, COLOUR CAT দেবে');
});

test('computeExtraTreatmentsTotals treats blank or zero non-lump quantity as 0 instead of silently defaulting to 1', () => {
  const res = computeExtraTreatmentsTotals({
    int_salt: {mode: 'Extra', unit: 'Sq. Ft.', qty: '', rate: '25'},
    wp_crk: {mode: 'Extra', unit: 'RFT', qty: '0', rate: '40'},
    ext_fun: {mode: 'Extra', unit: 'LS', qty: '', rate: '5000'},
  });
  assert.equal(res.extraTotal, 5000);
  assert.equal(res.items.find((i) => i.key === 'int_salt')?.qty, 0);
  assert.equal(res.items.find((i) => i.key === 'wp_crk')?.qty, 0);
  assert.equal(res.items.find((i) => i.key === 'ext_fun')?.qty, 1);
});

test('validateQuotationForIssue rejects negative floors/flats, invalid wastage %, and incomplete Final extra treatments', () => {
  const negRes = validateQuotationForIssue({
    targetStatus: 'Draft',
    answers: {phone: '01712345678', floors: '-2'},
    calcMode: 'manual',
    v2: {flatCount: '-4', tileWastagePct: '150'},
    extraTreatments: {
      int_salt: {mode: 'Extra', unit: 'Sq. Ft.', qty: '-10', rate: '12'},
    },
  });
  assert.ok(negRes.errors.some((e) => /floors cannot be negative/i.test(e)));
  assert.ok(negRes.errors.some((e) => /flats cannot be negative/i.test(e)));
  assert.ok(negRes.errors.some((e) => /wastage percentage/i.test(e)));
  assert.ok(negRes.errors.some((e) => /Extra treatment \(int_salt\): negative/i.test(e)));

  const finalRes = validateQuotationForIssue({
    targetStatus: 'Final',
    answers: {phone: '01712345678'},
    calcMode: 'manual',
    extraTreatments: {
      int_salt: {mode: 'Extra', unit: 'Sq. Ft.', qty: '', rate: '15'},
    },
  });
  assert.ok(finalRes.errors.some((e) => /Extra treatment \(int_salt\): enter positive quantity/i.test(e)));
});

test('Quotation API Draft -> Final update persists version history and syncs linked customer/title on existing Pending follow-up', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-form-audit-'));
  const dbPath = path.join(tmpDir, 'audit.db');
  const db = createIsolatedDb(dbPath);
  const app = createApiApp(db, path.join(tmpDir, 'uploads'), {disableAuthForLocalDev: true});
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as {port: number};
    const base = `http://127.0.0.1:${addr.port}`;
    const postJson = async (urlPath: string, body: unknown) => {
      const r = await fetch(`${base}${urlPath}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });
      const json = await r.json();
      assert.equal(r.ok, true, `POST ${urlPath} failed: ${JSON.stringify(json)}`);
      return json;
    };

    const cust1 = await postJson('/api/customers', {name: 'Audit Client One', phone: '01711111111'});
    const cust2 = await postJson('/api/customers', {name: 'Audit Client Two', phone: '01822222222'});
    const proj2 = await postJson('/api/projects', {customer_id: cust2.customer.id, name: 'Tower B'});

    const draft = await postJson('/api/quotations', {
      ref_number: 'khu-261220001',
      quotation_no: 'CC/QTN/261220001',
      customer_id: cust1.customer.id,
      client_name: 'Audit Client One',
      phone: '01711111111',
      quote_date: '2026-12-20',
      status: 'Draft',
      language: 'English',
      length_mode: 'Full',
      format_pref: 'Both',
      followup_date: '2026-12-25',
      next_action: 'Initial call',
      answers: {client: 'Audit Client One', phone: '01711111111', address: 'Khulshi', works: ['Interior painting/ইন্টেরিয়র পেইন্ট']},
      boq_rows: [],
      extra_config: {...DEFAULT_EXTRA_CONFIG, v2Checklist: {followupDate: '2026-12-25', nextAction: 'Initial call', followupNotes: 'Draft note'}},
      version_note: 'Draft v1',
    });

    const finalSave = await postJson('/api/quotations', {
      id: draft.quotation.id,
      ref_number: 'khu-261220001',
      quotation_no: 'CC/QTN/261220001',
      customer_id: cust2.customer.id,
      project_id: proj2.project.id,
      client_name: 'Audit Client Two',
      phone: '01822222222',
      quote_date: '2026-12-20',
      status: 'Final',
      language: 'English',
      length_mode: 'Full',
      format_pref: 'Both',
      followup_date: '2026-12-28',
      next_action: 'Confirm agreement signing',
      answers: {client: 'Audit Client Two', phone: '01822222222', address: 'Nasirabad', works: ['Interior painting/ইন্টেরিয়র পেইন্ট']},
      boq_rows: [],
      extra_config: {...DEFAULT_EXTRA_CONFIG, v2Checklist: {followupDate: '2026-12-28', nextAction: 'Confirm agreement signing', followupNotes: 'Updated note'}},
      version_note: 'Final v2',
    });
    assert.equal(finalSave.version_number, 2);

    const detailRes = await fetch(`${base}/api/quotations/${draft.quotation.id}`);
    const detail = await detailRes.json();
    assert.equal(detail.versions.length, 2);
    assert.equal(detail.quotation.status, 'Final');
    assert.equal(detail.quotation.customer_id, cust2.customer.id);
    assert.equal(detail.quotation.project_id, proj2.project.id);

    const fuRes = await fetch(`${base}/api/followups`);
    const fuList = (await fuRes.json()).followups.filter((f: {quotation_id: string}) => f.quotation_id === draft.quotation.id);
    assert.equal(fuList.length, 1, 'Updating quotation must update existing Pending follow-up instead of duplicating');
    assert.equal(fuList[0].customer_id, cust2.customer.id);
    assert.equal(fuList[0].project_id, proj2.project.id);
    assert.equal(fuList[0].due_date, '2026-12-28');
    assert.equal(fuList[0].title, 'Confirm agreement signing');
    assert.equal(fuList[0].notes, 'Updated note');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

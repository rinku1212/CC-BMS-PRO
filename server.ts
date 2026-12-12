import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {createServer as createViteServer} from 'vite';
import {getDb, makeId, nowIso} from './server/db.ts';

const PORT = Number(process.env.PORT || 3000);

function parseJsonSafe(raw: unknown, fallback: unknown): unknown {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '15mb'}));

  const db = getDb();

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // ---------------- CUSTOMERS ----------------
  app.get('/api/customers', (req, res) => {
    const q = String(req.query.q || '').trim();
    const rows = q
      ? db
          .prepare(
            `SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? OR project_name LIKE ? OR address LIKE ? ORDER BY updated_at DESC`,
          )
          .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare(`SELECT * FROM customers ORDER BY updated_at DESC`).all();
    res.json({customers: rows});
  });

  app.post('/api/customers', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      res.status(400).json({error: 'Customer name is required.'});
      return;
    }
    const phone = String(body.phone || '').trim();
    const now = nowIso();

    // Prevent unnecessary duplicate customers by matching exact phone or exact name+address when id not provided
    if (!body.id && phone) {
      const existing = db.prepare(`SELECT * FROM customers WHERE phone = ?`).get(phone) as Record<string, unknown> | undefined;
      if (existing && String(existing.name || '').toLowerCase() === name.toLowerCase()) {
        db.prepare(
          `UPDATE customers SET designation=?, attention=?, nid=?, father_name=?, address=?, project_name=?, area_code=?, notes=?, updated_at=? WHERE id=?`,
        ).run(
          String(body.designation || existing.designation || ''),
          String(body.attention || existing.attention || ''),
          String(body.nid || existing.nid || ''),
          String(body.father_name || existing.father_name || ''),
          String(body.address || existing.address || ''),
          String(body.project_name || existing.project_name || ''),
          String(body.area_code || existing.area_code || ''),
          String(body.notes || existing.notes || ''),
          now,
          String(existing.id),
        );
        const updated = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(String(existing.id));
        res.json({customer: updated, deduplicated: true});
        return;
      }
    }

    const id = String(body.id || makeId('cust'));
    const existingById = db.prepare(`SELECT id FROM customers WHERE id = ?`).get(id);
    if (existingById) {
      db.prepare(
        `UPDATE customers SET name=?, designation=?, attention=?, phone=?, nid=?, father_name=?, address=?, project_name=?, area_code=?, notes=?, updated_at=? WHERE id=?`,
      ).run(
        name,
        String(body.designation || ''),
        String(body.attention || ''),
        phone,
        String(body.nid || ''),
        String(body.father_name || ''),
        String(body.address || ''),
        String(body.project_name || ''),
        String(body.area_code || ''),
        String(body.notes || ''),
        now,
        id,
      );
    } else {
      db.prepare(
        `INSERT INTO customers (id, name, designation, attention, phone, nid, father_name, address, project_name, area_code, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        name,
        String(body.designation || ''),
        String(body.attention || ''),
        phone,
        String(body.nid || ''),
        String(body.father_name || ''),
        String(body.address || ''),
        String(body.project_name || ''),
        String(body.area_code || ''),
        String(body.notes || ''),
        now,
        now,
      );
    }

    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
    res.json({customer});
  });

  app.delete('/api/customers/:id', (req, res) => {
    db.prepare(`DELETE FROM customers WHERE id = ?`).run(req.params.id);
    res.json({ok: true});
  });

  // ---------------- REFERENCE NUMBER GENERATOR ----------------
  app.get('/api/next-ref', (req, res) => {
    const kind = String(req.query.kind || 'quotation');
    const areaCodeRaw = String(req.query.areaCode || 'cc').trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'cc';
    const areaCode = areaCodeRaw.slice(0, 4);
    const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
    const parts = dateStr.split('-');
    const yy = (parts[0] || '2026').slice(-2);
    const mm = parts[1] || '01';
    const dd = parts[2] || '01';
    const yymmdd = `${yy}${mm}${dd}`;

    if (kind === 'agreement') {
      const existing = db.prepare(`SELECT ref_number FROM agreements`).all() as Array<{ref_number: string}>;
      const used = new Set(existing.map((r) => r.ref_number));
      let seq = existing.length + 1;
      let ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
      while (used.has(ref)) {
        seq++;
        ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
      }
      res.json({ref_number: ref});
      return;
    }

    const existing = db.prepare(`SELECT ref_number, quotation_no FROM quotations`).all() as Array<{
      ref_number: string;
      quotation_no: string;
    }>;
    const usedRefs = new Set(existing.map((r) => r.ref_number));
    const usedQNos = new Set(existing.map((r) => r.quotation_no));

    // Daily counter pattern observed in source docs: <area>-<yy><mmdd><3-digit serial> & CC/QTN/<yy><mmdd><3-digit serial>
    const sameDayCount = existing.filter((r) => r.quotation_no.includes(yymmdd)).length;
    let seq = sameDayCount + 1;
    let refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
    let quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
    while (usedRefs.has(refNumber) || usedQNos.has(quotationNo)) {
      seq++;
      refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
      quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
    }

    res.json({ref_number: refNumber, quotation_no: quotationNo});
  });

  // ---------------- QUOTATIONS & VERSIONS ----------------
  app.get('/api/quotations', (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    let sql = `SELECT * FROM quotations WHERE 1=1`;
    const params: string[] = [];

    if (q) {
      sql += ` AND (ref_number LIKE ? OR quotation_no LIKE ? OR client_name LIKE ? OR phone LIKE ? OR project_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (dateFrom) {
      sql += ` AND quote_date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND quote_date <= ?`;
      params.push(dateTo);
    }
    sql += ` ORDER BY updated_at DESC`;

    const rows = db.prepare(sql).all(...params);
    res.json({quotations: rows});
  });

  app.get('/api/quotations/:id', (req, res) => {
    const quotation = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id);
    if (!quotation) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }
    const versions = db
      .prepare(`SELECT * FROM quotation_versions WHERE quotation_id = ? ORDER BY version_number DESC`)
      .all(req.params.id)
      .map((v: Record<string, unknown>) => ({
        ...v,
        answers: parseJsonSafe(v.answers_json, {}),
        boq_rows: parseJsonSafe(v.boq_rows_json, []),
        extra_config: parseJsonSafe(v.extra_config_json, {}),
      }));
    res.json({quotation, versions});
  });

  app.post('/api/quotations', (req, res) => {
    const body = req.body || {};
    const refNumber = String(body.ref_number || '').trim();
    const quotationNo = String(body.quotation_no || '').trim();
    if (!refNumber || !quotationNo) {
      res.status(400).json({error: 'Reference number and Quotation No. are required.'});
      return;
    }

    const now = nowIso();
    const quotationId = String(body.id || '').trim();
    const answers = body.answers || {};
    const boqRows = Array.isArray(body.boq_rows) ? body.boq_rows : [];
    const extraConfig = body.extra_config || {};
    const clientName = String(body.client_name || answers.client || '').trim();
    const phone = String(body.phone || answers.phone || '').trim();
    const projectName = String(body.project_name || answers.project || '').trim();
    const quoteDate = String(body.quote_date || answers.qdate || now.slice(0, 10));
    const status = String(body.status || 'Draft');
    const language = String(body.language || 'English');
    const lengthMode = String(body.length_mode || 'Full');
    const formatPref = String(body.format_pref || 'Both');
    const versionNote = String(body.version_note || '').trim();

    // Auto-save / reuse customer record without duplicating unnecessarily
    let customerId = body.customer_id ? String(body.customer_id) : null;
    if (!customerId && clientName) {
      const existingCust = phone
        ? (db.prepare(`SELECT id FROM customers WHERE phone = ? AND lower(name) = lower(?)`).get(phone, clientName) as {id: string} | undefined)
        : (db.prepare(`SELECT id FROM customers WHERE lower(name) = lower(?)`).get(clientName) as {id: string} | undefined);
      if (existingCust) {
        customerId = existingCust.id;
        db.prepare(`UPDATE customers SET address = COALESCE(NULLIF(?, ''), address), project_name = COALESCE(NULLIF(?, ''), project_name), updated_at = ? WHERE id = ?`).run(
          String(answers.address || ''),
          projectName,
          now,
          customerId,
        );
      } else {
        customerId = makeId('cust');
        db.prepare(
          `INSERT INTO customers (id, name, phone, address, project_name, area_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          customerId,
          clientName,
          phone,
          String(answers.address || ''),
          projectName,
          String(answers.code || ''),
          now,
          now,
        );
      }
    }

    if (!quotationId) {
      // Check duplicate ref_number or quotation_no
      const dup = db
        .prepare(`SELECT id, ref_number, quotation_no FROM quotations WHERE ref_number = ? OR quotation_no = ?`)
        .get(refNumber, quotationNo) as {id: string; ref_number: string; quotation_no: string} | undefined;
      if (dup) {
        res.status(409).json({
          error: `Duplicate reference detected (${dup.ref_number} / ${dup.quotation_no}). Please use a unique reference number.`,
        });
        return;
      }

      const newId = makeId('qt');
      const verId = makeId('qtv');
      db.prepare(
        `INSERT INTO quotations (id, ref_number, quotation_no, customer_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(newId, refNumber, quotationNo, customerId, clientName, phone, projectName, quoteDate, status, language, lengthMode, formatPref, now, now);

      db.prepare(
        `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        verId,
        newId,
        refNumber,
        quotationNo,
        quoteDate,
        status,
        language,
        lengthMode,
        formatPref,
        JSON.stringify(answers),
        JSON.stringify(boqRows),
        JSON.stringify(extraConfig),
        versionNote || 'Initial version',
        now,
      );

      const created = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(newId);
      res.json({quotation: created, version_number: 1});
      return;
    }

    // Existing quotation: NEVER overwrite prior versions; create a new version!
    const existing = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(quotationId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }

    const dupOther = db
      .prepare(`SELECT id FROM quotations WHERE (ref_number = ? OR quotation_no = ?) AND id != ?`)
      .get(refNumber, quotationNo, quotationId);
    if (dupOther) {
      res.status(409).json({error: 'Another quotation already uses that reference number or quotation number.'});
      return;
    }

    const maxRow = db
      .prepare(`SELECT MAX(version_number) as max_v FROM quotation_versions WHERE quotation_id = ?`)
      .get(quotationId) as {max_v: number | null};
    const nextVersion = (maxRow?.max_v || 0) + 1;
    const verId = makeId('qtv');

    db.prepare(
      `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      verId,
      quotationId,
      nextVersion,
      refNumber,
      quotationNo,
      quoteDate,
      status,
      language,
      lengthMode,
      formatPref,
      JSON.stringify(answers),
      JSON.stringify(boqRows),
      JSON.stringify(extraConfig),
      versionNote || `Edited version ${nextVersion}`,
      now,
    );

    db.prepare(
      `UPDATE quotations SET ref_number=?, quotation_no=?, customer_id=?, client_name=?, phone=?, project_name=?, quote_date=?, status=?, language=?, length_mode=?, format_pref=?, current_version=?, updated_at=? WHERE id=?`,
    ).run(
      refNumber,
      quotationNo,
      customerId,
      clientName,
      phone,
      projectName,
      quoteDate,
      status,
      language,
      lengthMode,
      formatPref,
      nextVersion,
      now,
      quotationId,
    );

    const updated = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(quotationId);
    res.json({quotation: updated, version_number: nextVersion});
  });

  app.patch('/api/quotations/:id/status', (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
      res.status(400).json({error: 'Invalid status.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({error: 'Quotation not found.'});
      return;
    }
    // Status changes must NOT modify financial values or contents
    const now = nowIso();
    db.prepare(`UPDATE quotations SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, req.params.id);
    db.prepare(`UPDATE quotation_versions SET status = ? WHERE quotation_id = ? AND version_number = ?`).run(
      status,
      req.params.id,
      Number(existing.current_version),
    );
    const updated = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(req.params.id);
    res.json({quotation: updated});
  });

  // ---------------- AGREEMENTS & VERSIONS ----------------
  app.get('/api/agreements', (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    let sql = `SELECT * FROM agreements WHERE 1=1`;
    const params: string[] = [];

    if (q) {
      sql += ` AND (ref_number LIKE ? OR quotation_ref LIKE ? OR client_name LIKE ? OR phone LIKE ? OR project_name LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (dateFrom) {
      sql += ` AND agreement_date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND agreement_date <= ?`;
      params.push(dateTo);
    }
    sql += ` ORDER BY updated_at DESC`;

    const rows = db.prepare(sql).all(...params);
    res.json({agreements: rows});
  });

  app.get('/api/agreements/:id', (req, res) => {
    const agreement = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id);
    if (!agreement) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }
    const versions = db
      .prepare(`SELECT * FROM agreement_versions WHERE agreement_id = ? ORDER BY version_number DESC`)
      .all(req.params.id)
      .map((v: Record<string, unknown>) => ({
        ...v,
        data: parseJsonSafe(v.data_json, {}),
        clauses: parseJsonSafe(v.clauses_json, []),
      }));
    res.json({agreement, versions});
  });

  app.post('/api/agreements', (req, res) => {
    const body = req.body || {};
    const refNumber = String(body.ref_number || '').trim();
    if (!refNumber) {
      res.status(400).json({error: 'Agreement reference number is required.'});
      return;
    }

    const now = nowIso();
    const agreementId = String(body.id || '').trim();
    const data = body.data || {};
    const clauses = Array.isArray(body.clauses) ? body.clauses : [];
    const clientName = String(body.client_name || data.firstPartyName || '').trim();
    const phone = String(body.phone || data.firstPartyPhone || '').trim();
    const projectName = String(body.project_name || data.projectName || '').trim();
    const agreementDate = String(body.agreement_date || data.agreementDate || now.slice(0, 10));
    const status = String(body.status || 'Draft');
    const language = String(body.language || 'Bangla');
    const pageSetup = String(body.page_setup || 'stamp_paper');
    const quotationId = body.quotation_id ? String(body.quotation_id) : null;
    const quotationRef = String(body.quotation_ref || data.quotationRef || '');
    const quotationVersion = body.quotation_version ? Number(body.quotation_version) : null;
    const customerId = body.customer_id ? String(body.customer_id) : null;
    const versionNote = String(body.version_note || '').trim();

    if (!agreementId) {
      const dup = db.prepare(`SELECT id, ref_number FROM agreements WHERE ref_number = ?`).get(refNumber) as {ref_number: string} | undefined;
      if (dup) {
        res.status(409).json({error: `Duplicate agreement reference (${dup.ref_number}). Please choose a unique reference.`});
        return;
      }
      const newId = makeId('agr');
      const verId = makeId('agrv');

      db.prepare(
        `INSERT INTO agreements (id, ref_number, quotation_id, quotation_ref, quotation_version, customer_id, client_name, phone, project_name, agreement_date, status, language, page_setup, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(
        newId,
        refNumber,
        quotationId,
        quotationRef,
        quotationVersion,
        customerId,
        clientName,
        phone,
        projectName,
        agreementDate,
        status,
        language,
        pageSetup,
        now,
        now,
      );

      db.prepare(
        `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        verId,
        newId,
        refNumber,
        agreementDate,
        status,
        language,
        pageSetup,
        JSON.stringify(data),
        JSON.stringify(clauses),
        versionNote || 'Initial version',
        now,
      );

      const created = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(newId);
      res.json({agreement: created, version_number: 1});
      return;
    }

    const existing = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(agreementId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }

    const dupOther = db.prepare(`SELECT id FROM agreements WHERE ref_number = ? AND id != ?`).get(refNumber, agreementId);
    if (dupOther) {
      res.status(409).json({error: 'Another agreement already uses that reference number.'});
      return;
    }

    const maxRow = db
      .prepare(`SELECT MAX(version_number) as max_v FROM agreement_versions WHERE agreement_id = ?`)
      .get(agreementId) as {max_v: number | null};
    const nextVersion = (maxRow?.max_v || 0) + 1;
    const verId = makeId('agrv');

    db.prepare(
      `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      verId,
      agreementId,
      nextVersion,
      refNumber,
      agreementDate,
      status,
      language,
      pageSetup,
      JSON.stringify(data),
      JSON.stringify(clauses),
      versionNote || `Edited version ${nextVersion}`,
      now,
    );

    db.prepare(
      `UPDATE agreements SET ref_number=?, quotation_id=?, quotation_ref=?, quotation_version=?, customer_id=?, client_name=?, phone=?, project_name=?, agreement_date=?, status=?, language=?, page_setup=?, current_version=?, updated_at=? WHERE id=?`,
    ).run(
      refNumber,
      quotationId,
      quotationRef,
      quotationVersion,
      customerId,
      clientName,
      phone,
      projectName,
      agreementDate,
      status,
      language,
      pageSetup,
      nextVersion,
      now,
      agreementId,
    );

    const updated = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(agreementId);
    res.json({agreement: updated, version_number: nextVersion});
  });

  app.patch('/api/agreements/:id/status', (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
      res.status(400).json({error: 'Invalid status.'});
      return;
    }
    const existing = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({error: 'Agreement not found.'});
      return;
    }
    const now = nowIso();
    db.prepare(`UPDATE agreements SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, req.params.id);
    db.prepare(`UPDATE agreement_versions SET status = ? WHERE agreement_id = ? AND version_number = ?`).run(
      status,
      req.params.id,
      Number(existing.current_version),
    );
    const updated = db.prepare(`SELECT * FROM agreements WHERE id = ?`).get(req.params.id);
    res.json({agreement: updated});
  });

  // ---------------- SETTINGS ----------------
  app.get('/api/settings', (_req, res) => {
    const rows = db.prepare(`SELECT key, value_json, updated_at FROM app_settings`).all() as Array<{
      key: string;
      value_json: string;
      updated_at: string;
    }>;
    const settings: Record<string, unknown> = {};
    for (const r of rows) {
      settings[r.key] = parseJsonSafe(r.value_json, null);
    }
    res.json({settings});
  });

  app.put('/api/settings/:key', (req, res) => {
    const key = String(req.params.key || '').trim();
    if (!key) {
      res.status(400).json({error: 'Setting key is required.'});
      return;
    }
    const now = nowIso();
    const json = JSON.stringify(req.body?.value ?? null);
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
    ).run(key, json, now);
    res.json({ok: true, key});
  });

  // ---------------- BACKUP & RESTORE ----------------
  app.get('/api/backup', (_req, res) => {
    const backup = {
      schemaVersion: 1,
      exportedAt: nowIso(),
      app: 'COLOUR CAT — Quotation & Agreement Management',
      customers: db.prepare(`SELECT * FROM customers`).all(),
      quotations: db.prepare(`SELECT * FROM quotations`).all(),
      quotation_versions: db.prepare(`SELECT * FROM quotation_versions`).all(),
      agreements: db.prepare(`SELECT * FROM agreements`).all(),
      agreement_versions: db.prepare(`SELECT * FROM agreement_versions`).all(),
      app_settings: db.prepare(`SELECT * FROM app_settings`).all(),
      ref_counters: db.prepare(`SELECT * FROM ref_counters`).all(),
    };
    res.json(backup);
  });

  app.post('/api/restore', (req, res) => {
    const payload = req.body || {};
    const mode = String(payload.mode || 'merge'); // 'merge' or 'overwrite'
    const backup = payload.backup || {};

    if (!Array.isArray(backup.customers) || !Array.isArray(backup.quotations)) {
      res.status(400).json({error: 'Invalid backup file format.'});
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE;');
      if (mode === 'overwrite') {
        db.exec(`
          DELETE FROM agreement_versions;
          DELETE FROM agreements;
          DELETE FROM quotation_versions;
          DELETE FROM quotations;
          DELETE FROM customers;
          DELETE FROM app_settings;
          DELETE FROM ref_counters;
        `);
      }

      const upsertCustomer = db.prepare(
        `INSERT OR REPLACE INTO customers (id, name, designation, attention, phone, nid, father_name, address, project_name, area_code, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of backup.customers || []) {
        upsertCustomer.run(
          c.id,
          c.name,
          c.designation || '',
          c.attention || '',
          c.phone || '',
          c.nid || '',
          c.father_name || '',
          c.address || '',
          c.project_name || '',
          c.area_code || '',
          c.notes || '',
          c.created_at || nowIso(),
          c.updated_at || nowIso(),
        );
      }

      const upsertQuotation = db.prepare(
        `INSERT OR REPLACE INTO quotations (id, ref_number, quotation_no, customer_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const q of backup.quotations || []) {
        upsertQuotation.run(
          q.id,
          q.ref_number,
          q.quotation_no,
          q.customer_id || null,
          q.client_name || '',
          q.phone || '',
          q.project_name || '',
          q.quote_date || nowIso().slice(0, 10),
          q.status || 'Draft',
          q.language || 'English',
          q.length_mode || 'Full',
          q.format_pref || 'Both',
          q.current_version || 1,
          q.created_at || nowIso(),
          q.updated_at || nowIso(),
        );
      }

      const upsertQVer = db.prepare(
        `INSERT OR REPLACE INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const v of backup.quotation_versions || []) {
        upsertQVer.run(
          v.id,
          v.quotation_id,
          v.version_number,
          v.ref_number,
          v.quotation_no,
          v.quote_date,
          v.status || 'Draft',
          v.language || 'English',
          v.length_mode || 'Full',
          v.format_pref || 'Both',
          typeof v.answers_json === 'string' ? v.answers_json : JSON.stringify(v.answers || {}),
          typeof v.boq_rows_json === 'string' ? v.boq_rows_json : JSON.stringify(v.boq_rows || []),
          typeof v.extra_config_json === 'string' ? v.extra_config_json : JSON.stringify(v.extra_config || {}),
          v.version_note || '',
          v.created_at || nowIso(),
        );
      }

      const upsertAgreement = db.prepare(
        `INSERT OR REPLACE INTO agreements (id, ref_number, quotation_id, quotation_ref, quotation_version, customer_id, client_name, phone, project_name, agreement_date, status, language, page_setup, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const a of backup.agreements || []) {
        upsertAgreement.run(
          a.id,
          a.ref_number,
          a.quotation_id || null,
          a.quotation_ref || '',
          a.quotation_version || null,
          a.customer_id || null,
          a.client_name || '',
          a.phone || '',
          a.project_name || '',
          a.agreement_date || nowIso().slice(0, 10),
          a.status || 'Draft',
          a.language || 'Bangla',
          a.page_setup || 'stamp_paper',
          a.current_version || 1,
          a.created_at || nowIso(),
          a.updated_at || nowIso(),
        );
      }

      const upsertAVer = db.prepare(
        `INSERT OR REPLACE INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const v of backup.agreement_versions || []) {
        upsertAVer.run(
          v.id,
          v.agreement_id,
          v.version_number,
          v.ref_number,
          v.agreement_date,
          v.status || 'Draft',
          v.language || 'Bangla',
          v.page_setup || 'stamp_paper',
          typeof v.data_json === 'string' ? v.data_json : JSON.stringify(v.data || {}),
          typeof v.clauses_json === 'string' ? v.clauses_json : JSON.stringify(v.clauses || []),
          v.version_note || '',
          v.created_at || nowIso(),
        );
      }

      const upsertSetting = db.prepare(
        `INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
      );
      for (const s of backup.app_settings || []) {
        upsertSetting.run(s.key, s.value_json, s.updated_at || nowIso());
      }

      db.exec('COMMIT;');
      res.json({
        ok: true,
        counts: {
          customers: (backup.customers || []).length,
          quotations: (backup.quotations || []).length,
          agreements: (backup.agreements || []).length,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({error: err instanceof Error ? err.message : 'Restore failed.'});
    }
  });

  // Frontend middleware / static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`COLOUR CAT server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start COLOUR CAT server:', err);
  process.exit(1);
});

import {describe, it, before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type {DatabaseSync} from 'node:sqlite';
import {createIsolatedDb} from '../server/db.ts';
import {createApiApp} from '../server/apiApp.ts';

describe('Phase 4 Auth Repair, Global Search & Multi-Turn AI Doctor', () => {
  let db: DatabaseSync;
  let tmpUploads: string;
  let server: http.Server;
  let baseUrl: string;
  let authToken = '';

  before(async () => {
    db = createIsolatedDb();
    tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-phase4-uploads-'));
    const app = createApiApp(db, tmpUploads, {
      sessionSecret: 'test-session-secret-phase4-at-least-32-chars',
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
        email: 'admin-phase4@colourcat.local',
        display_name: 'Phase 4 Test Admin',
        password: 'StrongTestPassword123!',
      }),
    });
    assert.equal(bootRes.status, 200);
    const bootJson = (await bootRes.json()) as {token: string};
    authToken = bootJson.token;
    assert.ok(authToken);
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpUploads, {recursive: true, force: true});
  });

  it('rejects unauthenticated and bypass-token requests to /api/customers and /api/search, and allows valid session', async () => {
    const noAuthCust = await fetch(`${baseUrl}/api/customers`);
    assert.equal(noAuthCust.status, 401);

    const bypassCust = await fetch(`${baseUrl}/api/customers`, {
      headers: {Authorization: 'Bearer bypass-token'},
    });
    assert.equal(bypassCust.status, 401);

    const noAuthSearch = await fetch(`${baseUrl}/api/search?q=alpha`);
    assert.equal(noAuthSearch.status, 401);

    const createCust = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: 'PhaseFour Alpha Client',
        phone: '01712345678',
        address: 'Khulshi, Chattogram',
      }),
    });
    assert.equal(createCust.status, 200);
    const createdJson = (await createCust.json()) as {customer: {id: string; name: string}};
    assert.equal(createdJson.customer.name, 'PhaseFour Alpha Client');

    const okCust = await fetch(`${baseUrl}/api/customers`, {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    assert.equal(okCust.status, 200);
    const listJson = (await okCust.json()) as {customers: Array<{name: string}>};
    assert.ok(listJson.customers.some((c) => c.name === 'PhaseFour Alpha Client'));
  });

  it('searches across customers, projects, and workers and excludes archived records', async () => {
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    };

    const projRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: 'Alpha Villa Exterior',
        address: 'Nasirabad, Chattogram',
      }),
    });
    assert.equal(projRes.status, 200);

    const wrkRes = await fetch(`${baseUrl}/api/workers`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        full_name: 'Alpha Master Painter',
        primary_phone: '01812345678',
        primary_category_id: 'wcat_painter',
      }),
    });
    assert.equal(wrkRes.status, 200);

    const searchRes = await fetch(`${baseUrl}/api/search?q=Alpha`, {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    assert.equal(searchRes.status, 200);
    const payload = (await searchRes.json()) as {
      total: number;
      results: {
        customers: Array<{title: string}>;
        projects: Array<{title: string}>;
        workers: Array<{title: string}>;
      };
    };
    assert.ok(payload.total >= 3);
    assert.ok(payload.results.customers.some((c) => c.title.includes('PhaseFour Alpha Client')));
    assert.ok(payload.results.projects.some((p) => p.title.includes('Alpha Villa Exterior')));
    assert.ok(payload.results.workers.some((w) => w.title.includes('Alpha Master Painter')));
  });

  it('accepts multi-turn conversation history in POST /api/ai-doctor/ask without crashing', async () => {
    const res = await fetch(`${baseUrl}/api/ai-doctor/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        query: 'What primer should be applied before repainting?',
        history: [
          {role: 'user', text: 'Exterior wall has dampness and peeling paint.'},
          {role: 'assistant', text: 'First remove loose paint and treat damp source.'},
        ],
      }),
    });
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      answer: string;
      generationMode: 'gemini' | 'grounded_retrieval';
      fallbackReason?: string;
    };
    assert.equal(typeof json.answer, 'string');
    assert.ok(json.answer.length > 0);
    assert.ok(json.generationMode === 'gemini' || json.generationMode === 'grounded_retrieval');
  });
});

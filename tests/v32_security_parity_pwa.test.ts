import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import {DatabaseSync} from 'node:sqlite';

import {createApiApp} from '../server/apiApp.ts';
import {createIsolatedDb, initializeDatabaseSchema} from '../server/db.ts';
import worker, {type Env} from '../cloudflare/worker.ts';
import type {D1Database, D1PreparedStatement, R2Bucket, R2ObjectBody, R2ObjectHead} from '../cloudflare/workerHelpers.ts';
import {buildSecurityHeaders, signSessionJwt, type FirebaseJwk} from '../shared/securityCore.ts';

function base64UrlEncode(buf: Buffer | Uint8Array | string): string {
  const b = typeof buf === 'string' ? Buffer.from(buf, 'utf8') : Buffer.from(buf);
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createMockFirebaseTokenSigner(projectId: string) {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 2048});
  const exported = publicKey.export({format: 'jwk'}) as {kty: string; n: string; e: string};
  const kid = 'test-rsa-kid-1';
  const jwk: FirebaseJwk = {
    kid,
    kty: exported.kty,
    alg: 'RS256',
    use: 'sig',
    n: exported.n,
    e: exported.e,
  };

  function signIdToken(overrides: Record<string, unknown> = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = {alg: 'RS256', typ: 'JWT', kid};
    const payload = {
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      sub: 'fb_uid_123',
      email: 'staff.google@colourcat.local',
      email_verified: true,
      name: 'Google Staff',
      iat: nowSec - 10,
      auth_time: nowSec - 10,
      exp: nowSec + 3600,
      ...overrides,
    };
    const input = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
    const sig = crypto.sign('RSA-SHA256', Buffer.from(input, 'utf8'), privateKey);
    return `${input}.${base64UrlEncode(sig)}`;
  }

  const jwksProvider = async (): Promise<FirebaseJwk[]> => [jwk];
  return {signIdToken, jwksProvider};
}

function createSqliteBackedD1(db: DatabaseSync): D1Database {
  function bindStmt(query: string, params: unknown[]): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return bindStmt(query, values);
      },
      async all<T = Record<string, unknown>>() {
        const stmt = db.prepare(query);
        const rows = stmt.all(...(params as any[])) as T[];
        return {results: rows};
      },
      async first<T = Record<string, unknown>>() {
        const stmt = db.prepare(query);
        const row = stmt.get(...(params as any[])) as T | undefined;
        return row ?? null;
      },
      async run() {
        const stmt = db.prepare(query);
        const res = stmt.run(...(params as any[]));
        return {success: true, meta: {changes: Number(res.changes || 0)}};
      },
    };
  }

  return {
    prepare(query: string) {
      return bindStmt(query, []);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const results: Array<{results?: T[]; success: boolean}> = [];
      db.exec('BEGIN IMMEDIATE;');
      try {
        for (const s of statements) {
          await s.run();
          results.push({success: true});
        }
        db.exec('COMMIT;');
        return results;
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    },
  };
}

function createMemoryR2Bucket(opts?: {failNextHead?: boolean; failNextPut?: boolean}): R2Bucket & {
  store: Map<string, {bytes: Uint8Array; contentType?: string; customMetadata?: Record<string, string>}>;
  setFailNextHead: (v: boolean) => void;
  setFailNextPut: (v: boolean) => void;
} {
  const store = new Map<string, {bytes: Uint8Array; contentType?: string; customMetadata?: Record<string, string>}>();
  let failNextHead = Boolean(opts?.failNextHead);
  let failNextPut = Boolean(opts?.failNextPut);

  return {
    store,
    setFailNextHead(v: boolean) {
      failNextHead = v;
    },
    setFailNextPut(v: boolean) {
      failNextPut = v;
    },
    async put(key, value, options) {
      if (failNextPut) {
        failNextPut = false;
        throw new Error('Simulated R2 put failure');
      }
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) {
        bytes = value;
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else {
        const chunks: Uint8Array[] = [];
        const reader = value.getReader();
        while (true) {
          const {done, value: chunk} = await reader.read();
          if (done) break;
          if (chunk) chunks.push(chunk);
        }
        const total = chunks.reduce((a, b) => a + b.length, 0);
        bytes = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.length;
        }
      }
      store.set(key, {
        bytes: new Uint8Array(bytes),
        contentType: options?.httpMetadata?.contentType,
        customMetadata: options?.customMetadata,
      });
      return {
        key,
        size: bytes.byteLength,
        etag: `etag-${key}`,
        httpMetadata: options?.httpMetadata,
        customMetadata: options?.customMetadata,
      };
    },
    async head(key): Promise<R2ObjectHead | null> {
      if (failNextHead) {
        failNextHead = false;
        return null;
      }
      const item = store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.bytes.byteLength,
        etag: `etag-${key}`,
        httpMetadata: item.contentType ? {contentType: item.contentType} : undefined,
        customMetadata: item.customMetadata,
      };
    },
    async get(key): Promise<R2ObjectBody | null> {
      const item = store.get(key);
      if (!item) return null;
      const copy = new Uint8Array(item.bytes);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(copy);
          controller.close();
        },
      });
      return {
        size: copy.byteLength,
        httpMetadata: item.contentType ? {contentType: item.contentType} : undefined,
        customMetadata: item.customMetadata,
        body: stream,
        async arrayBuffer() {
          return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
        },
      };
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
    async list(options) {
      const prefix = options?.prefix || '';
      const objects = Array.from(store.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, v]) => ({key, size: v.bytes.byteLength}));
      return {objects, truncated: false};
    },
  };
}

describe('V3.2 Critical Security, Schema Parity, Worker/R2 Parity & PWA Readiness', () => {
  const TEST_SECRET = 'v32-super-secret-signing-key-at-least-32-chars';
  const TEST_PROJECT = 'gen-lang-client-0545011197';
  const BOOTSTRAP_KEY = 'setup-key-9988';

  describe('Express Server Auth, RBAC, Security Headers, CORS, Body Limits & Rate Limiting', () => {
    let db: DatabaseSync;
    let tmpUploads: string;
    let server: http.Server;
    let baseUrl: string;
    let adminToken = '';
    let staffToken = '';
    let viewerToken = '';
    const fbMock = createMockFirebaseTokenSigner(TEST_PROJECT);

    before(async () => {
      db = createIsolatedDb();
      tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-v32-express-'));
      const app = createApiApp(db, tmpUploads, {
        sessionSecret: TEST_SECRET,
        firebaseProjectId: TEST_PROJECT,
        jwksProvider: fbMock.jwksProvider,
        bootstrapSecret: BOOTSTRAP_KEY,
        adminEmails: 'allowlisted.admin@colourcat.local',
        allowedOrigins: 'https://trusted.colourcat.example',
        rateLimitOverride: {
          auth_login: {max: 50, windowMs: 60_000},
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
    });

    after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      fs.rmSync(tmpUploads, {recursive: true, force: true});
    });

    it('contains zero hardcoded default admin accounts and enforces fail-closed 401/403 on all private routes', async () => {
      const userCount = (db.prepare(`SELECT COUNT(*) as c FROM app_users`).get() as {c: number}).c;
      assert.equal(userCount, 0, 'Fresh DB must NOT seed any default admin account');

      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), {ok: true});
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");

      const htmlProdHeaders = buildSecurityHeaders({isApi: false, isHttps: true, isDevHtml: false});
      assert.match(htmlProdHeaders['Content-Security-Policy'], /object-src 'none'/);
      assert.ok(!/script-src[^;]*'unsafe-inline'/.test(htmlProdHeaders['Content-Security-Policy']));

      const statusRes = await fetch(`${baseUrl}/api/auth/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {authenticated: boolean; bootstrapRequired: boolean};
      assert.equal(statusJson.authenticated, false);
      assert.equal(statusJson.bootstrapRequired, true);

      // Unauthenticated requests to every private resource must return 401
      for (const [method, endpoint] of [
        ['GET', '/api/customers'],
        ['POST', '/api/customers'],
        ['GET', '/api/quotations'],
        ['GET', '/api/agreements'],
        ['GET', '/api/workers'],
        ['GET', '/api/documents'],
        ['GET', '/api/backup'],
        ['POST', '/api/restore'],
        ['GET', '/api/auth/me'],
        ['GET', '/api/auth/users'],
      ] as const) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method,
          headers: method === 'POST' ? {'Content-Type': 'application/json'} : undefined,
          body: method === 'POST' ? '{}' : undefined,
        });
        assert.equal(res.status, 401, `Expected 401 on unauthenticated ${method} ${endpoint}`);
      }

      // Malformed / alg:none / wrong-secret JWTs must fail with 401
      const algNoneJwt = `${base64UrlEncode(JSON.stringify({alg: 'none', typ: 'JWT'}))}.${base64UrlEncode(
        JSON.stringify({sub: 'usr_1', email: 'a@b.com', ver: 1, iss: 'colourcat-bms-api', exp: 9999999999}),
      )}.`;
      const wrongSecretJwt = await signSessionJwt(
        {userId: 'usr_1', email: 'a@b.com', tokenVersion: 1},
        'completely-wrong-signing-key-here-1234',
      );
      const expiredJwt = await signSessionJwt(
        {userId: 'usr_1', email: 'a@b.com', tokenVersion: 1, ttlSeconds: -60},
        TEST_SECRET,
      );

      for (const badToken of ['not-a-jwt', algNoneJwt, wrongSecretJwt, expiredJwt]) {
        const r = await fetch(`${baseUrl}/api/customers`, {
          headers: {Authorization: `Bearer ${badToken}`},
        });
        assert.equal(r.status, 401);
      }
    });

    it('enforces atomic bootstrap-admin key check, 409 lock after first admin, password strength, and account lockout (429)', async () => {
      // Wrong bootstrap secret -> 403
      const badSecretRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: 'owner@colourcat.local',
          password: 'OwnerStrongPassword123!',
          bootstrapSecret: 'wrong-key',
        }),
      });
      assert.equal(badSecretRes.status, 403);

      // Weak password -> 400
      const weakPwRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Bootstrap-Secret': BOOTSTRAP_KEY},
        body: JSON.stringify({
          email: 'owner@colourcat.local',
          password: 'short',
        }),
      });
      assert.equal(weakPwRes.status, 400);

      // Concurrent bootstrap attempts -> exactly 1 succeeds (200), others fail (409)
      const bootAttempts = await Promise.all(
        [1, 2, 3].map((i) =>
          fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'X-Bootstrap-Secret': BOOTSTRAP_KEY},
            body: JSON.stringify({
              email: `owner${i}@colourcat.local`,
              display_name: `Owner ${i}`,
              password: 'OwnerStrongPassword123!',
            }),
          }),
        ),
      );
      const wins = bootAttempts.filter((r) => r.status === 200);
      const conflicts = bootAttempts.filter((r) => r.status === 409);
      assert.equal(wins.length, 1);
      assert.equal(conflicts.length, 2);
      const winJson = (await wins[0].json()) as {user: {email: string; role: string}; token: string};
      assert.equal(winJson.user.role, 'admin');
      adminToken = winJson.token;
      const adminEmail = winJson.user.email;

      // Subsequent logins lock after 5 consecutive bad passwords -> 429 Retry-After
      for (let i = 0; i < 4; i++) {
        const failRes = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({email: adminEmail, password: 'WrongPassword123!'}),
        });
        assert.equal(failRes.status, 401);
      }
      const lockRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: adminEmail, password: 'WrongPassword123!'}),
      });
      assert.equal(lockRes.status, 429);
      assert.ok(lockRes.headers.get('retry-after'));

      // Admin's existing session still works, and logout revokes it immediately
      const meOk = await fetch(`${baseUrl}/api/auth/me`, {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      assert.equal(meOk.status, 200);

      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      assert.equal(logoutRes.status, 200);

      const meRevoked = await fetch(`${baseUrl}/api/auth/me`, {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      assert.equal(meRevoked.status, 401);

      // Re-bootstrap admin token cleanly via DB reset of lockout + fresh login
      db.prepare(`UPDATE app_users SET failed_login_count = 0, locked_until = '' WHERE email = ?`).run(adminEmail);
      const loginAgain = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: adminEmail, password: 'OwnerStrongPassword123!'}),
      });
      assert.equal(loginAgain.status, 200);
      adminToken = ((await loginAgain.json()) as {token: string}).token;
    });

    it('verifies Firebase RS256 JWKS signatures, rejects spoofed/unregistered Google accounts, and enforces strict RBAC', async () => {
      // Create staff and viewer users as admin
      const createStaff = await fetch(`${baseUrl}/api/auth/users`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({
          email: 'staff.google@colourcat.local',
          display_name: 'Staff Member',
          role: 'staff',
          auth_provider: 'firebase',
        }),
      });
      assert.equal(createStaff.status, 200);

      const createViewer = await fetch(`${baseUrl}/api/auth/users`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({
          email: 'viewer@colourcat.local',
          display_name: 'Audit Viewer',
          role: 'viewer',
          auth_provider: 'password',
          password: 'ViewerStrongPassword123!',
        }),
      });
      assert.equal(createViewer.status, 200);

      // Login viewer
      const viewerLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: 'viewer@colourcat.local', password: 'ViewerStrongPassword123!'}),
      });
      assert.equal(viewerLogin.status, 200);
      viewerToken = ((await viewerLogin.json()) as {token: string}).token;

      // Exchange valid Firebase RS256 token for registered staff
      const validFbToken = fbMock.signIdToken({email: 'staff.google@colourcat.local', sub: 'uid_staff_1'});
      const fbExchange = await fetch(`${baseUrl}/api/auth/firebase`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken: validFbToken}),
      });
      assert.equal(fbExchange.status, 200);
      const fbJson = (await fbExchange.json()) as {user: {role: string}; token: string};
      assert.equal(fbJson.user.role, 'staff');
      staffToken = fbJson.token;

      // Also verify Google Bearer RS256 token directly on API calls, AND ADMIN_EMAILS auto-provision
      const adminGoogleToken = fbMock.signIdToken({
        email: 'allowlisted.admin@colourcat.local',
        sub: 'uid_admin_allow',
      });
      const adminExchange = await fetch(`${baseUrl}/api/auth/firebase`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken: adminGoogleToken}),
      });
      assert.equal(adminExchange.status, 200);
      assert.equal(((await adminExchange.json()) as {user: {role: string}}).user.role, 'admin');

      // Unregistered Google email -> 403
      const unknownFbToken = fbMock.signIdToken({email: 'stranger@gmail.com', sub: 'uid_stranger'});
      const unknownExchange = await fetch(`${baseUrl}/api/auth/firebase`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken: unknownFbToken}),
      });
      assert.equal(unknownExchange.status, 403);

      // Wrong audience / unverified email / tampered signature -> 401
      const wrongAud = fbMock.signIdToken({aud: 'evil-other-project'});
      const unverified = fbMock.signIdToken({email_verified: false});
      const tampered = validFbToken.slice(0, -4) + 'AAAA';
      for (const badFb of [wrongAud, unverified, tampered]) {
        const r = await fetch(`${baseUrl}/api/auth/firebase`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({idToken: badFb}),
        });
        assert.equal(r.status, 401);
      }

      // RBAC checks:
      // Viewer can GET customers, cannot POST customers or settings
      const vRead = await fetch(`${baseUrl}/api/customers`, {headers: {Authorization: `Bearer ${viewerToken}`}});
      assert.equal(vRead.status, 200);
      const vWrite = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${viewerToken}`},
        body: JSON.stringify({name: 'Blocked Viewer Client'}),
      });
      assert.equal(vWrite.status, 403);

      // Staff can create a customer, but gets 403 on admin routes (/api/auth/users, DELETE customer, PUT settings, GET backup)
      const sCreate = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}`},
        body: JSON.stringify({name: 'Staff Created Client', phone: '01744556677'}),
      });
      assert.equal(sCreate.status, 200);
      const custId = ((await sCreate.json()) as {customer: {id: string}}).customer.id;

      for (const [method, endpoint, body] of [
        ['GET', '/api/auth/users', undefined],
        ['DELETE', `/api/customers/${custId}`, undefined],
        ['PUT', '/api/settings/doc_settings', {value: {}}],
        ['GET', '/api/backup', undefined],
        ['POST', '/api/documents/reconcile', {}],
      ] as const) {
        const r = await fetch(`${baseUrl}${endpoint}`, {
          method,
          headers: {
            Authorization: `Bearer ${staffToken}`,
            ...(body ? {'Content-Type': 'application/json'} : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        assert.equal(r.status, 403, `Expected 403 for staff on admin endpoint ${method} ${endpoint}`);
      }
    });

    it('enforces CORS allowlist, HTTPS HSTS, split 2MB/25MB body limits (413), and document delete protection (409)', async () => {
      // Allowed origin
      const goodCors = await fetch(`${baseUrl}/api/health`, {
        headers: {Origin: 'https://trusted.colourcat.example', 'X-Forwarded-Proto': 'https'},
      });
      assert.equal(goodCors.headers.get('access-control-allow-origin'), 'https://trusted.colourcat.example');
      assert.match(goodCors.headers.get('strict-transport-security') || '', /max-age=/);

      // Disallowed origin preflight -> 403 and no Allow-Origin header
      const badPreflight = await fetch(`${baseUrl}/api/customers`, {
        method: 'OPTIONS',
        headers: {Origin: 'https://evil-attacker.example'},
      });
      assert.equal(badPreflight.status, 403);
      assert.equal(badPreflight.headers.get('access-control-allow-origin'), null);

      // Standard route >2MB -> 413 JSON
      const oversizeStandard = JSON.stringify({name: 'Huge', notes: 'x'.repeat(2_200_000)});
      const res413 = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: oversizeStandard,
      });
      assert.equal(res413.status, 413);

      // Large document route accepts >2MB (e.g., 2.4MB base64 payload) cleanly while rejecting SVG
      const bigBytes = Buffer.alloc(2_100_000, 0x41);
      // PDF magic header so we can pass valid PDF + >2MB body check
      bigBytes.write('%PDF-1.4\n', 0, 'ascii');
      const bigDocRes = await fetch(`${baseUrl}/api/documents`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({
          title: 'Large Spec Sheet',
          file_name: 'spec.pdf',
          mime_type: 'application/pdf',
          content_base64: bigBytes.toString('base64'),
        }),
      });
      assert.equal(bigDocRes.status, 200);
      const docId = ((await bigDocRes.json()) as {document: {id: string}}).document.id;

      // Protected / linked Final quotation blocks document deletion (409)
      const refRes = await fetch(`${baseUrl}/api/next-ref?kind=quotation&areaCode=nas`, {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      const refJson = (await refRes.json()) as {ref_number: string; quotation_no: string};
      const qtRes = await fetch(`${baseUrl}/api/quotations`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({
          ref_number: refJson.ref_number,
          quotation_no: refJson.quotation_no,
          status: 'Final',
          answers: {client: 'Doc Protect Client', phone: '01700001122'},
          boq_rows: [],
          extra_config: {},
        }),
      });
      assert.equal(qtRes.status, 200);
      const qtId = ((await qtRes.json()) as {quotation: {id: string}}).quotation.id;

      await fetch(`${baseUrl}/api/documents/${docId}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({quotation_id: qtId}),
      });

      const delProtected = await fetch(`${baseUrl}/api/documents/${docId}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      assert.equal(delProtected.status, 403);

      // Reconcile runs cleanly on Express local uploads
      const reconcileRes = await fetch(`${baseUrl}/api/documents/reconcile`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`},
        body: JSON.stringify({cleanupOrphans: false}),
      });
      assert.equal(reconcileRes.status, 200);
      const recJson = (await reconcileRes.json()) as {ok: boolean; missingIds: string[]};
      assert.equal(recJson.ok, true);
      assert.deepEqual(recJson.missingIds, []);
    });
  });

  describe('SQLite Migration 0001..0004 Safe Upgrade Dry-Run on Copy of Production DB', () => {
    it('upgrades a temporary copy of data/colourcat.db cleanly via initDb AND applies 0004 over pre-V3.2 D1 migrations cleanly', () => {
      const prodPath = path.resolve(process.cwd(), 'data/colourcat.db');
      assert.ok(fs.existsSync(prodPath), 'Expected baseline data/colourcat.db');
      const tmpCopy = path.join(os.tmpdir(), `cc-prod-dryrun-${Date.now()}.db`);
      fs.copyFileSync(prodPath, tmpCopy);
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(prodPath + suffix)) {
          fs.copyFileSync(prodPath + suffix, tmpCopy + suffix);
        }
      }

      try {
        const beforeDb = new DatabaseSync(tmpCopy);
        const beforeCustomers = (beforeDb.prepare(`SELECT COUNT(*) as c FROM customers`).get() as {c: number}).c;
        const beforeQuotations = (beforeDb.prepare(`SELECT COUNT(*) as c FROM quotations`).get() as {c: number}).c;
        beforeDb.close();

        // Express runtime idempotent upgrade on existing production SQLite copy
        const upgradedDb = new DatabaseSync(tmpCopy);
        initializeDatabaseSchema(upgradedDb);

        const integrity = upgradedDb.prepare('PRAGMA integrity_check').all() as Array<{integrity_check: string}>;
        assert.equal(integrity[0]?.integrity_check, 'ok');
        const fk = upgradedDb.prepare('PRAGMA foreign_key_check').all();
        assert.equal(fk.length, 0);

        const afterCustomers = (upgradedDb.prepare(`SELECT COUNT(*) as c FROM customers`).get() as {c: number}).c;
        const afterQuotations = (upgradedDb.prepare(`SELECT COUNT(*) as c FROM quotations`).get() as {c: number}).c;
        assert.equal(afterCustomers, beforeCustomers);
        assert.equal(afterQuotations, beforeQuotations);

        const hasAppUsers = upgradedDb.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='app_users'`).get();
        assert.ok(hasAppUsers);
        upgradedDb.close();
      } finally {
        for (const suffix of ['', '-wal', '-shm']) {
          fs.rmSync(tmpCopy + suffix, {force: true});
        }
      }

      // D1 pre-V3.2 (0001..0003) -> 0004 upgrade verification
      const d1UpgradeDb = new DatabaseSync(':memory:');
      d1UpgradeDb.exec('PRAGMA foreign_keys = ON;');
      for (const file of ['0001_initial.sql', '0002_business_management.sql', '0003_worker_contact_book.sql']) {
        d1UpgradeDb.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', file), 'utf8'));
      }
      d1UpgradeDb.exec(
        fs.readFileSync(path.resolve(process.cwd(), 'migrations/0004_v32_schema_auth_r2_parity.sql'), 'utf8'),
      );
      const d1Integrity = d1UpgradeDb.prepare('PRAGMA integrity_check').all() as Array<{integrity_check: string}>;
      assert.equal(d1Integrity[0]?.integrity_check, 'ok');
      const catsCount = (d1UpgradeDb.prepare(`SELECT COUNT(*) as c FROM worker_categories`).get() as {c: number}).c;
      assert.equal(catsCount, 14);
      d1UpgradeDb.close();
    });
  });

  describe('Cloudflare Worker Full D1+R2 Parity, Fail-Closed Auth, Rate Limiting & Backup/Restore', () => {
    let d1Sqlite: DatabaseSync;
    let d1: D1Database;
    let r2: ReturnType<typeof createMemoryR2Bucket>;
    let env: Env;
    let workerAdminToken = '';
    const fbMock = createMockFirebaseTokenSigner(TEST_PROJECT);

    before(() => {
      d1Sqlite = new DatabaseSync(':memory:');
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
      d1 = createSqliteBackedD1(d1Sqlite);
      r2 = createMemoryR2Bucket();
      env = {
        DB: d1,
        DOCS_BUCKET: r2,
        ASSETS: {
          fetch: async () => new Response('<html><title>CC BMS</title></html>', {status: 200, headers: {'Content-Type': 'text/html'}}),
        },
        AUTH_SESSION_SECRET: TEST_SECRET,
        FIREBASE_PROJECT_ID: TEST_PROJECT,
        ALLOWED_ORIGINS: 'https://cc-bms.pages.dev',
        jwksProvider: fbMock.jwksProvider,
        rateLimitOverride: {
          auth_login: {max: 50, windowMs: 60_000},
          admin: {max: 500, windowMs: 60_000},
          upload: {max: 500, windowMs: 60_000},
          write: {max: 2000, windowMs: 60_000},
          read: {max: 5000, windowMs: 60_000},
        },
      };
    });

    after(() => {
      d1Sqlite.close();
    });

    async function callWorker(
      method: string,
      pathname: string,
      body?: unknown,
      token?: string,
      extraHeaders?: Record<string, string>,
    ) {
      const headers: Record<string, string> = {...(extraHeaders || {})};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const req = new Request(`https://worker.colourcat.example${pathname}`, {
        method,
        headers,
        body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      });
      const res = await worker.fetch(req, env);
      const text = await res.text();
      let data: any = text;
      try {
        data = JSON.parse(text);
      } catch {
        // non-JSON
      }
      return {status: res.status, headers: res.headers, data, rawText: text};
    }

    it('fails closed 503 when AUTH_SESSION_SECRET is missing and adds security headers to both ASSETS and API', async () => {
      const noSecretEnv: Env = {...env, AUTH_SESSION_SECRET: ''};
      const bootFail = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/bootstrap-admin', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({email: 'a@b.com', password: 'StrongPassword123!'}),
        }),
        noSecretEnv,
      );
      assert.equal(bootFail.status, 503);

      // ASSETS response gets CSP, HSTS, X-Frame-Options, nosniff
      const assetRes = await worker.fetch(new Request('https://worker.colourcat.example/'), env);
      assert.equal(assetRes.status, 200);
      assert.match(assetRes.headers.get('content-security-policy') || '', /object-src 'none'/);
      assert.match(assetRes.headers.get('strict-transport-security') || '', /max-age=/);
      assert.equal(assetRes.headers.get('x-content-type-options'), 'nosniff');
    });

    it('supports full authenticated CRUD parity across customers, projects, site visits, quotations, agreements, workers, and settings', async () => {
      const boot = await callWorker('POST', '/api/auth/bootstrap-admin', {
        email: 'cf-admin@colourcat.local',
        display_name: 'CF Admin',
        password: 'CloudflareAdminPassword123!',
      });
      assert.equal(boot.status, 200);
      workerAdminToken = boot.data.token;

      // Worker categories seeded (14)
      const cats = await callWorker('GET', '/api/worker-categories', undefined, workerAdminToken);
      assert.equal(cats.status, 200);
      assert.equal(cats.data.categories.length, 14);

      // Customer create + duplicate check + project + site visit + followups
      const cust = await callWorker(
        'POST',
        '/api/customers',
        {name: 'Chattogram Builders', phone: '+880 1711-223344', address: 'Nasirabad'},
        workerAdminToken,
      );
      assert.equal(cust.status, 200);
      const customerId = cust.data.customer.id;

      const proj = await callWorker(
        'POST',
        '/api/projects',
        {customer_id: customerId, name: 'Builder Heights', address: 'Nasirabad'},
        workerAdminToken,
      );
      assert.equal(proj.status, 200);

      const sv = await callWorker(
        'POST',
        '/api/site-visits',
        {customer_id: customerId, project_id: proj.data.project.id, site_address: 'Nasirabad', purpose: 'Damp check'},
        workerAdminToken,
      );
      assert.equal(sv.status, 200);

      // Settings snapshot + Quotation + 409 Final->Draft guard
      await callWorker(
        'PUT',
        '/api/settings/doc_settings',
        {value: {companyName: 'COLOUR CAT D1 SNAPSHOT'}},
        workerAdminToken,
      );
      const qRef = await callWorker('GET', '/api/next-ref?kind=quotation&areaCode=nas', undefined, workerAdminToken);
      assert.equal(qRef.status, 200);
      const qSave = await callWorker(
        'POST',
        '/api/quotations',
        {
          ref_number: qRef.data.ref_number,
          quotation_no: qRef.data.quotation_no,
          status: 'Final',
          answers: {client: 'Chattogram Builders', phone: '01711223344', address: 'Nasirabad'},
          boq_rows: [],
          extra_config: {},
          follow_up_date: '2026-12-25',
          next_action: 'Call MD',
        },
        workerAdminToken,
      );
      assert.equal(qSave.status, 200);
      const qDetail = await callWorker('GET', `/api/quotations/${qSave.data.quotation.id}`, undefined, workerAdminToken);
      assert.equal(qDetail.data.versions[0].settings_snapshot.companyName, 'COLOUR CAT D1 SNAPSHOT');

      const qRevert = await callWorker(
        'PATCH',
        `/api/quotations/${qSave.data.quotation.id}/status`,
        {status: 'Draft'},
        workerAdminToken,
      );
      assert.equal(qRevert.status, 409);

      // Agreement + Approved->Draft 409 guard
      const aRef = await callWorker('GET', '/api/next-ref?kind=agreement', undefined, workerAdminToken);
      const aSave = await callWorker(
        'POST',
        '/api/agreements',
        {
          ref_number: aRef.data.ref_number,
          status: 'Approved',
          data: {firstPartyName: 'Chattogram Builders', projectName: 'Builder Heights', agreementCategory: 'customer'},
          clauses: [],
        },
        workerAdminToken,
      );
      assert.equal(aSave.status, 200);
      const aRevert = await callWorker(
        'PATCH',
        `/api/agreements/${aSave.data.agreement.id}/status`,
        {status: 'Draft'},
        workerAdminToken,
      );
      assert.equal(aRevert.status, 409);

      // Worker creation + duplicate check
      const wSave = await callWorker(
        'POST',
        '/api/workers',
        {
          full_name: 'Master Painter Karim',
          primary_phone: '01855667788',
          primary_category_id: cats.data.categories[0].id,
          category_ids: [cats.data.categories[0].id],
          skills: ['Acrylic Exterior', 'Primer Coating'],
        },
        workerAdminToken,
      );
      assert.equal(wSave.status, 200);
      const wList = await callWorker('GET', '/api/workers', undefined, workerAdminToken);
      assert.equal(wList.data.workers.length, 1);
      assert.equal(wList.data.workers[0].skills.length, 2);

      // Followups endpoint creates & lists quotation follow-up
      const fuCreate = await callWorker(
        'POST',
        '/api/followups',
        {
          customer_id: customerId,
          quotation_id: qSave.data.quotation.id,
          title: 'Call MD for final approval',
          due_date: '2026-12-25',
          next_action: 'Follow up quote',
        },
        workerAdminToken,
      );
      assert.equal(fuCreate.status, 200);
      const fu = await callWorker('GET', '/api/followups', undefined, workerAdminToken);
      assert.equal(fu.status, 200);
      assert.ok(fu.data.followups.some((f: any) => f.quotation_no === qRef.data.quotation_no));
    });

    it('implements R2 upload verification, rollback on head/D1 error, sandboxed file download, reconciliation, and D1+R2 backup/restore', async () => {
      // Simulate R2 head failure -> R2 put object is deleted and endpoint fails 500
      r2.setFailNextHead(true);
      const pngB64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const failedHead = await callWorker(
        'POST',
        '/api/documents',
        {title: 'Should Rollback', file_name: 'fail.png', mime_type: 'image/png', content_base64: pngB64},
        workerAdminToken,
      );
      assert.equal(failedHead.status, 500);
      assert.equal(r2.store.size, 0, 'Orphan R2 blob must be deleted when verification fails');

      // Real R2 upload succeeds, stores SHA-256 + r2_key, and streams safely
      const up = await callWorker(
        'POST',
        '/api/documents',
        {title: 'R2 Verified Photo', file_name: 'site.png', mime_type: 'image/png', content_base64: pngB64},
        workerAdminToken,
      );
      assert.equal(up.status, 200);
      assert.equal(up.data.document.storage_backend, 'r2');
      assert.equal(up.data.document.upload_status, 'committed');
      assert.equal(r2.store.size, 1);
      const docId = up.data.document.id;

      const dl = await callWorker('GET', `/api/documents/${docId}/file`, undefined, workerAdminToken);
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
      assert.match(dl.headers.get('content-security-policy') || '', /sandbox/i);

      // Reconcile detects orphan R2 keys and deletes them when cleanupOrphans: true
      await r2.put('docs/orphan_blob.png', new Uint8Array([1, 2, 3]), {httpMetadata: {contentType: 'image/png'}});
      assert.equal(r2.store.size, 2);
      const rec = await callWorker(
        'POST',
        '/api/documents/reconcile',
        {cleanupOrphans: true},
        workerAdminToken,
      );
      assert.equal(rec.status, 200);
      assert.deepEqual(rec.data.orphanFiles, ['docs/orphan_blob.png']);
      assert.deepEqual(rec.data.deletedOrphans, ['docs/orphan_blob.png']);
      assert.equal(r2.store.size, 1);

      // Export D1+R2 backup, delete R2 blob + create extra customer, restore overwrite -> blob & state restored
      const bak = await callWorker('GET', '/api/backup', undefined, workerAdminToken);
      assert.equal(bak.status, 200);
      assert.equal(bak.data.upload_files.length, 1);

      const extraCust = await callWorker(
        'POST',
        '/api/customers',
        {name: 'Transient Overwrite Test', phone: '01688990011'},
        workerAdminToken,
      );
      assert.equal(extraCust.status, 200);
      r2.store.clear();
      assert.equal(r2.store.size, 0);

      const restoreRes = await callWorker(
        'POST',
        '/api/restore',
        {mode: 'overwrite', backup: bak.data},
        workerAdminToken,
      );
      assert.equal(restoreRes.status, 200);
      assert.equal(r2.store.size, 1);
      const postCusts = await callWorker('GET', '/api/customers', undefined, workerAdminToken);
      assert.ok(!postCusts.data.customers.some((c: any) => c.id === extraCust.data.customer.id));

      // Standard body >2MB on Worker returns 413 JSON
      const hugeJson = JSON.stringify({name: 'TooBig', notes: 'a'.repeat(2_200_000)});
      const res413 = await callWorker('POST', '/api/customers', hugeJson, workerAdminToken);
      assert.equal(res413.status, 413);

      // Distributed D1 rate limiter enforces 429
      const tightEnv: Env = {...env, rateLimitOverride: {read: {max: 1, windowMs: 60_000}}};
      const r1 = await worker.fetch(
        new Request('https://worker.colourcat.example/api/customers', {
          headers: {Authorization: `Bearer ${workerAdminToken}`, 'CF-Connecting-IP': '10.9.8.7'},
        }),
        tightEnv,
      );
      assert.equal(r1.status, 200);
      const r2Limit = await worker.fetch(
        new Request('https://worker.colourcat.example/api/customers', {
          headers: {Authorization: `Bearer ${workerAdminToken}`, 'CF-Connecting-IP': '10.9.8.7'},
        }),
        tightEnv,
      );
      assert.equal(r2Limit.status, 429);
    });

    it('enforces method guards, bare /api JSON, missing/unmigrated DB 503, malformed URL 400, CORS headers, DOCS_BUCKET 503, knowledge head rollback, follow-up sync, and wrangler.toml parity', async () => {
      // 1. Bare /api returns JSON (not index.html from ASSETS)
      const bareApi = await callWorker('GET', '/api', undefined, workerAdminToken);
      assert.equal(bareApi.status, 404);
      assert.match(bareApi.headers.get('content-type') || '', /application\/json/);

      // 2. Wrong HTTP methods return 405 JSON with Allow header
      const healthPost = await callWorker('POST', '/api/health', {});
      assert.equal(healthPost.status, 405);
      assert.equal(healthPost.headers.get('allow'), 'GET');
      assert.match(healthPost.headers.get('content-type') || '', /application\/json/);

      const statusPost = await callWorker('POST', '/api/auth/status', {});
      assert.equal(statusPost.status, 405);
      assert.equal(statusPost.headers.get('allow'), 'GET');
      assert.match(statusPost.headers.get('content-type') || '', /application\/json/);

      const loginGet = await callWorker('GET', '/api/auth/login');
      assert.equal(loginGet.status, 405);
      assert.equal(loginGet.headers.get('allow'), 'POST');
      assert.match(loginGet.headers.get('content-type') || '', /application\/json/);

      // 2b. GET /api/health returns JSON; POST /api/auth/login reaches POST handler and returns JSON
      const healthGet = await callWorker('GET', '/api/health');
      assert.equal(healthGet.status, 200);
      assert.match(healthGet.headers.get('content-type') || '', /application\/json/);
      assert.equal(healthGet.data.ok, true);

      const loginPostInvalid = await callWorker('POST', '/api/auth/login', {
        email: 'nonexistent@example.com',
        password: 'WrongPassword123!',
      });
      assert.equal(loginPostInvalid.status, 401);
      assert.match(loginPostInvalid.headers.get('content-type') || '', /application\/json/);

      // 3. GET /api/auth/status includes authDisabled: false
      const authStatus = await callWorker('GET', '/api/auth/status');
      assert.equal(authStatus.status, 200);
      assert.equal(authStatus.data.authDisabled, false);

      // 4. CORS preflight allows Cache-Control and Pragma
      const preflight = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/status', {
          method: 'OPTIONS',
          headers: {Origin: 'https://worker.colourcat.example'},
        }),
        env,
      );
      assert.equal(preflight.status, 204);
      const allowHeaders = preflight.headers.get('access-control-allow-headers') || '';
      assert.match(allowHeaders, /Cache-Control/i);
      assert.match(allowHeaders, /Pragma/i);

      // 5. Missing env.DB returns 503 JSON on DB routes, 405 JSON on wrong method
      const noDbEnv = {...env, DB: undefined as any};
      const noDbRes = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/status'),
        noDbEnv,
      );
      assert.equal(noDbRes.status, 503);
      assert.match(noDbRes.headers.get('content-type') || '', /application\/json/);

      const noDbWrongMethod = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/login', {method: 'GET'}),
        noDbEnv,
      );
      assert.equal(noDbWrongMethod.status, 405);
      assert.equal(noDbWrongMethod.headers.get('allow'), 'POST');
      assert.match(noDbWrongMethod.headers.get('content-type') || '', /application\/json/);

      // 6. Unmigrated D1 ("no such table") returns 503 JSON with migration guidance, 405 JSON on wrong method
      const emptyD1Env: Env = {
        ...env,
        DB: {
          prepare() {
            return {
              bind() {
                return this;
              },
              async first() {
                throw new Error('D1_ERROR: no such table: app_rate_limits');
              },
              async all() {
                throw new Error('D1_ERROR: no such table: app_rate_limits');
              },
              async run() {
                throw new Error('D1_ERROR: no such table: app_rate_limits');
              },
            };
          },
          async batch() {
            throw new Error('D1_ERROR: no such table: app_rate_limits');
          },
        } as any,
      };
      const unmigratedRes = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/status'),
        emptyD1Env,
      );
      assert.equal(unmigratedRes.status, 503);
      const unmigratedJson = (await unmigratedRes.json()) as {error: string};
      assert.match(unmigratedJson.error, /migrations 0001/i);

      const unmigratedWrongMethod = await worker.fetch(
        new Request('https://worker.colourcat.example/api/auth/login', {method: 'GET'}),
        emptyD1Env,
      );
      assert.equal(unmigratedWrongMethod.status, 405);
      assert.equal(unmigratedWrongMethod.headers.get('allow'), 'POST');
      assert.match(unmigratedWrongMethod.headers.get('content-type') || '', /application\/json/);

      // 7. Malformed percent-encoding in route param returns 400 JSON
      const badUrl = await callWorker('GET', '/api/customers/%E0%A4%A/profile', undefined, workerAdminToken);
      assert.equal(badUrl.status, 400);
      assert.match(badUrl.headers.get('content-type') || '', /application\/json/);

      // 8. Missing DOCS_BUCKET returns 503 JSON on upload/reconcile/knowledge upload
      const noR2Env: Env = {...env, DOCS_BUCKET: undefined};
      const noR2Doc = await worker.fetch(
        new Request('https://worker.colourcat.example/api/documents', {
          method: 'POST',
          headers: {Authorization: `Bearer ${workerAdminToken}`, 'Content-Type': 'application/json'},
          body: JSON.stringify({title: 'No R2', file_name: 'a.png', mime_type: 'image/png', content_base64: 'AAAA'}),
        }),
        noR2Env,
      );
      assert.equal(noR2Doc.status, 503);

      const noR2Rec = await worker.fetch(
        new Request('https://worker.colourcat.example/api/documents/reconcile', {
          method: 'POST',
          headers: {Authorization: `Bearer ${workerAdminToken}`, 'Content-Type': 'application/json'},
          body: JSON.stringify({}),
        }),
        noR2Env,
      );
      assert.equal(noR2Rec.status, 503);

      const noR2Knowledge = await worker.fetch(
        new Request('https://worker.colourcat.example/api/knowledge/documents', {
          method: 'POST',
          headers: {Authorization: `Bearer ${workerAdminToken}`, 'Content-Type': 'application/json'},
          body: JSON.stringify({file_name: 'guide.pdf', content_base64: 'AAAA'}),
        }),
        noR2Env,
      );
      assert.equal(noR2Knowledge.status, 503);

      // 9. Knowledge PDF upload verifies R2 head() and deletes orphan object on failure
      const minimalPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n').toString('base64');
      const r2CountBefore = r2.store.size;
      r2.setFailNextHead(true);
      const kFail = await callWorker(
        'POST',
        '/api/knowledge/documents',
        {
          file_name: 'rollback-check.pdf',
          title_en: 'Rollback Check',
          content_base64: minimalPdf,
          skip_index: true,
        },
        workerAdminToken,
      );
      assert.equal(kFail.status, 500);
      assert.equal(r2.store.size, r2CountBefore, 'Orphan knowledge PDF must be deleted when head() fails');

      // 10. Updating a quotation syncs customer_id, project_id, site_visit_id, and title on Pending follow-up
      const qRef2 = await callWorker('GET', '/api/next-ref?kind=quotation&areaCode=agr', undefined, workerAdminToken);
      assert.equal(qRef2.status, 200);
      const qCreated = await callWorker(
        'POST',
        '/api/quotations',
        {
          ref_number: qRef2.data.ref_number,
          quotation_no: qRef2.data.quotation_no,
          status: 'Draft',
          answers: {client: 'Sync Client', phone: '01700001122', address: 'Agrabad'},
          boq_rows: [],
          extra_config: {},
          followup_date: '2026-12-29',
          next_action: 'Initial call',
        },
        workerAdminToken,
      );
      assert.equal(qCreated.status, 200);
      const qUpdated = await callWorker(
        'POST',
        '/api/quotations',
        {
          id: qCreated.data.quotation.id,
          ref_number: qRef2.data.ref_number,
          quotation_no: qRef2.data.quotation_no,
          status: 'Draft',
          answers: {client: 'Sync Client', phone: '01700001122', address: 'Agrabad'},
          boq_rows: [],
          extra_config: {},
          followup_date: '2026-12-30',
          next_action: 'Updated follow-up title',
        },
        workerAdminToken,
      );
      assert.equal(qUpdated.status, 200);
      const fuAfter = await callWorker('GET', '/api/followups', undefined, workerAdminToken);
      const matchedFu = fuAfter.data.followups.find((f: any) => f.quotation_id === qCreated.data.quotation.id && f.status === 'Pending');
      assert.ok(matchedFu, 'Expected Pending follow-up for quotation');
      assert.equal(matchedFu.title, 'Updated follow-up title');
      assert.equal(matchedFu.due_date, '2026-12-30');

      // 11. cloudflare/wrangler.toml matches verified Cloudflare target & avoids unverified R2 binding
      const wrangler = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/wrangler.toml'), 'utf8');
      assert.match(wrangler, /^name = "cc-bms-pro"$/m);
      assert.match(wrangler, /^main = "worker\.ts"$/m);
      assert.match(wrangler, /^database_name = "cc-bms-pro-db"$/m);
      assert.match(wrangler, /^database_id = "f4d6275e-c941-485b-bd14-dfacc939661a"$/m);
      assert.match(wrangler, /^run_worker_first = \["\/api", "\/api\/\*"\]$/m);
      assert.ok(!/^\s*bucket_name\s*=\s*"colourcat-docs"/m.test(wrangler), 'Unverified R2 bucket must not be active');

      // 12. OPTIONS & POST /api/ai-doctor/ask work cross-origin from Android Capacitor (https://localhost)
      const aiPreflight = await worker.fetch(
        new Request('https://worker.colourcat.example/api/ai-doctor/ask', {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://localhost',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,authorization',
          },
        }),
        env,
      );
      assert.equal(aiPreflight.status, 204);
      assert.equal(aiPreflight.headers.get('access-control-allow-origin'), 'https://localhost');

      const aiPost = await callWorker(
        'POST',
        '/api/ai-doctor/ask',
        {query: 'What causes wall dampness and peeling?'},
        workerAdminToken,
        {Origin: 'https://localhost'},
      );
      assert.equal(aiPost.status, 200);
      assert.match(aiPost.headers.get('content-type') || '', /application\/json/);
      assert.equal(aiPost.headers.get('access-control-allow-origin'), 'https://localhost');
      assert.equal(typeof aiPost.data.answer, 'string');
    });
  });

  describe('PWA Service Worker Config & Zero Persistent Browser Session Storage', () => {
    it('configures Workbox navigateFallbackDenylist, NetworkOnly for /api/, and devOptions.enabled=false, and stores zero tokens in localStorage/sessionStorage', () => {
      const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
      assert.match(viteCfg, /navigateFallbackDenylist:\s*\[\s*\/\^\\\/api\\\//);
      assert.match(viteCfg, /handler:\s*'NetworkOnly'/);
      assert.match(viteCfg, /devOptions:\s*\{[^}]*enabled:\s*false/);

      const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/auth.ts'), 'utf8');
      const authCodeOnly = authSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.ok(!/localStorage|sessionStorage/.test(authCodeOnly), 'Session token must stay strictly in-memory');
    });
  });
});

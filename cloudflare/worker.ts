// Cloudflare Worker backend implementing full V3.2 security, RBAC, business logic,
// schema, R2 document lifecycle, and D1 backup/restore parity with Express (server/apiApp.ts).

import {
  adaptV3HtmlBackupIfNeeded,
  checkStatusTransitionAllowed,
  findCustomerDuplicateMatches,
  getDhakaDateStr,
  INLINE_SAFE_MIMES,
  isAllowedUpload,
  isSafeHttpUrl,
  isSafePhotoDataUrl,
  isSafeStoredName,
  isValidPhoneValue,
  makeId,
  matchCustomerFromCandidates,
  MAX_LARGE_BODY_BYTES,
  MAX_STANDARD_BODY_BYTES,
  MAX_UPLOAD_BYTES,
  normalizeBdMobile,
  parseJsonSafe,
  resolveUploadMimeType,
  sanitizeFileName,
} from '../shared/businessCore.ts';
import {
  ACCOUNT_LOCKOUT_MS,
  base64ToBytes,
  buildAllowedOriginSet,
  buildSecurityHeaders,
  bytesToBase64,
  classifyRateLimitCategory,
  computeSha256Hex,
  constantTimeEqualBytes,
  evaluateCorsOrigin,
  extractBearerToken,
  hashPassword,
  isValidEmail,
  MAX_FAILED_LOGIN_ATTEMPTS,
  peekJwtAlg,
  RATE_LIMIT_POLICIES,
  sanitizePublicUser,
  signSessionJwt,
  validatePasswordStrength,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySessionJwt,
  type AuthenticatedUser,
  type JwksProvider,
  type RateLimitCategory,
  type UserRole,
} from '../shared/securityCore.ts';
import {
  buildR2DocKey,
  checkD1RateLimit,
  commitRefCounterD1,
  findWorkerDuplicateMatchesD1,
  getNextRefCandidateD1,
  hydrateWorkersD1,
  nowIso,
  readDocSettingsSnapshotD1,
  seedDefaultWorkerCategoriesD1,
  syncWorkerCategoriesAndSkillsD1,
  touchCustomerActivityD1,
  type D1Database,
  type Fetcher,
  type R2Bucket,
} from './workerHelpers.ts';
import {GoogleGenAI} from '@google/genai';
import {extractPdfPages, isValidPdfBytes} from '../shared/pdfExtractor.ts';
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
  type KnowledgeDocStatus,
  type KnowledgeSearchCandidate,
} from '../shared/knowledgeCore.ts';

export interface Env {
  DB: D1Database;
  DOCS_BUCKET?: R2Bucket;
  ASSETS: Fetcher;
  AUTH_SESSION_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
  ALLOWED_ORIGINS?: string;
  APP_URL?: string;
  BOOTSTRAP_ADMIN_SECRET?: string;
  ADMIN_EMAILS?: string;
  GEMINI_API_KEY?: string;
  // Optional test-only hooks for automated integration verification
  jwksProvider?: JwksProvider;
  rateLimitOverride?: Partial<Record<RateLimitCategory, {max: number; windowMs: number}>>;
}

function getClientIpFromRequest(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff && xff.trim()) return xff.split(',')[0].trim();
  return 'edge-client';
}

function resolveWorkerConfig(env: Env) {
  const sessionSecret = String(env.AUTH_SESSION_SECRET || '').trim();
  const firebaseProjectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  const bootstrapSecret = String(env.BOOTSTRAP_ADMIN_SECRET || '').trim();
  const adminEmailSet = new Set(
    String(env.ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  return {
    sessionSecret,
    firebaseProjectId,
    bootstrapSecret,
    adminEmailSet,
    allowedOriginsEnv: String(env.ALLOWED_ORIGINS || ''),
    appUrlEnv: String(env.APP_URL || ''),
    jwksProvider: env.jwksProvider,
    rateLimitOverride: env.rateLimitOverride || {},
  };
}

function createResponseHelpers(
  request: Request,
  env: Env,
  cfg: ReturnType<typeof resolveWorkerConfig>,
) {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === 'https:' ||
    String(request.headers.get('x-forwarded-proto') || '').toLowerCase() === 'https';

  const allowedOrigins = buildAllowedOriginSet({
    allowedOriginsEnv: cfg.allowedOriginsEnv,
    appUrlEnv: cfg.appUrlEnv,
    requestOrigin: url.origin,
  });
  const cors = evaluateCorsOrigin(request.headers.get('origin'), allowedOrigins);

  const applyBaseHeaders = (headers: Headers, opts: {isApi: boolean; isInlineDocument?: boolean}) => {
    const sec = buildSecurityHeaders({
      isApi: opts.isApi,
      isHttps,
      isInlineDocument: opts.isInlineDocument,
    });
    for (const [k, v] of Object.entries(sec)) {
      headers.set(k, v);
    }
    if (opts.isApi && cors.originHeader) {
      headers.set('Access-Control-Allow-Origin', cors.originHeader);
      headers.set('Vary', 'Origin');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control, Pragma');
    }
  };

  const json = (
    data: unknown,
    status = 200,
    extraHeaders?: Record<string, string>,
  ): Response => {
    const headers = new Headers({'Content-Type': 'application/json'});
    applyBaseHeaders(headers, {isApi: true});
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        headers.set(k, v);
      }
    }
    return new Response(JSON.stringify(data), {status, headers});
  };

  return {cors, isHttps, applyBaseHeaders, json};
}

async function readBoundedJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ok: true; body: Record<string, unknown>} | {ok: false; status: number; error: string}> {
  const clHeader = request.headers.get('content-length');
  if (clHeader) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return {ok: false, status: 413, error: 'Request payload exceeds allowed size limit.'};
    }
  }
  let buf: ArrayBuffer;
  try {
    buf = await request.arrayBuffer();
  } catch {
    return {ok: false, status: 400, error: 'Unable to read request body.'};
  }
  if (buf.byteLength > maxBytes) {
    return {ok: false, status: 413, error: 'Request payload exceeds allowed size limit.'};
  }
  if (buf.byteLength === 0) {
    return {ok: true, body: {}};
  }
  try {
    const text = new TextDecoder().decode(buf);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {ok: true, body: {}};
    }
    return {ok: true, body: parsed as Record<string, unknown>};
  } catch {
    return {ok: false, status: 400, error: 'Invalid JSON request payload.'};
  }
}

async function authenticateWorkerRequest(
  request: Request,
  db: D1Database,
  cfg: ReturnType<typeof resolveWorkerConfig>,
): Promise<{ok: true; user: AuthenticatedUser} | {ok: false; status: number; error: string}> {
  const token = extractBearerToken(request.headers.get('authorization'));
  if (!token) {
    return {ok: false, status: 401, error: 'Authentication required.'};
  }

  const alg = peekJwtAlg(token);
  if (alg === 'HS256') {
    if (!cfg.sessionSecret || cfg.sessionSecret.length < 16) {
      return {
        ok: false,
        status: 503,
        error: 'Authentication signing secret is not configured on the edge worker.',
      };
    }
    const claims = await verifySessionJwt(token, cfg.sessionSecret);
    if (!claims) {
      return {ok: false, status: 401, error: 'Invalid or expired session token.'};
    }
    const row = await db
      .prepare(`SELECT * FROM app_users WHERE id = ?`)
      .bind(claims.sub)
      .first<Record<string, unknown>>();
    if (!row) {
      return {ok: false, status: 401, error: 'Account not found.'};
    }
    if (String(row.status) !== 'active') {
      return {ok: false, status: 403, error: 'Account is disabled.'};
    }
    if (Number(row.token_version || 1) !== claims.ver) {
      return {ok: false, status: 401, error: 'Session has been revoked. Please sign in again.'};
    }
    return {ok: true, user: sanitizePublicUser(row)};
  }

  if (alg === 'RS256') {
    if (!cfg.firebaseProjectId) {
      return {ok: false, status: 401, error: 'Firebase identity verification is not configured.'};
    }
    const fbClaims = await verifyFirebaseIdToken(token, {
      projectId: cfg.firebaseProjectId,
      jwksProvider: cfg.jwksProvider,
    });
    if (!fbClaims) {
      return {ok: false, status: 401, error: 'Invalid or expired Firebase ID token.'};
    }
    const row = await db
      .prepare(`SELECT * FROM app_users WHERE firebase_uid = ? OR lower(email) = lower(?)`)
      .bind(fbClaims.sub, fbClaims.email)
      .first<Record<string, unknown>>();
    if (!row) {
      return {
        ok: false,
        status: 403,
        error: 'This Google account is not registered for workspace access.',
      };
    }
    if (String(row.status) !== 'active') {
      return {ok: false, status: 403, error: 'Account is disabled.'};
    }
    return {ok: true, user: sanitizePublicUser(row)};
  }

  return {ok: false, status: 401, error: 'Unsupported or malformed authentication token.'};
}

function validateBackupForWorker(
  rawBackup: unknown,
): {ok: true; normalized: Record<string, unknown>} | {ok: false; error: string} {
  if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
    return {ok: false, error: 'Invalid backup file format.'};
  }
  let backup: Record<string, unknown>;
  try {
    backup = adaptV3HtmlBackupIfNeeded(rawBackup as Record<string, unknown>);
  } catch (e) {
    return {ok: false, error: e instanceof Error ? e.message : 'Invalid V3 backup file.'};
  }

  if (!Array.isArray(backup.customers) || !Array.isArray(backup.quotations)) {
    return {ok: false, error: 'Invalid backup file format: missing customers or quotations.'};
  }

  for (const c of backup.customers as Array<Record<string, unknown>>) {
    if (!c || typeof c !== 'object' || !String(c.id || '').trim() || !String(c.name || '').trim()) {
      return {ok: false, error: 'Backup contains invalid customer records (missing id or name).'};
    }
  }
  for (const q of backup.quotations as Array<Record<string, unknown>>) {
    if (
      !q ||
      typeof q !== 'object' ||
      !String(q.id || '').trim() ||
      !String(q.ref_number || '').trim() ||
      !String(q.quotation_no || '').trim()
    ) {
      return {
        ok: false,
        error: 'Backup contains invalid quotation records (missing id, ref_number, or quotation_no).',
      };
    }
  }

  const optionalArrays = [
    'projects',
    'site_visits',
    'followups',
    'documents',
    'upload_files',
    'quotation_versions',
    'agreements',
    'agreement_versions',
    'worker_categories',
    'workers',
    'worker_category_links',
    'worker_skills',
    'worker_project_assignments',
    'worker_notes',
    'worker_documents',
    'app_settings',
    'ref_counters',
    'knowledge_documents',
    'knowledge_pages',
    'knowledge_chunks',
  ];
  for (const key of optionalArrays) {
    if (backup[key] !== undefined && !Array.isArray(backup[key])) {
      return {ok: false, error: `Invalid backup section "${key}": expected an array.`};
    }
  }

  if (Array.isArray(backup.upload_files)) {
    for (const f of backup.upload_files as Array<Record<string, unknown>>) {
      if (!f || typeof f !== 'object') {
        return {ok: false, error: 'Invalid entry in upload_files.'};
      }
      const storedName = String(f.stored_name || '');
      if (!isSafeStoredName(storedName)) {
        return {ok: false, error: `Unsafe upload filename in backup: ${storedName}`};
      }
      const rawB64 = String(f.content_base64 || '');
      if (rawB64) {
        const bytes = base64ToBytes(rawB64);
        if (bytes.byteLength > MAX_UPLOAD_BYTES) {
          return {ok: false, error: `Upload file exceeds size limit: ${storedName}`};
        }
      }
    }
  }

  return {ok: true, normalized: backup};
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const {pathname, searchParams} = url;
    const method = request.method.toUpperCase();
    const cfg = resolveWorkerConfig(env);
    const {cors, applyBaseHeaders, json} = createResponseHelpers(request, env, cfg);

    // Static assets (enforce security headers on HTML/assets without breaking PWA delivery)
    if (pathname !== '/api' && !pathname.startsWith('/api/')) {
      const assetRes = await env.ASSETS.fetch(request);
      const nextHeaders = new Headers(assetRes.headers);
      applyBaseHeaders(nextHeaders, {isApi: false});
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers: nextHeaders,
      });
    }

    // Handle CORS preflight
    if (method === 'OPTIONS') {
      if (request.headers.get('origin') && !cors.allowed) {
        return json({error: 'Origin not allowed by CORS policy.'}, 403);
      }
      const headers = new Headers();
      applyBaseHeaders(headers, {isApi: true});
      return new Response(null, {status: 204, headers});
    }

    try {
      // Public minimal healthcheck
      if (pathname === '/api/health') {
        if (method !== 'GET') {
          return json({error: 'Method not allowed.'}, 405, {Allow: 'GET'});
        }
        return json({ok: true});
      }

      if (!env.DB) {
        return json({error: 'Database binding (DB) is not configured on this Worker.'}, 503);
      }

      // Distributed D1 Rate Limiting for all /api/* routes except /api/health
      const rlCategory = classifyRateLimitCategory(pathname, method);
      const rlPolicy = cfg.rateLimitOverride[rlCategory] || RATE_LIMIT_POLICIES[rlCategory];
      const clientIp = getClientIpFromRequest(request);
      const rl = await checkD1RateLimit(
        env.DB,
        `${rlCategory}:${clientIp}`,
        rlPolicy.max,
        rlPolicy.windowMs,
      );
      if (!rl.allowed) {
        return json(
          {
            error: 'Too many requests. Please wait a moment and try again.',
            retryAfterSec: rl.retryAfterSec,
          },
          429,
          {
            'Retry-After': String(rl.retryAfterSec),
            'X-RateLimit-Remaining': '0',
          },
        );
      }

      // Explicit 405 JSON responses for known public auth endpoints called with wrong method
      const publicAuthAllowedMethods: Record<string, string> = {
        '/api/auth/status': 'GET',
        '/api/auth/bootstrap-admin': 'POST',
        '/api/auth/login': 'POST',
        '/api/auth/firebase': 'POST',
        '/api/auth/logout': 'POST',
      };
      const expectedAuthMethod = publicAuthAllowedMethods[pathname];
      if (expectedAuthMethod && method !== expectedAuthMethod) {
        return json({error: 'Method not allowed.'}, 405, {Allow: expectedAuthMethod});
      }

      // Parse bounded JSON body for non-GET/HEAD requests
      let body: Record<string, unknown> = {};
      if (method !== 'GET' && method !== 'HEAD' && method !== 'DELETE') {
        const maxBytes =
          method === 'POST' &&
          (pathname === '/api/documents' ||
            pathname === '/api/restore' ||
            pathname === '/api/knowledge/documents')
            ? MAX_LARGE_BODY_BYTES
            : MAX_STANDARD_BODY_BYTES;
        const parsed = await readBoundedJsonBody(request, maxBytes);
        if (parsed.ok === false) {
          return json({error: parsed.error}, parsed.status);
        }
        body = parsed.body;
      }

      // ---------------- PUBLIC AUTH ENDPOINTS ----------------
      if (pathname === '/api/auth/status' && method === 'GET') {
        const adminRow = await env.DB.prepare(
          `SELECT COUNT(*) as c FROM app_users WHERE role = 'admin' AND status = 'active'`,
        ).first<{c: number}>();
        const bootstrapRequired = Number(adminRow?.c || 0) === 0;
        let user: AuthenticatedUser | null = null;
        if (request.headers.get('authorization')) {
          const authCheck = await authenticateWorkerRequest(request, env.DB, cfg);
          if (authCheck.ok) user = authCheck.user;
        }
        return json({
          authenticated: Boolean(user),
          bootstrapRequired,
          authDisabled: false,
          firebaseProjectId: cfg.firebaseProjectId,
          user,
        });
      }

      if (pathname === '/api/auth/bootstrap-admin' && method === 'POST') {
        if (!cfg.sessionSecret || cfg.sessionSecret.length < 16) {
          return json(
            {error: 'Authentication signing secret is not configured on the edge worker.'},
            503,
          );
        }
        if (cfg.bootstrapSecret) {
          const provided = String(
            request.headers.get('x-bootstrap-secret') || body.bootstrapSecret || '',
          );
          const enc = new TextEncoder();
          if (
            !provided ||
            !constantTimeEqualBytes(enc.encode(provided), enc.encode(cfg.bootstrapSecret))
          ) {
            return json({error: 'Invalid setup authorization key.'}, 403);
          }
        }

        const preCount = await env.DB.prepare(
          `SELECT COUNT(*) as c FROM app_users WHERE role = 'admin'`,
        ).first<{c: number}>();
        if (Number(preCount?.c || 0) > 0) {
          return json(
            {error: 'An administrator account already exists. Please sign in normally.'},
            409,
          );
        }

        const idToken = String(body.idToken || '').trim();
        const now = nowIso();
        let email = '';
        let displayName = '';
        let firebaseUid = '';
        let authProvider = 'password';
        let passwordHash = '';

        if (idToken) {
          if (!cfg.firebaseProjectId) {
            return json({error: 'Firebase authentication is not configured.'}, 400);
          }
          const fbClaims = await verifyFirebaseIdToken(idToken, {
            projectId: cfg.firebaseProjectId,
            jwksProvider: cfg.jwksProvider,
          });
          if (!fbClaims) {
            return json({error: 'Invalid or expired Google sign-in token.'}, 401);
          }
          email = fbClaims.email.toLowerCase();
          displayName = String(body.display_name || fbClaims.name || email.split('@')[0]).trim();
          firebaseUid = fbClaims.sub;
          authProvider = 'firebase';
        } else {
          email = String(body.email || '').trim().toLowerCase();
          displayName = String(body.display_name || email.split('@')[0] || 'Administrator').trim();
          const password = String(body.password || '');
          if (!isValidEmail(email)) {
            return json({error: 'Valid administrator email address is required.'}, 400);
          }
          const pwErr = validatePasswordStrength(password);
          if (pwErr) return json({error: pwErr}, 400);
          passwordHash = await hashPassword(password);
        }

        // Atomic insert guard: only succeeds while 0 admins exist in app_users
        const userId = makeId('usr');
        let insertRes: {meta?: {changes?: number}};
        try {
          insertRes = await env.DB.prepare(
            `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
             SELECT ?, ?, ?, 'admin', 'active', ?, ?, ?, 1, 0, '', ?, ?, ?
             WHERE (SELECT COUNT(*) FROM app_users WHERE role = 'admin') = 0`,
          )
            .bind(userId, email, displayName, authProvider, firebaseUid, passwordHash, now, now, now)
            .run();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/UNIQUE constraint/i.test(msg)) {
            return json({error: 'Email is already registered.'}, 409);
          }
          throw err;
        }

        const created = await env.DB.prepare(`SELECT * FROM app_users WHERE id = ?`)
          .bind(userId)
          .first<Record<string, unknown>>();
        if (!created || (insertRes.meta?.changes !== undefined && insertRes.meta.changes === 0)) {
          return json(
            {error: 'An administrator account already exists. Please sign in normally.'},
            409,
          );
        }

        const token = await signSessionJwt({userId, email, tokenVersion: 1}, cfg.sessionSecret);
        return json({user: sanitizePublicUser(created), token});
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        if (!cfg.sessionSecret || cfg.sessionSecret.length < 16) {
          return json(
            {error: 'Authentication signing secret is not configured on the edge worker.'},
            503,
          );
        }
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) {
          return json({error: 'Email and password are required.'}, 400);
        }

        const row = await env.DB.prepare(`SELECT * FROM app_users WHERE lower(email) = lower(?)`)
          .bind(email)
          .first<Record<string, unknown>>();
        if (!row) {
          return json({error: 'Invalid email or password.'}, 401);
        }

        const lockedUntil = String(row.locked_until || '');
        if (lockedUntil) {
          const lockedMs = new Date(lockedUntil).getTime();
          if (Number.isFinite(lockedMs) && lockedMs > Date.now()) {
            const retryAfterSec = Math.max(1, Math.ceil((lockedMs - Date.now()) / 1000));
            return json(
              {
                error: 'Account temporarily locked due to repeated failed sign-in attempts.',
                retryAfterSec,
              },
              429,
              {'Retry-After': String(retryAfterSec)},
            );
          }
        }

        if (String(row.status) !== 'active') {
          return json({error: 'This account has been disabled by an administrator.'}, 403);
        }

        const pwHash = String(row.password_hash || '');
        const valid = pwHash ? await verifyPassword(password, pwHash) : false;
        const now = nowIso();
        if (!valid) {
          const nextFails = Number(row.failed_login_count || 0) + 1;
          const nextLock =
            nextFails >= MAX_FAILED_LOGIN_ATTEMPTS
              ? new Date(Date.now() + ACCOUNT_LOCKOUT_MS).toISOString()
              : '';
          await env.DB.prepare(
            `UPDATE app_users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
          )
            .bind(nextFails, nextLock, now, String(row.id))
            .run();
          if (nextLock) {
            return json(
              {error: 'Too many failed sign-in attempts. Account temporarily locked for 15 minutes.'},
              429,
              {'Retry-After': String(Math.ceil(ACCOUNT_LOCKOUT_MS / 1000))},
            );
          }
          return json({error: 'Invalid email or password.'}, 401);
        }

        await env.DB.prepare(
          `UPDATE app_users SET failed_login_count = 0, locked_until = '', last_login_at = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(now, now, String(row.id))
          .run();

        const tokenVersion = Number(row.token_version || 1);
        const token = await signSessionJwt(
          {userId: String(row.id), email: String(row.email), tokenVersion},
          cfg.sessionSecret,
        );
        return json({user: sanitizePublicUser(row), token});
      }

      if (pathname === '/api/auth/firebase' && method === 'POST') {
        if (!cfg.sessionSecret || cfg.sessionSecret.length < 16) {
          return json(
            {error: 'Authentication signing secret is not configured on the edge worker.'},
            503,
          );
        }
        const idToken =
          String(body.idToken || '').trim() ||
          extractBearerToken(request.headers.get('authorization')) ||
          '';
        if (!idToken) return json({error: 'Firebase ID token is required.'}, 400);
        if (!cfg.firebaseProjectId) {
          return json({error: 'Firebase authentication is not configured.'}, 503);
        }
        const fbClaims = await verifyFirebaseIdToken(idToken, {
          projectId: cfg.firebaseProjectId,
          jwksProvider: cfg.jwksProvider,
        });
        if (!fbClaims) {
          return json({error: 'Invalid or expired Firebase ID token.'}, 401);
        }

        const now = nowIso();
        let row = await env.DB.prepare(
          `SELECT * FROM app_users WHERE firebase_uid = ? OR lower(email) = lower(?)`,
        )
          .bind(fbClaims.sub, fbClaims.email)
          .first<Record<string, unknown>>();

        if (!row && cfg.adminEmailSet.has(fbClaims.email.toLowerCase())) {
          const userId = makeId('usr');
          await env.DB.prepare(
            `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
             VALUES (?, ?, ?, 'admin', 'active', 'firebase', ?, '', 1, 0, '', ?, ?, ?)`,
          )
            .bind(userId, fbClaims.email.toLowerCase(), fbClaims.name, fbClaims.sub, now, now, now)
            .run();
          row = await env.DB.prepare(`SELECT * FROM app_users WHERE id = ?`)
            .bind(userId)
            .first<Record<string, unknown>>();
        }

        if (!row) {
          return json(
            {
              error:
                'This Google account is not authorized. Ask an administrator to invite your email.',
            },
            403,
          );
        }
        if (String(row.status) !== 'active') {
          return json({error: 'This account has been disabled by an administrator.'}, 403);
        }

        await env.DB.prepare(
          `UPDATE app_users SET firebase_uid = COALESCE(NULLIF(firebase_uid, ''), ?), last_login_at = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(fbClaims.sub, now, now, String(row.id))
          .run();

        const tokenVersion = Number(row.token_version || 1);
        const token = await signSessionJwt(
          {userId: String(row.id), email: String(row.email), tokenVersion},
          cfg.sessionSecret,
        );
        return json({user: sanitizePublicUser(row), token});
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const authCheck = await authenticateWorkerRequest(request, env.DB, cfg);
        if (authCheck.ok) {
          await env.DB.prepare(
            `UPDATE app_users SET token_version = token_version + 1, updated_at = ? WHERE id = ?`,
          )
            .bind(nowIso(), authCheck.user.id)
            .run();
        }
        return json({ok: true});
      }

      // ---------------- GLOBAL PRIVATE API AUTHENTICATION GUARD ----------------
      const auth = await authenticateWorkerRequest(request, env.DB, cfg);
      if (auth.ok === false) {
        return json({error: auth.error}, auth.status);
      }
      const authUser = auth.user;

      const requireAdmin = (): Response | null => {
        if (authUser.role !== 'admin') {
          return json({error: 'Insufficient permissions. Required role: admin.'}, 403);
        }
        return null;
      };

      // Global Viewer Read-Only Mutation Guard
      if (
        method !== 'GET' &&
        method !== 'HEAD' &&
        pathname !== '/api/customers/check-duplicate' &&
        pathname !== '/api/workers/check-duplicates' &&
        pathname !== '/api/ai-doctor/ask'
      ) {
        if (authUser.role !== 'admin' && authUser.role !== 'staff') {
          return json({error: 'Read-only viewers cannot modify workspace records.'}, 403);
        }
      }

      // ---------------- AUTHENTICATED USER ENDPOINTS ----------------
      if (pathname === '/api/auth/me' && method === 'GET') {
        return json({user: authUser});
      }

      if (pathname === '/api/auth/users' && method === 'GET') {
        const denied = requireAdmin();
        if (denied) return denied;
        const rows = await env.DB.prepare(
          `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at
           FROM app_users ORDER BY created_at ASC`,
        ).all();
        return json({users: rows.results});
      }

      if (pathname === '/api/auth/users' && method === 'POST') {
        const denied = requireAdmin();
        if (denied) return denied;
        const email = String(body.email || '').trim().toLowerCase();
        const displayName = String(body.display_name || email.split('@')[0] || 'User').trim();
        const roleRaw = String(body.role || 'staff');
        const role: UserRole =
          roleRaw === 'admin' || roleRaw === 'staff' || roleRaw === 'viewer' ? roleRaw : 'staff';
        const authProvider =
          String(body.auth_provider || 'password') === 'firebase' ? 'firebase' : 'password';
        const password = String(body.password || '');
        if (!isValidEmail(email)) {
          return json({error: 'Valid email address is required.'}, 400);
        }

        let passwordHash = '';
        if (authProvider === 'password') {
          const pwErr = validatePasswordStrength(password);
          if (pwErr) return json({error: pwErr}, 400);
          passwordHash = await hashPassword(password);
        }

        const existing = await env.DB.prepare(
          `SELECT id FROM app_users WHERE lower(email) = lower(?)`,
        )
          .bind(email)
          .first();
        if (existing) {
          return json({error: 'A user with that email already exists.'}, 409);
        }

        const id = makeId('usr');
        const now = nowIso();
        await env.DB.prepare(
          `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', ?, '', ?, 1, 0, '', '', ?, ?)`,
        )
          .bind(id, email, displayName, role, authProvider, passwordHash, now, now)
          .run();
        const created = await env.DB.prepare(
          `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at FROM app_users WHERE id = ?`,
        )
          .bind(id)
          .first();
        return json({user: created});
      }

      if (pathname.startsWith('/api/auth/users/') && method === 'PATCH') {
        const denied = requireAdmin();
        if (denied) return denied;
        const targetId = decodeURIComponent(pathname.slice('/api/auth/users/'.length)).trim();
        const existing = await env.DB.prepare(`SELECT * FROM app_users WHERE id = ?`)
          .bind(targetId)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'User not found.'}, 404);

        const nextRoleRaw = body.role !== undefined ? String(body.role) : String(existing.role);
        if (!['admin', 'staff', 'viewer'].includes(nextRoleRaw)) {
          return json({error: 'Invalid role.'}, 400);
        }
        const nextStatusRaw =
          body.status !== undefined ? String(body.status) : String(existing.status);
        if (!['active', 'disabled'].includes(nextStatusRaw)) {
          return json({error: 'Invalid user status.'}, 400);
        }
        if (
          String(existing.role) === 'admin' &&
          (nextRoleRaw !== 'admin' || nextStatusRaw !== 'active')
        ) {
          const otherAdmins = await env.DB.prepare(
            `SELECT COUNT(*) as c FROM app_users WHERE role = 'admin' AND status = 'active' AND id != ?`,
          )
            .bind(targetId)
            .first<{c: number}>();
          if (Number(otherAdmins?.c || 0) === 0) {
            return json({error: 'Cannot demote or disable the only active administrator.'}, 409);
          }
        }

        const nextDisplayName =
          body.display_name !== undefined
            ? String(body.display_name).trim()
            : String(existing.display_name);
        let nextPasswordHash = String(existing.password_hash || '');
        let bumpTokenVer =
          nextRoleRaw !== String(existing.role) || nextStatusRaw !== String(existing.status) ? 1 : 0;
        if (typeof body.password === 'string' && body.password.length > 0) {
          const pwErr = validatePasswordStrength(body.password);
          if (pwErr) return json({error: pwErr}, 400);
          nextPasswordHash = await hashPassword(body.password);
          bumpTokenVer = 1;
        }

        const now = nowIso();
        await env.DB.prepare(
          `UPDATE app_users
           SET display_name = ?, role = ?, status = ?, password_hash = ?,
               token_version = token_version + ?, failed_login_count = 0, locked_until = '', updated_at = ?
           WHERE id = ?`,
        )
          .bind(nextDisplayName, nextRoleRaw, nextStatusRaw, nextPasswordHash, bumpTokenVer, now, targetId)
          .run();
        const updated = await env.DB.prepare(
          `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at FROM app_users WHERE id = ?`,
        )
          .bind(targetId)
          .first();
        return json({user: updated});
      }

      // ---------------- GLOBAL SEARCH ----------------
      if (pathname === '/api/search' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim().slice(0, 120);
        if (!q) {
          return json({
            query: '',
            total: 0,
            results: {
              customers: [],
              projects: [],
              quotations: [],
              agreements: [],
              documents: [],
              workers: [],
            },
          });
        }
        const like = `%${q}%`;
        const [custRes, projRes, quotRes, agrRes, docRes, wrkRes] = await Promise.all([
          env.DB.prepare(
            `SELECT id, name, phone, area_name, status, project_name
             FROM customers
             WHERE archived = 0
               AND (name LIKE ? OR phone LIKE ? OR area_name LIKE ? OR address LIKE ? OR project_name LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like, like, like)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT id, name, address, area_name, status
             FROM projects
             WHERE archived = 0
               AND (name LIKE ? OR address LIKE ? OR area_name LIKE ? OR status LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like, like)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT id, ref_number, quotation_no, client_name, project_name, status, quote_date
             FROM quotations
             WHERE archived = 0
               AND (ref_number LIKE ? OR quotation_no LIKE ? OR client_name LIKE ? OR project_name LIKE ? OR phone LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like, like, like)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT id, ref_number, client_name, painter_name, project_name, status, agreement_category, agreement_date
             FROM agreements
             WHERE archived = 0
               AND (ref_number LIKE ? OR client_name LIKE ? OR painter_name LIKE ? OR project_name LIKE ? OR phone LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like, like, like)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT id, title, file_name, category
             FROM documents
             WHERE archived = 0
               AND (title LIKE ? OR file_name LIKE ? OR category LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like)
            .all<Record<string, unknown>>(),
          env.DB.prepare(
            `SELECT id, full_name, primary_phone, primary_category_name, working_area, specialization
             FROM workers
             WHERE archived = 0
               AND (full_name LIKE ? OR primary_phone LIKE ? OR primary_category_name LIKE ? OR working_area LIKE ? OR specialization LIKE ?)
             ORDER BY updated_at DESC LIMIT 8`,
          )
            .bind(like, like, like, like, like)
            .all<Record<string, unknown>>(),
        ]);

        const customers = custRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.name || 'Unnamed Customer'),
          subtitle: [r.phone, r.area_name || r.project_name].filter(Boolean).join(' · ') || 'Customer',
          meta: String(r.status || ''),
        }));
        const projects = projRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.name || 'Untitled Project'),
          subtitle: [r.area_name || r.address].filter(Boolean).join(' · ') || 'Project',
          meta: String(r.status || ''),
        }));
        const quotations = quotRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.ref_number || r.quotation_no || 'Quotation'),
          subtitle: [r.client_name, r.project_name].filter(Boolean).join(' · ') || 'Quotation',
          meta: [r.status, r.quote_date].filter(Boolean).join(' · '),
        }));
        const agreements = agrRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.ref_number || 'Agreement'),
          subtitle:
            [r.agreement_category === 'painter' ? r.painter_name : r.client_name, r.project_name]
              .filter(Boolean)
              .join(' · ') || 'Agreement',
          meta: [r.agreement_category === 'painter' ? 'Painter' : 'Customer', r.status, r.agreement_date]
            .filter(Boolean)
            .join(' · '),
        }));
        const documents = docRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.title || r.file_name || 'Document'),
          subtitle: String(r.file_name || ''),
          meta: String(r.category || ''),
        }));
        const workers = wrkRes.results.map((r) => ({
          id: String(r.id),
          title: String(r.full_name || 'Worker'),
          subtitle: [r.primary_phone, r.working_area].filter(Boolean).join(' · ') || 'Worker Contact',
          meta: String(r.primary_category_name || ''),
        }));

        const total =
          customers.length +
          projects.length +
          quotations.length +
          agreements.length +
          documents.length +
          workers.length;

        return json({
          query: q,
          total,
          results: {customers, projects, quotations, agreements, documents, workers},
        });
      }

      // ---------------- CUSTOMERS ----------------
      if (pathname === '/api/customers' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const area = (searchParams.get('area') || '').trim();
        const status = (searchParams.get('status') || '').trim();
        const priority = (searchParams.get('priority') || '').trim();
        const includeArchived = (searchParams.get('archived') || '0') === '1';

        let sql = `SELECT * FROM customers WHERE 1=1`;
        const params: Array<string | number> = [];
        if (!includeArchived) sql += ` AND archived = 0`;
        if (q) {
          sql += ` AND (name LIKE ? OR phone LIKE ? OR alt_phone LIKE ? OR project_name LIKE ? OR address LIKE ? OR area_name LIKE ?)`;
          const like = `%${q}%`;
          params.push(like, like, like, like, like, like);
        }
        if (area && area !== 'All') {
          sql += ` AND (lower(area_name) = lower(?) OR lower(area_code) = lower(?))`;
          params.push(area, area);
        }
        if (status && status !== 'All') {
          sql += ` AND status = ?`;
          params.push(status);
        }
        if (priority && priority !== 'All') {
          sql += ` AND priority = ?`;
          params.push(priority);
        }
        sql += ` ORDER BY COALESCE(NULLIF(last_activity_at, ''), updated_at) DESC`;
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({customers: res.results});
      }

      if (pathname === '/api/customers/check-duplicate' && method === 'POST') {
        const allCustomers = await env.DB.prepare(
          `SELECT * FROM customers WHERE archived = 0 ORDER BY updated_at DESC`,
        ).all<Record<string, unknown>>();
        const matches = findCustomerDuplicateMatches(allCustomers.results, {
          name: String(body.name || ''),
          phone: String(body.phone || ''),
          alt_phone: String(body.alt_phone || ''),
          address: String(body.address || ''),
          excludeId: body.excludeId ? String(body.excludeId) : undefined,
        });
        return json({matches});
      }

      if (
        pathname.startsWith('/api/customers/') &&
        pathname.endsWith('/profile') &&
        method === 'GET'
      ) {
        const id = decodeURIComponent(
          pathname.slice('/api/customers/'.length, -'/profile'.length),
        );
        const customer = await env.DB.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first();
        if (!customer) return json({error: 'Customer not found.'}, 404);
        const [projects, siteVisits, quotations, agreements, followups, documents] =
          await Promise.all([
            env.DB.prepare(`SELECT * FROM projects WHERE customer_id = ? ORDER BY updated_at DESC`)
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT * FROM site_visits WHERE customer_id = ? ORDER BY visit_date DESC, updated_at DESC`,
            )
              .bind(id)
              .all(),
            env.DB.prepare(`SELECT * FROM quotations WHERE customer_id = ? ORDER BY updated_at DESC`)
              .bind(id)
              .all(),
            env.DB.prepare(`SELECT * FROM agreements WHERE customer_id = ? ORDER BY updated_at DESC`)
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT * FROM followups WHERE customer_id = ? ORDER BY due_date ASC, updated_at DESC`,
            )
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT * FROM documents WHERE customer_id = ? AND archived = 0 ORDER BY created_at DESC`,
            )
              .bind(id)
              .all(),
          ]);
        return json({
          customer,
          projects: projects.results,
          site_visits: siteVisits.results,
          quotations: quotations.results,
          agreements: agreements.results,
          followups: followups.results,
          documents: documents.results,
        });
      }

      if (pathname === '/api/customers' && method === 'POST') {
        const name = String(body.name || '').trim();
        if (!name) return json({error: 'Customer name is required.'}, 400);
        const phone = String(body.phone || '').trim();
        const altPhone = String(body.alt_phone || '').trim();
        const now = nowIso();
        const forceCreate = Boolean(body.forceCreate);

        if (!body.id && !forceCreate && (phone || altPhone)) {
          const normPhone = normalizeBdMobile(phone);
          const allCustomers = await env.DB.prepare(
            `SELECT * FROM customers WHERE archived = 0 ORDER BY updated_at DESC`,
          ).all<Record<string, unknown>>();
          const matches = findCustomerDuplicateMatches(allCustomers.results, {
            name,
            phone,
            alt_phone: altPhone,
            address: String(body.address || ''),
          });
          const exactSame = matches.find((m) => {
            const cPhone = normalizeBdMobile(String(m.customer.phone || ''));
            return (
              normPhone &&
              cPhone === normPhone &&
              String(m.customer.name || '').trim().toLowerCase() === name.toLowerCase()
            );
          });
          if (exactSame) {
            const existing = exactSame.customer;
            await env.DB.prepare(
              `UPDATE customers SET designation=?, attention=?, alt_phone=?, nid=?, father_name=?, address=?, area_name=?, project_name=?, area_code=?, customer_type=?, status=?, priority=?, notes=?, last_activity_at=?, updated_at=? WHERE id=?`,
            )
              .bind(
                String(body.designation || existing.designation || ''),
                String(body.attention || existing.attention || ''),
                String(altPhone || existing.alt_phone || ''),
                String(body.nid || existing.nid || ''),
                String(body.father_name || existing.father_name || ''),
                String(body.address || existing.address || ''),
                String(body.area_name || existing.area_name || ''),
                String(body.project_name || existing.project_name || ''),
                String(body.area_code || existing.area_code || ''),
                String(body.customer_type || existing.customer_type || 'Individual'),
                String(body.status || existing.status || 'Active'),
                String(body.priority || existing.priority || 'Normal'),
                String(body.notes || existing.notes || ''),
                now,
                now,
                String(existing.id),
              )
              .run();
            const updated = await env.DB.prepare(`SELECT * FROM customers WHERE id = ?`)
              .bind(String(existing.id))
              .first();
            return json({customer: updated, deduplicated: true});
          }
        }

        const id = String(body.id || makeId('cust'));
        const existingById = await env.DB.prepare(`SELECT * FROM customers WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (existingById) {
          await env.DB.prepare(
            `UPDATE customers SET name=?, designation=?, attention=?, phone=?, alt_phone=?, nid=?, father_name=?, address=?, area_name=?, project_name=?, area_code=?, customer_type=?, status=?, priority=?, notes=?, archived=?, last_activity_at=?, updated_at=? WHERE id=?`,
          )
            .bind(
              name,
              String(body.designation ?? existingById.designation ?? ''),
              String(body.attention ?? existingById.attention ?? ''),
              phone,
              altPhone,
              String(body.nid ?? existingById.nid ?? ''),
              String(body.father_name ?? existingById.father_name ?? ''),
              String(body.address ?? existingById.address ?? ''),
              String(body.area_name ?? existingById.area_name ?? ''),
              String(body.project_name ?? existingById.project_name ?? ''),
              String(body.area_code ?? existingById.area_code ?? ''),
              String(body.customer_type ?? existingById.customer_type ?? 'Individual'),
              String(body.status ?? existingById.status ?? 'Active'),
              String(body.priority ?? existingById.priority ?? 'Normal'),
              String(body.notes ?? existingById.notes ?? ''),
              body.archived !== undefined
                ? Number(Boolean(body.archived))
                : Number(existingById.archived || 0),
              now,
              now,
              id,
            )
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO customers (id, name, designation, attention, phone, alt_phone, nid, father_name, address, area_name, project_name, area_code, customer_type, status, priority, notes, last_activity_at, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              id,
              name,
              String(body.designation || ''),
              String(body.attention || ''),
              phone,
              altPhone,
              String(body.nid || ''),
              String(body.father_name || ''),
              String(body.address || ''),
              String(body.area_name || ''),
              String(body.project_name || ''),
              String(body.area_code || ''),
              String(body.customer_type || 'Individual'),
              String(body.status || 'Active'),
              String(body.priority || 'Normal'),
              String(body.notes || ''),
              now,
              Number(Boolean(body.archived)),
              now,
              now,
            )
            .run();
        }
        const customer = await env.DB.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first();
        return json({customer});
      }

      if (pathname.startsWith('/api/customers/') && method === 'DELETE') {
        const denied = requireAdmin();
        if (denied) return denied;
        const id = decodeURIComponent(pathname.slice('/api/customers/'.length));
        const linkedQt = await env.DB.prepare(
          `SELECT COUNT(*) as c FROM quotations WHERE customer_id = ?`,
        )
          .bind(id)
          .first<{c: number}>();
        const linkedAgr = await env.DB.prepare(
          `SELECT COUNT(*) as c FROM agreements WHERE customer_id = ?`,
        )
          .bind(id)
          .first<{c: number}>();
        if (Number(linkedQt?.c || 0) > 0 || Number(linkedAgr?.c || 0) > 0) {
          return json(
            {
              error:
                'This customer has linked quotations or agreements. Archive the customer instead of permanently deleting historical links.',
            },
            409,
          );
        }
        await env.DB.prepare(`DELETE FROM customers WHERE id = ?`).bind(id).run();
        return json({ok: true});
      }

      // ---------------- PROJECTS ----------------
      if (pathname === '/api/projects' && method === 'GET') {
        const customerId = (searchParams.get('customer_id') || '').trim();
        const q = (searchParams.get('q') || '').trim();
        let sql = `SELECT p.*, c.name as customer_name, c.phone as customer_phone FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.archived = 0`;
        const params: string[] = [];
        if (customerId) {
          sql += ` AND p.customer_id = ?`;
          params.push(customerId);
        }
        if (q) {
          sql += ` AND (p.name LIKE ? OR p.address LIKE ? OR p.area_name LIKE ? OR c.name LIKE ?)`;
          const like = `%${q}%`;
          params.push(like, like, like, like);
        }
        sql += ` ORDER BY p.updated_at DESC`;
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({projects: res.results});
      }

      if (pathname === '/api/projects' && method === 'POST') {
        const name = String(body.name || '').trim();
        if (!name) return json({error: 'Project name is required.'}, 400);
        const now = nowIso();
        const id = String(body.id || makeId('prj'));
        const customerId = body.customer_id ? String(body.customer_id) : null;
        const existing = await env.DB.prepare(`SELECT id FROM projects WHERE id = ?`).bind(id).first();
        if (existing) {
          await env.DB.prepare(
            `UPDATE projects SET customer_id=?, name=?, address=?, area_name=?, area_code=?, property_type=?, status=?, notes=?, archived=?, updated_at=? WHERE id=?`,
          )
            .bind(
              customerId,
              name,
              String(body.address || ''),
              String(body.area_name || ''),
              String(body.area_code || ''),
              String(body.property_type || ''),
              String(body.status || 'Active'),
              String(body.notes || ''),
              Number(Boolean(body.archived)),
              now,
              id,
            )
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO projects (id, customer_id, name, address, area_name, area_code, property_type, status, notes, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          )
            .bind(
              id,
              customerId,
              name,
              String(body.address || ''),
              String(body.area_name || ''),
              String(body.area_code || ''),
              String(body.property_type || ''),
              String(body.status || 'Active'),
              String(body.notes || ''),
              now,
              now,
            )
            .run();
        }
        await touchCustomerActivityD1(env.DB, customerId);
        const project = await env.DB.prepare(
          `SELECT p.*, c.name as customer_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.id = ?`,
        )
          .bind(id)
          .first();
        return json({project});
      }

      // ---------------- SITE VISITS ----------------
      if (pathname === '/api/site-visits' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const customerId = (searchParams.get('customer_id') || '').trim();
        const workerId = (searchParams.get('worker_id') || '').trim();
        const status = (searchParams.get('status') || '').trim();
        let sql = `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name
                   FROM site_visits sv
                   LEFT JOIN customers c ON c.id = sv.customer_id
                   LEFT JOIN projects p ON p.id = sv.project_id
                   LEFT JOIN workers w ON w.id = sv.worker_id
                   WHERE 1=1`;
        const params: string[] = [];
        if (customerId) {
          sql += ` AND sv.customer_id = ?`;
          params.push(customerId);
        }
        if (workerId) {
          sql += ` AND sv.worker_id = ?`;
          params.push(workerId);
        }
        if (status && status !== 'All') {
          sql += ` AND sv.status = ?`;
          params.push(status);
        }
        if (q) {
          sql += ` AND (sv.ref_number LIKE ? OR sv.site_address LIKE ? OR sv.inspector LIKE ? OR sv.category LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR w.full_name LIKE ?)`;
          const like = `%${q}%`;
          params.push(like, like, like, like, like, like, like);
        }
        sql += ` ORDER BY sv.visit_date DESC, sv.updated_at DESC`;
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({site_visits: res.results});
      }

      if (pathname === '/api/site-visits' && method === 'POST') {
        const now = nowIso();
        const dhakaToday = getDhakaDateStr();
        const visitDate = String(body.visit_date || dhakaToday);
        let refNumber = String(body.ref_number || '').trim();
        const id = String(body.id || '').trim();
        const customerId = body.customer_id ? String(body.customer_id) : null;
        const projectId = body.project_id ? String(body.project_id) : null;
        const workerId = body.worker_id ? String(body.worker_id) : null;

        if (id) {
          const existing = await env.DB.prepare(`SELECT id FROM site_visits WHERE id = ?`)
            .bind(id)
            .first();
          if (!existing) return json({error: 'Site visit not found.'}, 404);
          if (!refNumber) return json({error: 'Site visit reference number is required.'}, 400);
          const dupOther = await env.DB.prepare(
            `SELECT id FROM site_visits WHERE ref_number = ? AND id != ?`,
          )
            .bind(refNumber, id)
            .first();
          if (dupOther) {
            return json({error: 'Another site visit already uses that reference number.'}, 409);
          }
          await env.DB.prepare(
            `UPDATE site_visits SET customer_id=?, project_id=?, worker_id=?, ref_number=?, visit_date=?, site_address=?, purpose=?, inspector=?, category=?, observations=?, measurements=?, surface_conditions=?, recommendations=?, required_materials=?, next_action=?, followup_date=?, summary_report=?, detailed_report=?, status=?, updated_at=? WHERE id=?`,
          )
            .bind(
              customerId,
              projectId,
              workerId,
              refNumber,
              visitDate,
              String(body.site_address || ''),
              String(body.purpose || ''),
              String(body.inspector || ''),
              String(body.category || ''),
              String(body.observations || ''),
              String(body.measurements || ''),
              String(body.surface_conditions || ''),
              String(body.recommendations || ''),
              String(body.required_materials || ''),
              String(body.next_action || ''),
              String(body.followup_date || ''),
              String(body.summary_report || ''),
              String(body.detailed_report || ''),
              String(body.status || 'Completed'),
              now,
              id,
            )
            .run();
          await commitRefCounterD1(env.DB, {kind: 'site_visit', refNumber, dateStr: visitDate});
          await touchCustomerActivityD1(env.DB, customerId);
          const visit = await env.DB.prepare(
            `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name FROM site_visits sv LEFT JOIN customers c ON c.id = sv.customer_id LEFT JOIN projects p ON p.id = sv.project_id LEFT JOIN workers w ON w.id = sv.worker_id WHERE sv.id = ?`,
          )
            .bind(id)
            .first();
          return json({site_visit: visit});
        }

        const newId = makeId('sv');
        if (!refNumber) {
          refNumber = (await getNextRefCandidateD1(env.DB, {kind: 'site_visit', dateStr: visitDate}))
            .ref_number;
        } else {
          const dup = await env.DB.prepare(`SELECT id FROM site_visits WHERE ref_number = ?`)
            .bind(refNumber)
            .first();
          if (dup) {
            if (/^SV-\d{9,}$/.test(refNumber)) {
              refNumber = (
                await getNextRefCandidateD1(env.DB, {kind: 'site_visit', dateStr: visitDate})
              ).ref_number;
            } else {
              return json(
                {
                  error: `Duplicate site visit reference (${refNumber}). Please choose a unique reference.`,
                },
                409,
              );
            }
          }
        }

        await env.DB.prepare(
          `INSERT INTO site_visits (id, customer_id, project_id, worker_id, ref_number, visit_date, site_address, purpose, inspector, category, observations, measurements, surface_conditions, recommendations, required_materials, next_action, followup_date, summary_report, detailed_report, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            newId,
            customerId,
            projectId,
            workerId,
            refNumber,
            visitDate,
            String(body.site_address || ''),
            String(body.purpose || ''),
            String(body.inspector || ''),
            String(body.category || ''),
            String(body.observations || ''),
            String(body.measurements || ''),
            String(body.surface_conditions || ''),
            String(body.recommendations || ''),
            String(body.required_materials || ''),
            String(body.next_action || ''),
            String(body.followup_date || ''),
            String(body.summary_report || ''),
            String(body.detailed_report || ''),
            String(body.status || 'Completed'),
            now,
            now,
          )
          .run();

        await commitRefCounterD1(env.DB, {kind: 'site_visit', refNumber, dateStr: visitDate});

        const fuDate = String(body.followup_date || '').trim();
        if (fuDate && body.create_followup !== false) {
          await env.DB.prepare(
            `INSERT INTO followups (id, customer_id, project_id, site_visit_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Normal', ?, ?, ?, 'Pending', '', ?, ?)`,
          )
            .bind(
              makeId('fu'),
              customerId,
              projectId,
              newId,
              String(body.next_action || `Site visit follow-up (${refNumber})`),
              fuDate,
              String(body.purpose || 'Site inspection follow-up'),
              String(body.observations || ''),
              String(body.next_action || ''),
              now,
              now,
            )
            .run();
        }

        await touchCustomerActivityD1(env.DB, customerId);
        const created = await env.DB.prepare(
          `SELECT sv.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, w.full_name as worker_name FROM site_visits sv LEFT JOIN customers c ON c.id = sv.customer_id LEFT JOIN projects p ON p.id = sv.project_id LEFT JOIN workers w ON w.id = sv.worker_id WHERE sv.id = ?`,
        )
          .bind(newId)
          .first();
        return json({site_visit: created});
      }

      // ---------------- FOLLOW-UPS ----------------
      if (pathname === '/api/followups' && method === 'GET') {
        const status = (searchParams.get('status') || '').trim();
        const customerId = (searchParams.get('customer_id') || '').trim();
        let sql = `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no
                   FROM followups f
                   LEFT JOIN customers c ON c.id = f.customer_id
                   LEFT JOIN projects p ON p.id = f.project_id
                   LEFT JOIN quotations q ON q.id = f.quotation_id
                   WHERE 1=1`;
        const params: string[] = [];
        if (customerId) {
          sql += ` AND f.customer_id = ?`;
          params.push(customerId);
        }
        if (status && status !== 'All') {
          sql += ` AND f.status = ?`;
          params.push(status);
        }
        sql += ` ORDER BY CASE WHEN f.status = 'Pending' THEN 0 ELSE 1 END, f.due_date ASC, f.updated_at DESC`;
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({followups: res.results});
      }

      if (pathname === '/api/followups' && method === 'POST') {
        const title = String(body.title || body.next_action || '').trim();
        const dueDate = String(body.due_date || '').trim();
        if (!title || !dueDate) {
          return json({error: 'Follow-up title and due date are required.'}, 400);
        }
        const now = nowIso();
        const id = String(body.id || makeId('fu'));
        const customerId = body.customer_id ? String(body.customer_id) : null;
        const projectId = body.project_id ? String(body.project_id) : null;
        const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
        const quotationId = body.quotation_id ? String(body.quotation_id) : null;
        const agreementId = body.agreement_id ? String(body.agreement_id) : null;
        const status = String(body.status || 'Pending');
        const completedAt = status === 'Completed' ? String(body.completed_at || now) : '';

        const existing = await env.DB.prepare(`SELECT id FROM followups WHERE id = ?`)
          .bind(id)
          .first();
        if (existing) {
          await env.DB.prepare(
            `UPDATE followups SET customer_id=?, project_id=?, site_visit_id=?, quotation_id=?, agreement_id=?, title=?, due_date=?, priority=?, purpose=?, notes=?, next_action=?, status=?, completed_at=?, updated_at=? WHERE id=?`,
          )
            .bind(
              customerId,
              projectId,
              siteVisitId,
              quotationId,
              agreementId,
              title,
              dueDate,
              String(body.priority || 'Normal'),
              String(body.purpose || ''),
              String(body.notes || ''),
              String(body.next_action || ''),
              status,
              completedAt,
              now,
              id,
            )
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              id,
              customerId,
              projectId,
              siteVisitId,
              quotationId,
              agreementId,
              title,
              dueDate,
              String(body.priority || 'Normal'),
              String(body.purpose || ''),
              String(body.notes || ''),
              String(body.next_action || ''),
              status,
              completedAt,
              now,
              now,
            )
            .run();
        }
        await touchCustomerActivityD1(env.DB, customerId);
        const followup = await env.DB.prepare(
          `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no FROM followups f LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN projects p ON p.id = f.project_id LEFT JOIN quotations q ON q.id = f.quotation_id WHERE f.id = ?`,
        )
          .bind(id)
          .first();
        return json({followup});
      }

      if (
        pathname.startsWith('/api/followups/') &&
        pathname.endsWith('/status') &&
        method === 'PATCH'
      ) {
        const id = decodeURIComponent(pathname.slice('/api/followups/'.length, -'/status'.length));
        const status = String(body.status || '').trim();
        if (!['Pending', 'Completed', 'Cancelled'].includes(status)) {
          return json({error: 'Invalid follow-up status.'}, 400);
        }
        const existing = await env.DB.prepare(`SELECT * FROM followups WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Follow-up not found.'}, 404);
        const now = nowIso();
        const completedAt = status === 'Completed' ? now : '';
        await env.DB.prepare(
          `UPDATE followups SET status=?, completed_at=?, updated_at=? WHERE id=?`,
        )
          .bind(status, completedAt, now, id)
          .run();
        await touchCustomerActivityD1(env.DB, existing.customer_id as string | null);
        const updated = await env.DB.prepare(
          `SELECT f.*, c.name as customer_name, c.phone as customer_phone, p.name as project_name, q.quotation_no as quotation_no FROM followups f LEFT JOIN customers c ON c.id = f.customer_id LEFT JOIN projects p ON p.id = f.project_id LEFT JOIN quotations q ON q.id = f.quotation_id WHERE f.id = ?`,
        )
          .bind(id)
          .first();
        return json({followup: updated});
      }

      // ---------------- CENTRAL DOCUMENTS & R2 LIFECYCLE ----------------
      if (pathname === '/api/documents' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const customerId = (searchParams.get('customer_id') || '').trim();
        const projectId = (searchParams.get('project_id') || '').trim();
        const siteVisitId = (searchParams.get('site_visit_id') || '').trim();
        const quotationId = (searchParams.get('quotation_id') || '').trim();
        const agreementId = (searchParams.get('agreement_id') || '').trim();
        const workerId = (searchParams.get('worker_id') || '').trim();
        const category = (searchParams.get('category') || '').trim();
        const archived = (searchParams.get('archived') || '0') === '1';

        let sql = `SELECT DISTINCT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name
                   FROM documents d
                   LEFT JOIN customers c ON c.id = d.customer_id
                   LEFT JOIN projects p ON p.id = d.project_id
                   LEFT JOIN workers w ON w.id = d.worker_id
                   LEFT JOIN worker_documents wd ON wd.document_id = d.id
                   WHERE d.archived = ?`;
        const params: Array<string | number> = [archived ? 1 : 0];
        if (customerId) {
          sql += ` AND d.customer_id = ?`;
          params.push(customerId);
        }
        if (projectId) {
          sql += ` AND d.project_id = ?`;
          params.push(projectId);
        }
        if (siteVisitId) {
          sql += ` AND d.site_visit_id = ?`;
          params.push(siteVisitId);
        }
        if (quotationId) {
          sql += ` AND d.quotation_id = ?`;
          params.push(quotationId);
        }
        if (agreementId) {
          sql += ` AND d.agreement_id = ?`;
          params.push(agreementId);
        }
        if (workerId) {
          sql += ` AND (d.worker_id = ? OR wd.worker_id = ?)`;
          params.push(workerId, workerId);
        }
        if (category && category !== 'All') {
          sql += ` AND d.category = ?`;
          params.push(category);
        }
        if (q) {
          sql += ` AND (d.title LIKE ? OR d.file_name LIKE ? OR d.caption LIKE ? OR d.notes LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR w.full_name LIKE ?)`;
          const like = `%${q}%`;
          params.push(like, like, like, like, like, like, like);
        }
        sql += ` ORDER BY d.created_at DESC`;
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({documents: res.results});
      }

      if (pathname === '/api/documents' && method === 'POST') {
        if (!env.DOCS_BUCKET) {
          return json({error: 'Document object storage (DOCS_BUCKET) is not configured.'}, 503);
        }
        const rawName = sanitizeFileName(String(body.file_name || 'document'));
        const mimeType = resolveUploadMimeType(rawName, String(body.mime_type || ''));
        const base64Raw = String(body.content_base64 || '');
        if (!base64Raw) return json({error: 'File content is required.'}, 400);
        if (!isAllowedUpload(rawName, mimeType)) {
          return json(
            {
              error:
                'Unsupported or restricted file type. Allowed: Images, PDF, Word, Excel, CSV, Text, JSON.',
            },
            400,
          );
        }

        const bytes = base64ToBytes(base64Raw);
        if (!bytes.byteLength || bytes.byteLength > MAX_UPLOAD_BYTES) {
          return json(
            {
              error: `File size must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
            },
            400,
          );
        }

        const id = makeId('doc');
        const storedName = `${id}_${rawName}`;
        if (!isSafeStoredName(storedName)) {
          return json({error: 'Invalid filename.'}, 400);
        }

        const now = nowIso();
        const r2Key = buildR2DocKey(id, rawName);
        const sha256 = await computeSha256Hex(bytes);

        await env.DOCS_BUCKET.put(r2Key, bytes, {
          httpMetadata: {contentType: mimeType},
          customMetadata: {docId: id, sha256, originalName: rawName},
        });
        const headCheck = await env.DOCS_BUCKET.head(r2Key);
        if (!headCheck) {
          await env.DOCS_BUCKET.delete(r2Key).catch(() => {});
          return json({error: 'Failed to verify document upload in object storage.'}, 500);
        }

        const customerId = body.customer_id ? String(body.customer_id) : null;
        const projectId = body.project_id ? String(body.project_id) : null;
        const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
        const quotationId = body.quotation_id ? String(body.quotation_id) : null;
        const agreementId = body.agreement_id ? String(body.agreement_id) : null;
        const workerId = body.worker_id ? String(body.worker_id) : null;

        try {
          await env.DB.prepare(
            `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, storage_backend, r2_key, sha256, upload_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'r2', ?, ?, 'committed', ?, ?)`,
          )
            .bind(
              id,
              customerId,
              projectId,
              siteVisitId,
              quotationId,
              agreementId,
              workerId,
              String(body.category || 'General'),
              String(body.title || rawName),
              rawName,
              storedName,
              mimeType,
              bytes.byteLength,
              String(body.caption || ''),
              String(body.notes || ''),
              Number(Boolean(body.is_protected)),
              r2Key,
              sha256,
              now,
              now,
            )
            .run();
        } catch {
          // Roll back R2 object so orphans cannot leak when D1 write fails
          await env.DOCS_BUCKET.delete(r2Key).catch(() => {});
          return json({error: 'Failed to save document metadata.'}, 500);
        }

        if (workerId) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?)`,
          )
            .bind(workerId, id, now)
            .run();
        }
        await touchCustomerActivityD1(env.DB, customerId);
        const created = await env.DB.prepare(
          `SELECT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name FROM documents d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN workers w ON w.id = d.worker_id WHERE d.id = ?`,
        )
          .bind(id)
          .first();
        return json({document: created});
      }

      if (
        pathname.startsWith('/api/documents/') &&
        pathname.endsWith('/file') &&
        method === 'GET'
      ) {
        if (!env.DOCS_BUCKET) {
          return json({error: 'Document object storage (DOCS_BUCKET) is not configured.'}, 503);
        }
        const id = decodeURIComponent(pathname.slice('/api/documents/'.length, -'/file'.length));
        const doc = await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!doc) return json({error: 'Document not found.'}, 404);

        const storedName = String(doc.stored_name || '');
        if (!isSafeStoredName(storedName)) {
          return json({error: 'Invalid document storage reference.'}, 400);
        }
        const r2Key = String(doc.r2_key || '').trim() || `docs/${storedName}`;
        let obj = await env.DOCS_BUCKET.get(r2Key);
        if (!obj && doc.r2_key && r2Key !== `docs/${storedName}`) {
          obj = await env.DOCS_BUCKET.get(`docs/${storedName}`);
        }
        if (!obj) {
          return json({error: 'Document file missing from object storage.'}, 404);
        }

        const downloadRequested = (searchParams.get('download') || '0') === '1';
        const rawMime = String(doc.mime_type || 'application/octet-stream')
          .toLowerCase()
          .split(';')[0]
          .trim();
        const forceAttachment = downloadRequested || !INLINE_SAFE_MIMES.has(rawMime);
        const safeDownloadName = sanitizeFileName(String(doc.file_name || 'file'));

        const headers = new Headers();
        applyBaseHeaders(headers, {isApi: true, isInlineDocument: true});
        headers.set('Content-Type', rawMime || 'application/octet-stream');
        headers.set(
          'Content-Disposition',
          `${forceAttachment ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`,
        );
        return new Response(obj.body, {status: 200, headers});
      }

      if (pathname === '/api/documents/reconcile' && method === 'POST') {
        const denied = requireAdmin();
        if (denied) return denied;
        if (!env.DOCS_BUCKET) {
          return json({error: 'Document object storage (DOCS_BUCKET) is not configured.'}, 503);
        }
        const cleanupOrphans = Boolean(body.cleanupOrphans);
        const docsRes = await env.DB.prepare(
          `SELECT id, stored_name, r2_key, upload_status FROM documents`,
        ).all<{id: string; stored_name: string; r2_key: string; upload_status: string}>();

        const validKeys = new Set<string>();
        const missingIds: string[] = [];
        for (const d of docsRes.results) {
          const key = String(d.r2_key || '').trim() || `docs/${d.stored_name}`;
          validKeys.add(key);
          const head = await env.DOCS_BUCKET.head(key);
          if (!head) {
            missingIds.push(d.id);
            await env.DB.prepare(`UPDATE documents SET upload_status = 'missing' WHERE id = ?`)
              .bind(d.id)
              .run();
          } else if (d.upload_status !== 'committed') {
            await env.DB.prepare(`UPDATE documents SET upload_status = 'committed' WHERE id = ?`)
              .bind(d.id)
              .run();
          }
        }

        const orphanFiles: string[] = [];
        const deletedOrphans: string[] = [];
        let cursor: string | undefined;
        do {
          const listed = await env.DOCS_BUCKET.list({prefix: 'docs/', cursor});
          for (const obj of listed.objects) {
            if (!validKeys.has(obj.key)) {
              orphanFiles.push(obj.key);
              if (cleanupOrphans) {
                await env.DOCS_BUCKET.delete(obj.key);
                deletedOrphans.push(obj.key);
              }
            }
          }
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);

        return json({ok: true, missingIds, orphanFiles, deletedOrphans});
      }

      if (pathname.startsWith('/api/documents/') && !pathname.endsWith('/file') && method === 'PATCH') {
        const id = decodeURIComponent(pathname.slice('/api/documents/'.length));
        const existing = await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Document not found.'}, 404);
        const now = nowIso();
        const nextWorkerId =
          body.worker_id !== undefined
            ? body.worker_id
              ? String(body.worker_id)
              : null
            : (existing.worker_id as string | null);
        await env.DB.prepare(
          `UPDATE documents SET title=?, category=?, customer_id=?, project_id=?, site_visit_id=?, quotation_id=?, agreement_id=?, worker_id=?, caption=?, notes=?, archived=?, updated_at=? WHERE id=?`,
        )
          .bind(
            String(body.title ?? existing.title ?? ''),
            String(body.category ?? existing.category ?? 'General'),
            body.customer_id !== undefined
              ? body.customer_id
                ? String(body.customer_id)
                : null
              : (existing.customer_id as string | null),
            body.project_id !== undefined
              ? body.project_id
                ? String(body.project_id)
                : null
              : (existing.project_id as string | null),
            body.site_visit_id !== undefined
              ? body.site_visit_id
                ? String(body.site_visit_id)
                : null
              : (existing.site_visit_id as string | null),
            body.quotation_id !== undefined
              ? body.quotation_id
                ? String(body.quotation_id)
                : null
              : (existing.quotation_id as string | null),
            body.agreement_id !== undefined
              ? body.agreement_id
                ? String(body.agreement_id)
                : null
              : (existing.agreement_id as string | null),
            nextWorkerId,
            String(body.caption ?? existing.caption ?? ''),
            String(body.notes ?? existing.notes ?? ''),
            body.archived !== undefined
              ? Number(Boolean(body.archived))
              : Number(existing.archived || 0),
            now,
            id,
          )
          .run();
        if (body.worker_id !== undefined) {
          await env.DB.prepare(`DELETE FROM worker_documents WHERE document_id = ?`).bind(id).run();
          if (nextWorkerId) {
            await env.DB.prepare(
              `INSERT OR IGNORE INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?)`,
            )
              .bind(nextWorkerId, id, now)
              .run();
          }
        }
        const updated = await env.DB.prepare(
          `SELECT d.*, c.name as customer_name, p.name as project_name, w.full_name as worker_name FROM documents d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN workers w ON w.id = d.worker_id WHERE d.id = ?`,
        )
          .bind(id)
          .first();
        return json({document: updated});
      }

      if (pathname.startsWith('/api/documents/') && method === 'DELETE') {
        const denied = requireAdmin();
        if (denied) return denied;
        const id = decodeURIComponent(pathname.slice('/api/documents/'.length));
        const existing = await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Document not found.'}, 404);
        if (Number(existing.is_protected) === 1) {
          return json(
            {error: 'Protected business record cannot be permanently deleted. Archive it instead.'},
            403,
          );
        }
        if (existing.quotation_id) {
          const qt = await env.DB.prepare(`SELECT status FROM quotations WHERE id = ?`)
            .bind(String(existing.quotation_id))
            .first<{status: string}>();
          if (qt && (qt.status === 'Final' || qt.status === 'Approved')) {
            return json(
              {
                error:
                  'Documents attached to Final or Approved quotations cannot be permanently deleted. Archive instead.',
              },
              403,
            );
          }
        }
        if (existing.agreement_id) {
          const agr = await env.DB.prepare(`SELECT status FROM agreements WHERE id = ?`)
            .bind(String(existing.agreement_id))
            .first<{status: string}>();
          if (agr && (agr.status === 'Final' || agr.status === 'Approved')) {
            return json(
              {
                error:
                  'Documents attached to Final or Approved agreements cannot be permanently deleted. Archive instead.',
              },
              403,
            );
          }
        }
        const r2Key = String(existing.r2_key || '').trim();
        if (env.DOCS_BUCKET && r2Key) {
          await env.DOCS_BUCKET.delete(r2Key).catch(() => {});
        }
        await env.DB.prepare(`DELETE FROM documents WHERE id = ?`).bind(id).run();
        return json({ok: true});
      }

      // ---------------- REFERENCE NUMBER GENERATOR ----------------
      if (pathname === '/api/next-ref' && method === 'GET') {
        const candidate = await getNextRefCandidateD1(env.DB, {
          kind: searchParams.get('kind') || 'quotation',
          areaCode: searchParams.get('areaCode') || 'cc',
          dateStr: searchParams.get('date') || getDhakaDateStr(),
        });
        return json(
          candidate.quotation_no
            ? {ref_number: candidate.ref_number, quotation_no: candidate.quotation_no}
            : {ref_number: candidate.ref_number},
        );
      }

      // ---------------- QUOTATIONS ----------------
      if (pathname === '/api/quotations' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const status = (searchParams.get('status') || '').trim();
        const dateFrom = (searchParams.get('dateFrom') || '').trim();
        const dateTo = (searchParams.get('dateTo') || '').trim();
        const customerId = (searchParams.get('customer_id') || '').trim();

        let sql = `SELECT * FROM quotations WHERE archived = 0`;
        const params: string[] = [];
        if (customerId) {
          sql += ` AND customer_id = ?`;
          params.push(customerId);
        }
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
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({quotations: res.results});
      }

      if (
        pathname.startsWith('/api/quotations/') &&
        !pathname.endsWith('/status') &&
        method === 'GET'
      ) {
        const id = decodeURIComponent(pathname.slice('/api/quotations/'.length));
        const quotation = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`)
          .bind(id)
          .first();
        if (!quotation) return json({error: 'Quotation not found.'}, 404);
        const vers = await env.DB.prepare(
          `SELECT * FROM quotation_versions WHERE quotation_id = ? ORDER BY version_number DESC`,
        )
          .bind(id)
          .all<Record<string, unknown>>();
        return json({
          quotation,
          versions: vers.results.map((v) => ({
            ...v,
            answers: parseJsonSafe(v.answers_json, {}),
            boq_rows: parseJsonSafe(v.boq_rows_json, []),
            extra_config: parseJsonSafe(v.extra_config_json, {}),
            settings_snapshot: parseJsonSafe(v.settings_snapshot_json, null),
          })),
        });
      }

      if (pathname === '/api/quotations' && method === 'POST') {
        const refNumber = String(body.ref_number || '').trim();
        const quotationNo = String(body.quotation_no || '').trim();
        if (!refNumber || !quotationNo) {
          return json({error: 'Reference number and Quotation No. are required.'}, 400);
        }

        const now = nowIso();
        const dhakaToday = getDhakaDateStr();
        const quotationId = String(body.id || '').trim();
        const answers = (body.answers && typeof body.answers === 'object'
          ? body.answers
          : {}) as Record<string, unknown>;
        const boqRows = Array.isArray(body.boq_rows) ? body.boq_rows : [];
        const extraConfig = (body.extra_config && typeof body.extra_config === 'object'
          ? body.extra_config
          : {}) as Record<string, unknown>;
        const v2Checklist = (extraConfig.v2Checklist && typeof extraConfig.v2Checklist === 'object'
          ? extraConfig.v2Checklist
          : {}) as Record<string, unknown>;
        const clientName = String(body.client_name || answers.client || '').trim();
        const phone = String(body.phone || answers.phone || '').trim();
        const projectName = String(body.project_name || answers.project || '').trim();
        const quoteDate = String(body.quote_date || answers.qdate || dhakaToday);
        const status = String(body.status || 'Draft');
        if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
          return json({error: 'Invalid quotation status.'}, 400);
        }
        const language = String(body.language || 'English');
        const lengthMode = String(body.length_mode || 'Full');
        const formatPref = String(body.format_pref || 'Both');
        const versionNote = String(body.version_note || '').trim();
        const projectId = body.project_id ? String(body.project_id) : null;
        const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
        const followupDate = String(body.followup_date || v2Checklist.followupDate || '').trim();
        const nextAction = String(body.next_action || v2Checklist.nextAction || '').trim();

        const settingsSnapshotJson = await readDocSettingsSnapshotD1(env.DB, body.settings_snapshot);

        // Safe BD customer match (fill-empty-only)
        let customerId = body.customer_id ? String(body.customer_id) : null;
        if (!customerId && clientName) {
          const candidates = await env.DB.prepare(
            `SELECT * FROM customers WHERE archived = 0`,
          ).all<Record<string, unknown>>();
          const matched = matchCustomerFromCandidates(candidates.results, {
            name: clientName,
            phone,
            address: String(answers.address || ''),
          });
          if (matched) {
            customerId = String(matched.id);
            await env.DB.prepare(
              `UPDATE customers
               SET address = CASE WHEN TRIM(COALESCE(address, '')) = '' THEN ? ELSE address END,
                   project_name = CASE WHEN TRIM(COALESCE(project_name, '')) = '' THEN ? ELSE project_name END,
                   last_activity_at = ?,
                   updated_at = ?
               WHERE id = ?`,
            )
              .bind(String(answers.address || ''), projectName, now, now, customerId)
              .run();
          } else {
            customerId = makeId('cust');
            await env.DB.prepare(
              `INSERT INTO customers (id, name, phone, address, area_name, project_name, area_code, status, priority, last_activity_at, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', 'Normal', ?, 0, ?, ?)`,
            )
              .bind(
                customerId,
                clientName,
                phone,
                String(answers.address || ''),
                String(v2Checklist.locationSlug || ''),
                projectName,
                String(answers.code || ''),
                now,
                now,
                now,
              )
              .run();
          }
        } else if (customerId) {
          await touchCustomerActivityD1(env.DB, customerId);
        }

        if (!quotationId) {
          const dup = await env.DB.prepare(
            `SELECT id, ref_number, quotation_no FROM quotations WHERE ref_number = ? OR quotation_no = ?`,
          )
            .bind(refNumber, quotationNo)
            .first<{id: string; ref_number: string; quotation_no: string}>();
          if (dup) {
            return json(
              {
                error: `Duplicate reference detected (${dup.ref_number} / ${dup.quotation_no}). Please use a unique reference number.`,
              },
              409,
            );
          }

          const newId = makeId('qt');
          const verId = makeId('qtv');
          await env.DB.prepare(
            `INSERT INTO quotations (id, ref_number, quotation_no, customer_id, project_id, site_visit_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, followup_date, next_action, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
          )
            .bind(
              newId,
              refNumber,
              quotationNo,
              customerId,
              projectId,
              siteVisitId,
              clientName,
              phone,
              projectName,
              quoteDate,
              status,
              language,
              lengthMode,
              formatPref,
              followupDate,
              nextAction,
              now,
              now,
            )
            .run();

          await env.DB.prepare(
            `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, settings_snapshot_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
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
              settingsSnapshotJson,
              versionNote || 'Initial version',
              now,
            )
            .run();

          await commitRefCounterD1(env.DB, {
            kind: 'quotation',
            refNumber,
            quotationNo,
            dateStr: quoteDate,
          });

          if (followupDate) {
            await env.DB.prepare(
              `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Normal', 'Quotation Follow-up', ?, ?, 'Pending', '', ?, ?)`,
            )
              .bind(
                makeId('fu'),
                customerId,
                projectId,
                siteVisitId,
                newId,
                nextAction || `Follow up on ${quotationNo} (${clientName || 'Client'})`,
                followupDate,
                String(v2Checklist.followupNotes || ''),
                nextAction,
                now,
                now,
              )
              .run();
          }

          if (siteVisitId) {
            await env.DB.prepare(`UPDATE site_visits SET status = 'Quoted', updated_at = ? WHERE id = ?`)
              .bind(now, siteVisitId)
              .run();
          }

          const created = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`)
            .bind(newId)
            .first();
          return json({quotation: created, version_number: 1});
        }

        const existing = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`)
          .bind(quotationId)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Quotation not found.'}, 404);

        const dupOther = await env.DB.prepare(
          `SELECT id FROM quotations WHERE (ref_number = ? OR quotation_no = ?) AND id != ?`,
        )
          .bind(refNumber, quotationNo, quotationId)
          .first();
        if (dupOther) {
          return json(
            {error: 'Another quotation already uses that reference number or quotation number.'},
            409,
          );
        }

        const maxRow = await env.DB.prepare(
          `SELECT MAX(version_number) as max_v FROM quotation_versions WHERE quotation_id = ?`,
        )
          .bind(quotationId)
          .first<{max_v: number | null}>();
        const nextVersion = Number(maxRow?.max_v || 0) + 1;

        await env.DB.prepare(
          `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, settings_snapshot_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            makeId('qtv'),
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
            settingsSnapshotJson,
            versionNote || `Edited version ${nextVersion}`,
            now,
          )
          .run();

        await env.DB.prepare(
          `UPDATE quotations SET ref_number=?, quotation_no=?, customer_id=?, project_id=?, site_visit_id=?, client_name=?, phone=?, project_name=?, quote_date=?, status=?, language=?, length_mode=?, format_pref=?, followup_date=?, next_action=?, current_version=?, updated_at=? WHERE id=?`,
        )
          .bind(
            refNumber,
            quotationNo,
            customerId,
            projectId,
            siteVisitId,
            clientName,
            phone,
            projectName,
            quoteDate,
            status,
            language,
            lengthMode,
            formatPref,
            followupDate,
            nextAction,
            nextVersion,
            now,
            quotationId,
          )
          .run();

        await commitRefCounterD1(env.DB, {
          kind: 'quotation',
          refNumber,
          quotationNo,
          dateStr: quoteDate,
        });

        if (followupDate) {
          const existingFu = await env.DB.prepare(
            `SELECT id FROM followups WHERE quotation_id = ? AND status = 'Pending'`,
          )
            .bind(quotationId)
            .first<{id: string}>();
          if (existingFu) {
            await env.DB.prepare(
              `UPDATE followups SET customer_id=?, project_id=?, site_visit_id=?, title=?, due_date=?, next_action=?, notes=?, updated_at=? WHERE id=?`,
            )
              .bind(
                customerId,
                projectId,
                siteVisitId,
                nextAction || `Follow up on ${quotationNo} (${clientName || 'Client'})`,
                followupDate,
                nextAction,
                String(v2Checklist.followupNotes || ''),
                now,
                existingFu.id,
              )
              .run();
          } else {
            await env.DB.prepare(
              `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Normal', 'Quotation Follow-up', ?, ?, 'Pending', '', ?, ?)`,
            )
              .bind(
                makeId('fu'),
                customerId,
                projectId,
                siteVisitId,
                quotationId,
                nextAction || `Follow up on ${quotationNo} (${clientName || 'Client'})`,
                followupDate,
                String(v2Checklist.followupNotes || ''),
                nextAction,
                now,
                now,
              )
              .run();
          }
        }

        const updated = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`)
          .bind(quotationId)
          .first();
        return json({quotation: updated, version_number: nextVersion});
      }

      if (
        pathname.startsWith('/api/quotations/') &&
        pathname.endsWith('/status') &&
        method === 'PATCH'
      ) {
        const id = decodeURIComponent(pathname.slice('/api/quotations/'.length, -'/status'.length));
        const status = String(body.status || '').trim();
        const existing = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Quotation not found.'}, 404);
        const transition = checkStatusTransitionAllowed(String(existing.status || 'Draft'), status);
        if (transition.allowed === false) {
          return json({error: transition.error}, transition.statusCode);
        }
        const now = nowIso();
        await env.DB.prepare(`UPDATE quotations SET status = ?, updated_at = ? WHERE id = ?`)
          .bind(status, now, id)
          .run();
        await env.DB.prepare(
          `UPDATE quotation_versions SET status = ? WHERE quotation_id = ? AND version_number = ?`,
        )
          .bind(status, id, Number(existing.current_version))
          .run();
        await touchCustomerActivityD1(env.DB, existing.customer_id as string | null);
        const updated = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`).bind(id).first();
        return json({quotation: updated});
      }

      // ---------------- AGREEMENTS ----------------
      if (pathname === '/api/agreements' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const status = (searchParams.get('status') || '').trim();
        const dateFrom = (searchParams.get('dateFrom') || '').trim();
        const dateTo = (searchParams.get('dateTo') || '').trim();
        const category = (searchParams.get('category') || '').trim();
        const customerId = (searchParams.get('customer_id') || '').trim();

        let sql = `SELECT * FROM agreements WHERE archived = 0`;
        const params: string[] = [];
        if (category && category !== 'all') {
          sql += ` AND COALESCE(agreement_category, 'customer') = ?`;
          params.push(category);
        }
        if (customerId) {
          sql += ` AND customer_id = ?`;
          params.push(customerId);
        }
        if (q) {
          sql += ` AND (ref_number LIKE ? OR quotation_ref LIKE ? OR client_name LIKE ? OR phone LIKE ? OR project_name LIKE ? OR painter_name LIKE ?)`;
          const like = `%${q}%`;
          params.push(like, like, like, like, like, like);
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
        const res = await env.DB.prepare(sql).bind(...params).all();
        return json({agreements: res.results});
      }

      if (
        pathname.startsWith('/api/agreements/') &&
        !pathname.endsWith('/status') &&
        method === 'GET'
      ) {
        const id = decodeURIComponent(pathname.slice('/api/agreements/'.length));
        const agreement = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`)
          .bind(id)
          .first();
        if (!agreement) return json({error: 'Agreement not found.'}, 404);
        const vers = await env.DB.prepare(
          `SELECT * FROM agreement_versions WHERE agreement_id = ? ORDER BY version_number DESC`,
        )
          .bind(id)
          .all<Record<string, unknown>>();
        return json({
          agreement,
          versions: vers.results.map((v) => ({
            ...v,
            data: parseJsonSafe(v.data_json, {}),
            clauses: parseJsonSafe(v.clauses_json, []),
            settings_snapshot: parseJsonSafe(v.settings_snapshot_json, null),
          })),
        });
      }

      if (pathname === '/api/agreements' && method === 'POST') {
        const refNumber = String(body.ref_number || '').trim();
        if (!refNumber) return json({error: 'Agreement reference number is required.'}, 400);

        const now = nowIso();
        const dhakaToday = getDhakaDateStr();
        const agreementId = String(body.id || '').trim();
        const data = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<
          string,
          unknown
        >;
        const clauses = Array.isArray(body.clauses) ? body.clauses : [];
        const agreementCategory =
          String(body.agreement_category || data.agreementCategory || 'customer') === 'painter'
            ? 'painter'
            : 'customer';
        const clientName = String(body.client_name || data.firstPartyName || '').trim();
        const phone = String(body.phone || data.firstPartyPhone || '').trim();
        const projectName = String(body.project_name || data.projectName || '').trim();
        const agreementDate = String(body.agreement_date || data.agreementDate || dhakaToday);
        const status = String(body.status || 'Draft');
        if (!['Draft', 'Final', 'Approved', 'Rejected'].includes(status)) {
          return json({error: 'Invalid agreement status.'}, 400);
        }
        const language = String(body.language || 'Bangla');
        const pageSetup = String(body.page_setup || 'stamp_paper');
        const quotationId = body.quotation_id ? String(body.quotation_id) : null;
        const quotationRef = String(body.quotation_ref || data.quotationRef || '');
        const quotationVersion = body.quotation_version ? Number(body.quotation_version) : null;
        const customerId = body.customer_id ? String(body.customer_id) : null;
        const projectId = body.project_id ? String(body.project_id) : null;
        const workerId = body.worker_id
          ? String(body.worker_id)
          : data.workerId
            ? String(data.workerId)
            : null;
        const painterName = String(body.painter_name || data.painterName || '');
        const painterPhone = String(body.painter_phone || data.painterPhone || '');
        const workType = String(body.work_type || data.painterWorkType || '');
        const versionNote = String(body.version_note || '').trim();
        const refKind = agreementCategory === 'painter' ? 'painter_agreement' : 'agreement';

        const settingsSnapshotJson = await readDocSettingsSnapshotD1(env.DB, body.settings_snapshot);

        if (!agreementId) {
          const dup = await env.DB.prepare(
            `SELECT id, ref_number FROM agreements WHERE ref_number = ?`,
          )
            .bind(refNumber)
            .first<{ref_number: string}>();
          if (dup) {
            return json(
              {error: `Duplicate agreement reference (${dup.ref_number}). Please choose a unique reference.`},
              409,
            );
          }
          const newId = makeId('agr');
          await env.DB.prepare(
            `INSERT INTO agreements (id, ref_number, agreement_category, quotation_id, quotation_ref, quotation_version, customer_id, project_id, worker_id, client_name, phone, project_name, painter_name, painter_phone, work_type, agreement_date, status, language, page_setup, archived, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
          )
            .bind(
              newId,
              refNumber,
              agreementCategory,
              quotationId,
              quotationRef,
              quotationVersion,
              customerId,
              projectId,
              workerId,
              clientName,
              phone,
              projectName,
              painterName,
              painterPhone,
              workType,
              agreementDate,
              status,
              language,
              pageSetup,
              now,
              now,
            )
            .run();

          await env.DB.prepare(
            `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, settings_snapshot_json, version_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              makeId('agrv'),
              newId,
              refNumber,
              agreementDate,
              status,
              language,
              pageSetup,
              JSON.stringify(data),
              JSON.stringify(clauses),
              settingsSnapshotJson,
              versionNote || 'Initial version',
              now,
            )
            .run();

          await commitRefCounterD1(env.DB, {kind: refKind, refNumber, dateStr: agreementDate});
          await touchCustomerActivityD1(env.DB, customerId);
          const created = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`)
            .bind(newId)
            .first();
          return json({agreement: created, version_number: 1});
        }

        const existing = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`)
          .bind(agreementId)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Agreement not found.'}, 404);

        const dupOther = await env.DB.prepare(
          `SELECT id FROM agreements WHERE ref_number = ? AND id != ?`,
        )
          .bind(refNumber, agreementId)
          .first();
        if (dupOther) {
          return json({error: 'Another agreement already uses that reference number.'}, 409);
        }

        const maxRow = await env.DB.prepare(
          `SELECT MAX(version_number) as max_v FROM agreement_versions WHERE agreement_id = ?`,
        )
          .bind(agreementId)
          .first<{max_v: number | null}>();
        const nextVersion = Number(maxRow?.max_v || 0) + 1;

        await env.DB.prepare(
          `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, settings_snapshot_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            makeId('agrv'),
            agreementId,
            nextVersion,
            refNumber,
            agreementDate,
            status,
            language,
            pageSetup,
            JSON.stringify(data),
            JSON.stringify(clauses),
            settingsSnapshotJson,
            versionNote || `Edited version ${nextVersion}`,
            now,
          )
          .run();

        await env.DB.prepare(
          `UPDATE agreements SET ref_number=?, agreement_category=?, quotation_id=?, quotation_ref=?, quotation_version=?, customer_id=?, project_id=?, worker_id=?, client_name=?, phone=?, project_name=?, painter_name=?, painter_phone=?, work_type=?, agreement_date=?, status=?, language=?, page_setup=?, current_version=?, updated_at=? WHERE id=?`,
        )
          .bind(
            refNumber,
            agreementCategory,
            quotationId,
            quotationRef,
            quotationVersion,
            customerId,
            projectId,
            workerId,
            clientName,
            phone,
            projectName,
            painterName,
            painterPhone,
            workType,
            agreementDate,
            status,
            language,
            pageSetup,
            nextVersion,
            now,
            agreementId,
          )
          .run();

        await commitRefCounterD1(env.DB, {kind: refKind, refNumber, dateStr: agreementDate});
        await touchCustomerActivityD1(env.DB, customerId);
        const updated = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`)
          .bind(agreementId)
          .first();
        return json({agreement: updated, version_number: nextVersion});
      }

      if (
        pathname.startsWith('/api/agreements/') &&
        pathname.endsWith('/status') &&
        method === 'PATCH'
      ) {
        const id = decodeURIComponent(pathname.slice('/api/agreements/'.length, -'/status'.length));
        const status = String(body.status || '').trim();
        const existing = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Agreement not found.'}, 404);
        const transition = checkStatusTransitionAllowed(String(existing.status || 'Draft'), status);
        if (transition.allowed === false) {
          return json({error: transition.error}, transition.statusCode);
        }
        const now = nowIso();
        await env.DB.prepare(`UPDATE agreements SET status = ?, updated_at = ? WHERE id = ?`)
          .bind(status, now, id)
          .run();
        await env.DB.prepare(
          `UPDATE agreement_versions SET status = ? WHERE agreement_id = ? AND version_number = ?`,
        )
          .bind(status, id, Number(existing.current_version))
          .run();
        await touchCustomerActivityD1(env.DB, existing.customer_id as string | null);
        const updated = await env.DB.prepare(`SELECT * FROM agreements WHERE id = ?`).bind(id).first();
        return json({agreement: updated});
      }

      // ---------------- WORKER CONTACT BOOK ----------------
      if (pathname === '/api/worker-categories' && method === 'GET') {
        const res = await env.DB.prepare(
          `SELECT wc.*,
                  (
                    SELECT COUNT(DISTINCT w.id)
                    FROM workers w
                    LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
                    WHERE w.archived = 0 AND (w.primary_category_id = wc.id OR wcl.category_id = wc.id)
                  ) as worker_count
           FROM worker_categories wc
           ORDER BY wc.sort_order ASC, wc.name ASC`,
        ).all();
        return json({categories: res.results});
      }

      if (pathname === '/api/worker-categories' && method === 'POST') {
        const name = String(body.name || '').trim();
        if (!name || name.length > 80) {
          return json({error: 'Category name is required (max 80 characters).'}, 400);
        }
        const existing = await env.DB.prepare(
          `SELECT * FROM worker_categories WHERE lower(name) = lower(?)`,
        )
          .bind(name)
          .first();
        if (existing) return json({error: `Category "${name}" already exists.`}, 409);
        const maxOrder = await env.DB.prepare(
          `SELECT MAX(sort_order) as m FROM worker_categories`,
        ).first<{m: number | null}>();
        const now = nowIso();
        const id = makeId('wcat');
        await env.DB.prepare(
          `INSERT INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`,
        )
          .bind(id, name, (maxOrder?.m || 14) + 1, now, now)
          .run();
        const created = await env.DB.prepare(
          `SELECT *, 0 as worker_count FROM worker_categories WHERE id = ?`,
        )
          .bind(id)
          .first();
        return json({category: created});
      }

      if (pathname.startsWith('/api/worker-categories/') && method === 'PATCH') {
        const id = decodeURIComponent(pathname.slice('/api/worker-categories/'.length)).trim();
        const name = String(body.name || '').trim();
        if (!name || name.length > 80) {
          return json({error: 'Valid category name is required.'}, 400);
        }
        const existing = await env.DB.prepare(`SELECT * FROM worker_categories WHERE id = ?`)
          .bind(id)
          .first();
        if (!existing) return json({error: 'Category not found.'}, 404);
        const dup = await env.DB.prepare(
          `SELECT id FROM worker_categories WHERE lower(name) = lower(?) AND id != ?`,
        )
          .bind(name, id)
          .first();
        if (dup) return json({error: `Another category is already named "${name}".`}, 409);
        const now = nowIso();
        await env.DB.prepare(`UPDATE worker_categories SET name = ?, updated_at = ? WHERE id = ?`)
          .bind(name, now, id)
          .run();
        await env.DB.prepare(
          `UPDATE workers SET primary_category_name = ?, updated_at = ? WHERE primary_category_id = ?`,
        )
          .bind(name, now, id)
          .run();
        const updated = await env.DB.prepare(
          `SELECT wc.*,
                  (
                    SELECT COUNT(DISTINCT w.id)
                    FROM workers w
                    LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
                    WHERE w.archived = 0 AND (w.primary_category_id = wc.id OR wcl.category_id = wc.id)
                  ) as worker_count
           FROM worker_categories wc WHERE wc.id = ?`,
        )
          .bind(id)
          .first();
        return json({category: updated});
      }

      if (pathname === '/api/workers' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const categoryId = (searchParams.get('category_id') || '').trim();
        const availability = (searchParams.get('availability') || '').trim();
        const area = (searchParams.get('area') || '').trim();
        const expRange = (searchParams.get('experience') || '').trim();
        const favoritesOnly = (searchParams.get('favorites') || '0') === '1';
        const includeArchived = (searchParams.get('archived') || '0') === '1';
        const sortBy = (searchParams.get('sort') || 'recent').trim();

        let sql = `SELECT DISTINCT w.*, c.name as linked_customer_name
                   FROM workers w
                   LEFT JOIN customers c ON c.id = w.linked_customer_id
                   LEFT JOIN worker_category_links wcl ON wcl.worker_id = w.id
                   LEFT JOIN worker_categories wc ON wc.id = wcl.category_id
                   LEFT JOIN worker_skills ws ON ws.worker_id = w.id
                   WHERE w.archived = ?`;
        const params: Array<string | number> = [includeArchived ? 1 : 0];
        if (categoryId && categoryId !== 'All') {
          sql += ` AND (w.primary_category_id = ? OR wcl.category_id = ?)`;
          params.push(categoryId, categoryId);
        }
        if (availability && availability !== 'All') {
          sql += ` AND w.availability_status = ?`;
          params.push(availability);
        }
        if (area && area !== 'All') {
          sql += ` AND lower(w.working_area) = lower(?)`;
          params.push(area);
        }
        if (favoritesOnly) sql += ` AND w.is_favorite = 1`;
        if (expRange === '0-2') sql += ` AND w.years_experience IS NOT NULL AND w.years_experience <= 2`;
        else if (expRange === '3-5')
          sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 2 AND w.years_experience <= 5`;
        else if (expRange === '6-10')
          sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 5 AND w.years_experience <= 10`;
        else if (expRange === '10+')
          sql += ` AND w.years_experience IS NOT NULL AND w.years_experience > 10`;
        if (q) {
          const like = `%${q}%`;
          const normQ = normalizeBdMobile(q);
          if (normQ && normQ.length >= 4) {
            sql += ` AND (w.full_name LIKE ? OR w.primary_phone LIKE ? OR w.alt_phone LIKE ? OR w.whatsapp_number LIKE ? OR w.normalized_primary_phone LIKE ? OR w.normalized_alt_phone LIKE ? OR w.primary_category_name LIKE ? OR wc.name LIKE ? OR ws.skill_name LIKE ? OR w.working_area LIKE ? OR w.specialization LIKE ?)`;
            const normLike = `%${normQ}%`;
            params.push(like, like, like, like, normLike, normLike, like, like, like, like, like);
          } else {
            sql += ` AND (w.full_name LIKE ? OR w.primary_phone LIKE ? OR w.alt_phone LIKE ? OR w.whatsapp_number LIKE ? OR w.primary_category_name LIKE ? OR wc.name LIKE ? OR ws.skill_name LIKE ? OR w.working_area LIKE ? OR w.specialization LIKE ?)`;
            params.push(like, like, like, like, like, like, like, like, like);
          }
        }
        if (sortBy === 'name' || sortBy === 'alpha') sql += ` ORDER BY w.full_name COLLATE NOCASE ASC`;
        else if (sortBy === 'category')
          sql += ` ORDER BY w.primary_category_name COLLATE NOCASE ASC, w.full_name COLLATE NOCASE ASC`;
        else if (sortBy === 'contacted')
          sql += ` ORDER BY COALESCE(NULLIF(w.last_contacted_at, ''), '') DESC, w.updated_at DESC`;
        else if (sortBy === 'viewed')
          sql += ` ORDER BY COALESCE(NULLIF(w.last_viewed_at, ''), '') DESC, w.updated_at DESC`;
        else sql += ` ORDER BY w.created_at DESC`;

        const res = await env.DB.prepare(sql).bind(...params).all<Record<string, unknown>>();
        return json({workers: await hydrateWorkersD1(env.DB, res.results)});
      }

      if (pathname === '/api/workers/check-duplicates' && method === 'POST') {
        const items = Array.isArray(body.items)
          ? (body.items as Array<Record<string, unknown>>)
          : [
              {
                tempId: 'single',
                primary_phone: String(body.primary_phone || ''),
                alt_phone: String(body.alt_phone || ''),
                excludeId: body.excludeId ? String(body.excludeId) : undefined,
              },
            ];
        const results = [];
        for (const item of items) {
          const matches = await findWorkerDuplicateMatchesD1(env.DB, {
            primary_phone: item.primary_phone ? String(item.primary_phone) : '',
            alt_phone: item.alt_phone ? String(item.alt_phone) : '',
            excludeId: item.excludeId ? String(item.excludeId) : undefined,
          });
          results.push({tempId: String(item.tempId || ''), matches});
        }
        return json({results, matches: results[0]?.matches || []});
      }

      if (pathname === '/api/workers' && method === 'POST') {
        const fullName = String(body.full_name || '').trim();
        const primaryPhone = String(body.primary_phone || '').trim();
        const altPhone = String(body.alt_phone || '').trim();
        const whatsappNumber = String(body.whatsapp_number || '').trim();
        const photoDataUrl = String(body.photo_data_url || '').trim();

        if (!fullName || fullName.length > 120) {
          return json({error: 'Full name is required (max 120 characters).'}, 400);
        }
        if (!primaryPhone || !isValidPhoneValue(primaryPhone)) {
          return json({error: 'Valid primary mobile number is required.'}, 400);
        }
        if (altPhone && !isValidPhoneValue(altPhone)) {
          return json({error: 'Alternative mobile number is invalid.'}, 400);
        }
        if (whatsappNumber && !isValidPhoneValue(whatsappNumber)) {
          return json({error: 'WhatsApp number is invalid.'}, 400);
        }
        if (!isSafePhotoDataUrl(photoDataUrl)) {
          return json({error: 'Profile photo must be a PNG, JPEG, WEBP, or GIF image under 2 MB.'}, 400);
        }

        const normPrimary = normalizeBdMobile(primaryPhone);
        const normAlt = normalizeBdMobile(altPhone);

        let primaryCatId = body.primary_category_id ? String(body.primary_category_id).trim() : '';
        let categoryRow = primaryCatId
          ? await env.DB.prepare(`SELECT id, name FROM worker_categories WHERE id = ?`)
              .bind(primaryCatId)
              .first<{id: string; name: string}>()
          : null;
        if (!categoryRow && body.primary_category_name) {
          categoryRow = await env.DB.prepare(
            `SELECT id, name FROM worker_categories WHERE lower(name) = lower(?)`,
          )
            .bind(String(body.primary_category_name).trim())
            .first<{id: string; name: string}>();
        }
        if (!categoryRow) return json({error: 'Worker category is required.'}, 400);
        primaryCatId = categoryRow.id;

        const categoryIds = Array.isArray(body.category_ids)
          ? body.category_ids.map((x) => String(x))
          : [primaryCatId];
        const skills = Array.isArray(body.skills) ? body.skills.map((x) => String(x)) : [];

        const id = String(body.id || '').trim();
        const now = nowIso();
        const yearsExp =
          body.years_experience === '' ||
          body.years_experience === null ||
          body.years_experience === undefined
            ? null
            : Number(body.years_experience);
        const validYearsExp =
          yearsExp !== null && Number.isFinite(yearsExp) && yearsExp >= 0 ? yearsExp : null;
        const linkedCustomerId = body.linked_customer_id ? String(body.linked_customer_id) : null;

        if (id) {
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          if (!body.forceSave) {
            const dupes = await findWorkerDuplicateMatchesD1(env.DB, {
              primary_phone: primaryPhone,
              alt_phone: altPhone,
              excludeId: id,
            });
            if (dupes.length > 0) {
              return json(
                {error: 'Another worker contact already uses this mobile number.', matches: dupes},
                409,
              );
            }
          }
          await env.DB.prepare(
            `UPDATE workers
             SET full_name=?, primary_phone=?, normalized_primary_phone=?, alt_phone=?, normalized_alt_phone=?,
                 whatsapp_number=?, primary_category_id=?, primary_category_name=?, photo_data_url=?,
                 address=?, working_area=?, years_experience=?, specialization=?, daily_rate=?, contract_rate=?,
                 availability_status=?, personal_notes=?, emergency_contact=?, linked_customer_id=?, updated_at=?
             WHERE id=?`,
          )
            .bind(
              fullName,
              primaryPhone,
              normPrimary,
              altPhone,
              normAlt,
              whatsappNumber,
              primaryCatId,
              categoryRow.name,
              photoDataUrl,
              String(body.address || '').trim(),
              String(body.working_area || '').trim(),
              validYearsExp,
              String(body.specialization || '').trim(),
              String(body.daily_rate || '').trim(),
              String(body.contract_rate || '').trim(),
              String(body.availability_status || 'Available'),
              String(body.personal_notes || '').trim(),
              String(body.emergency_contact || '').trim(),
              linkedCustomerId,
              now,
              id,
            )
            .run();
          await syncWorkerCategoriesAndSkillsD1(env.DB, id, primaryCatId, categoryIds, skills);
          const raw = await env.DB.prepare(
            `SELECT w.*, c.name as linked_customer_name FROM workers w LEFT JOIN customers c ON c.id = w.linked_customer_id WHERE w.id = ?`,
          )
            .bind(id)
            .first<Record<string, unknown>>();
          const [hydrated] = await hydrateWorkersD1(env.DB, raw ? [raw] : []);
          return json({worker: hydrated});
        }

        if (!body.forceCreate) {
          const dupes = await findWorkerDuplicateMatchesD1(env.DB, {
            primary_phone: primaryPhone,
            alt_phone: altPhone,
          });
          if (dupes.length > 0) {
            return json(
              {error: 'A worker contact with this mobile number already exists.', matches: dupes},
              409,
            );
          }
        }

        const newId = makeId('wrk');
        await env.DB.prepare(
          `INSERT INTO workers
           (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
            primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
            specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
            linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
            saved_to_phone_at, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '', '', '', 0, ?, ?)`,
        )
          .bind(
            newId,
            fullName,
            primaryPhone,
            normPrimary,
            altPhone,
            normAlt,
            whatsappNumber,
            primaryCatId,
            categoryRow.name,
            photoDataUrl,
            String(body.address || '').trim(),
            String(body.working_area || '').trim(),
            validYearsExp,
            String(body.specialization || '').trim(),
            String(body.daily_rate || '').trim(),
            String(body.contract_rate || '').trim(),
            String(body.availability_status || 'Available'),
            String(body.personal_notes || '').trim(),
            String(body.emergency_contact || '').trim(),
            linkedCustomerId,
            String(body.import_source || 'manual'),
            String(body.owner_uid || ''),
            now,
            now,
          )
          .run();
        await syncWorkerCategoriesAndSkillsD1(env.DB, newId, primaryCatId, categoryIds, skills);
        const raw = await env.DB.prepare(
          `SELECT w.*, c.name as linked_customer_name FROM workers w LEFT JOIN customers c ON c.id = w.linked_customer_id WHERE w.id = ?`,
        )
          .bind(newId)
          .first<Record<string, unknown>>();
        const [hydrated] = await hydrateWorkersD1(env.DB, raw ? [raw] : []);
        return json({worker: hydrated});
      }

      if (pathname === '/api/workers/import' && method === 'POST') {
        const items = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
        if (!items.length) return json({error: 'No contacts selected for import.'}, 400);
        const now = nowIso();
        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const importedIds: string[] = [];

        for (const item of items) {
          const action = String(item.action || 'create');
          if (action === 'skip') {
            skippedCount += 1;
            continue;
          }
          const fullName = String(item.full_name || '').trim();
          const primaryPhone = String(item.primary_phone || '').trim();
          const altPhone = String(item.alt_phone || '').trim();
          if (!fullName || !primaryPhone || !isValidPhoneValue(primaryPhone)) {
            skippedCount += 1;
            continue;
          }
          const catId = String(item.primary_category_id || '').trim();
          const catRow = catId
            ? await env.DB.prepare(`SELECT id, name FROM worker_categories WHERE id = ?`)
                .bind(catId)
                .first<{id: string; name: string}>()
            : await env.DB.prepare(`SELECT id, name FROM worker_categories WHERE id = 'wcat_other'`)
                .first<{id: string; name: string}>();
          const resolvedCat = catRow || {id: 'wcat_other', name: 'Other Worker'};
          const normPrimary = normalizeBdMobile(primaryPhone);
          const normAlt = normalizeBdMobile(altPhone);
          const extraCatIds = Array.isArray(item.category_ids)
            ? item.category_ids.map((x) => String(x))
            : [resolvedCat.id];
          const skills = Array.isArray(item.skills) ? item.skills.map((x) => String(x)) : [];

          if (action === 'update' && item.targetWorkerId) {
            const target = await env.DB.prepare(`SELECT * FROM workers WHERE id = ?`)
              .bind(String(item.targetWorkerId))
              .first<Record<string, unknown>>();
            if (target) {
              await env.DB.prepare(
                `UPDATE workers
                 SET full_name = ?,
                     alt_phone = COALESCE(NULLIF(alt_phone, ''), ?),
                     normalized_alt_phone = COALESCE(NULLIF(normalized_alt_phone, ''), ?),
                     address = COALESCE(NULLIF(address, ''), ?),
                     working_area = COALESCE(NULLIF(working_area, ''), ?),
                     personal_notes = CASE WHEN personal_notes = '' THEN ? ELSE personal_notes END,
                     updated_at = ?
                 WHERE id = ?`,
              )
                .bind(
                  fullName || String(target.full_name),
                  altPhone,
                  normAlt,
                  String(item.address || '').trim(),
                  String(item.working_area || '').trim(),
                  String(item.personal_notes || '').trim(),
                  now,
                  String(target.id),
                )
                .run();
              updatedCount += 1;
              importedIds.push(String(target.id));
              continue;
            }
          }

          const newId = makeId('wrk');
          await env.DB.prepare(
            `INSERT INTO workers
             (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
              primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
              specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
              linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
              saved_to_phone_at, archived, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, NULL, '', '', '', 'Available', ?, '', NULL, 0, ?, ?, '', '', '', 0, ?, ?)`,
          )
            .bind(
              newId,
              fullName,
              primaryPhone,
              normPrimary,
              altPhone,
              normAlt,
              resolvedCat.id,
              resolvedCat.name,
              String(item.address || '').trim(),
              String(item.working_area || '').trim(),
              String(item.personal_notes || '').trim(),
              String(item.import_source || 'phone_picker'),
              String(item.owner_uid || ''),
              now,
              now,
            )
            .run();
          await syncWorkerCategoriesAndSkillsD1(
            env.DB,
            newId,
            resolvedCat.id,
            extraCatIds,
            skills,
          );
          createdCount += 1;
          importedIds.push(newId);
        }

        return json({ok: true, createdCount, updatedCount, skippedCount, importedIds});
      }

      if (pathname.startsWith('/api/workers/')) {
        const rest = pathname.slice('/api/workers/'.length);

        if (rest.endsWith('/profile') && method === 'GET') {
          const id = decodeURIComponent(rest.slice(0, -'/profile'.length)).trim();
          const raw = await env.DB.prepare(
            `SELECT w.*, c.name as linked_customer_name FROM workers w LEFT JOIN customers c ON c.id = w.linked_customer_id WHERE w.id = ?`,
          )
            .bind(id)
            .first<Record<string, unknown>>();
          if (!raw) return json({error: 'Worker contact not found.'}, 404);
          if ((searchParams.get('trackView') || '0') === '1') {
            const now = nowIso();
            await env.DB.prepare(`UPDATE workers SET last_viewed_at = ? WHERE id = ?`)
              .bind(now, id)
              .run();
            raw.last_viewed_at = now;
          }
          const [worker] = await hydrateWorkersD1(env.DB, [raw]);
          const [assignments, notes, siteVisits, agreements, documents] = await Promise.all([
            env.DB.prepare(
              `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
               FROM worker_project_assignments a
               LEFT JOIN projects p ON p.id = a.project_id
               LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
               LEFT JOIN agreements ag ON ag.id = a.agreement_id
               WHERE a.worker_id = ? ORDER BY a.created_at DESC`,
            )
              .bind(id)
              .all(),
            env.DB.prepare(`SELECT * FROM worker_notes WHERE worker_id = ? ORDER BY created_at DESC`)
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT sv.*, c.name as customer_name, p.name as project_name
               FROM site_visits sv
               LEFT JOIN customers c ON c.id = sv.customer_id
               LEFT JOIN projects p ON p.id = sv.project_id
               WHERE sv.worker_id = ? ORDER BY sv.visit_date DESC, sv.updated_at DESC`,
            )
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT * FROM agreements WHERE worker_id = ? AND archived = 0 ORDER BY agreement_date DESC, updated_at DESC`,
            )
              .bind(id)
              .all(),
            env.DB.prepare(
              `SELECT DISTINCT d.*, c.name as customer_name, p.name as project_name
               FROM documents d
               LEFT JOIN customers c ON c.id = d.customer_id
               LEFT JOIN projects p ON p.id = d.project_id
               LEFT JOIN worker_documents wd ON wd.document_id = d.id
               WHERE d.archived = 0 AND (d.worker_id = ? OR wd.worker_id = ?)
               ORDER BY d.created_at DESC`,
            )
              .bind(id, id)
              .all(),
          ]);
          return json({
            worker,
            assignments: assignments.results,
            notes: notes.results,
            site_visits: siteVisits.results,
            agreements: agreements.results,
            documents: documents.results,
          });
        }

        if (rest.endsWith('/category') && method === 'PATCH') {
          const id = decodeURIComponent(rest.slice(0, -'/category'.length)).trim();
          const existing = await env.DB.prepare(`SELECT * FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const primaryCatId = String(body.primary_category_id || '').trim();
          const catRow = await env.DB.prepare(
            `SELECT id, name FROM worker_categories WHERE id = ?`,
          )
            .bind(primaryCatId)
            .first<{id: string; name: string}>();
          if (!catRow) return json({error: 'Valid category is required.'}, 400);
          const categoryIds = Array.isArray(body.category_ids)
            ? body.category_ids.map((x) => String(x))
            : [catRow.id];
          const now = nowIso();
          await env.DB.prepare(
            `UPDATE workers SET primary_category_id = ?, primary_category_name = ?, updated_at = ? WHERE id = ?`,
          )
            .bind(catRow.id, catRow.name, now, id)
            .run();
          const curSkills = await env.DB.prepare(
            `SELECT skill_name FROM worker_skills WHERE worker_id = ?`,
          )
            .bind(id)
            .all<{skill_name: string}>();
          await syncWorkerCategoriesAndSkillsD1(
            env.DB,
            id,
            catRow.id,
            categoryIds,
            curSkills.results.map((s) => s.skill_name),
          );
          const raw = await env.DB.prepare(`SELECT * FROM workers WHERE id = ?`)
            .bind(id)
            .first<Record<string, unknown>>();
          const [hydrated] = await hydrateWorkersD1(env.DB, raw ? [raw] : []);
          return json({worker: hydrated});
        }

        if (rest.endsWith('/favorite') && method === 'PATCH') {
          const id = decodeURIComponent(rest.slice(0, -'/favorite'.length)).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const isFav = Number(Boolean(body.is_favorite));
          await env.DB.prepare(`UPDATE workers SET is_favorite = ? WHERE id = ?`).bind(isFav, id).run();
          return json({ok: true, is_favorite: isFav});
        }

        if (rest.endsWith('/log-call') && method === 'POST') {
          const id = decodeURIComponent(rest.slice(0, -'/log-call'.length)).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const dialNumber = String(body.phone || '').trim();
          const now = nowIso();
          await env.DB.prepare(`UPDATE workers SET last_contacted_at = ? WHERE id = ?`)
            .bind(now, id)
            .run();
          if (dialNumber) {
            await env.DB.prepare(
              `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, 'Call Log', ?)`,
            )
              .bind(makeId('wnt'), id, `Dialed via phone dialer: ${dialNumber}`, now)
              .run();
          }
          return json({ok: true, last_contacted_at: now});
        }

        if (rest.endsWith('/saved-to-phone') && method === 'PATCH') {
          const id = decodeURIComponent(rest.slice(0, -'/saved-to-phone'.length)).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const now = nowIso();
          await env.DB.prepare(`UPDATE workers SET saved_to_phone_at = ? WHERE id = ?`)
            .bind(now, id)
            .run();
          return json({ok: true, saved_to_phone_at: now});
        }

        if (rest.endsWith('/archive') && method === 'PATCH') {
          const id = decodeURIComponent(rest.slice(0, -'/archive'.length)).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const archived = Number(Boolean(body.archived));
          await env.DB.prepare(`UPDATE workers SET archived = ?, updated_at = ? WHERE id = ?`)
            .bind(archived, nowIso(), id)
            .run();
          return json({ok: true, archived});
        }

        if (!rest.includes('/') && method === 'DELETE') {
          const denied = requireAdmin();
          if (denied) return denied;
          const id = decodeURIComponent(rest).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          await env.DB.prepare(`DELETE FROM workers WHERE id = ?`).bind(id).run();
          return json({ok: true});
        }

        if (rest.endsWith('/notes') && method === 'POST') {
          const id = decodeURIComponent(rest.slice(0, -'/notes'.length)).trim();
          const existing = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`).bind(id).first();
          if (!existing) return json({error: 'Worker contact not found.'}, 404);
          const noteText = String(body.note_text || '').trim();
          if (!noteText) return json({error: 'Note text is required.'}, 400);
          const noteId = makeId('wnt');
          const now = nowIso();
          await env.DB.prepare(
            `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, ?, ?)`,
          )
            .bind(noteId, id, noteText, String(body.note_type || 'General').trim(), now)
            .run();
          const created = await env.DB.prepare(`SELECT * FROM worker_notes WHERE id = ?`)
            .bind(noteId)
            .first();
          return json({note: created});
        }

        if (rest.endsWith('/assignments') && method === 'POST') {
          const workerId = decodeURIComponent(rest.slice(0, -'/assignments'.length)).trim();
          const worker = await env.DB.prepare(`SELECT id FROM workers WHERE id = ?`)
            .bind(workerId)
            .first();
          if (!worker) return json({error: 'Worker contact not found.'}, 404);
          const now = nowIso();
          const assignId = String(body.id || '').trim();
          const projectId = body.project_id ? String(body.project_id) : null;
          const siteVisitId = body.site_visit_id ? String(body.site_visit_id) : null;
          const agreementId = body.agreement_id ? String(body.agreement_id) : null;
          const attendanceDays = Number.isFinite(Number(body.attendance_days))
            ? Number(body.attendance_days)
            : 0;
          if (assignId) {
            const existing = await env.DB.prepare(
              `SELECT id FROM worker_project_assignments WHERE id = ? AND worker_id = ?`,
            )
              .bind(assignId, workerId)
              .first();
            if (!existing) return json({error: 'Assignment not found.'}, 404);
            await env.DB.prepare(
              `UPDATE worker_project_assignments
               SET project_id=?, site_visit_id=?, agreement_id=?, role_title=?, work_status=?,
                   start_date=?, end_date=?, daily_rate_agreed=?, attendance_days=?, total_paid=?,
                   payment_status=?, notes=?, updated_at=?
               WHERE id=?`,
            )
              .bind(
                projectId,
                siteVisitId,
                agreementId,
                String(body.role_title || '').trim(),
                String(body.work_status || 'Assigned'),
                String(body.start_date || ''),
                String(body.end_date || ''),
                String(body.daily_rate_agreed || '').trim(),
                attendanceDays,
                String(body.total_paid || '').trim(),
                String(body.payment_status || 'Pending'),
                String(body.notes || '').trim(),
                now,
                assignId,
              )
              .run();
            const updated = await env.DB.prepare(
              `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
               FROM worker_project_assignments a
               LEFT JOIN projects p ON p.id = a.project_id
               LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
               LEFT JOIN agreements ag ON ag.id = a.agreement_id
               WHERE a.id = ?`,
            )
              .bind(assignId)
              .first();
            return json({assignment: updated});
          }

          const newId = makeId('wassign');
          await env.DB.prepare(
            `INSERT INTO worker_project_assignments
             (id, worker_id, project_id, site_visit_id, agreement_id, role_title, work_status, start_date,
              end_date, daily_rate_agreed, attendance_days, total_paid, payment_status, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              newId,
              workerId,
              projectId,
              siteVisitId,
              agreementId,
              String(body.role_title || '').trim(),
              String(body.work_status || 'Assigned'),
              String(body.start_date || ''),
              String(body.end_date || ''),
              String(body.daily_rate_agreed || '').trim(),
              attendanceDays,
              String(body.total_paid || '').trim(),
              String(body.payment_status || 'Pending'),
              String(body.notes || '').trim(),
              now,
              now,
            )
            .run();
          const created = await env.DB.prepare(
            `SELECT a.*, p.name as project_name, sv.ref_number as site_visit_ref, ag.ref_number as agreement_ref
             FROM worker_project_assignments a
             LEFT JOIN projects p ON p.id = a.project_id
             LEFT JOIN site_visits sv ON sv.id = a.site_visit_id
             LEFT JOIN agreements ag ON ag.id = a.agreement_id
             WHERE a.id = ?`,
          )
            .bind(newId)
            .first();
          return json({assignment: created});
        }

        const assignMatch = /^([^/]+)\/assignments\/([^/]+)$/.exec(rest);
        if (assignMatch && method === 'DELETE') {
          const workerId = decodeURIComponent(assignMatch[1]);
          const assignId = decodeURIComponent(assignMatch[2]);
          await env.DB.prepare(
            `DELETE FROM worker_project_assignments WHERE id = ? AND worker_id = ?`,
          )
            .bind(assignId, workerId)
            .run();
          return json({ok: true});
        }
      }

      // ---------------- SETTINGS ----------------
      if (pathname === '/api/settings' && method === 'GET') {
        const rows = await env.DB.prepare(`SELECT key, value_json, updated_at FROM app_settings`).all<{
          key: string;
          value_json: string;
        }>();
        const settings: Record<string, unknown> = {};
        for (const r of rows.results) settings[r.key] = parseJsonSafe(r.value_json, null);
        return json({settings});
      }

      if (pathname.startsWith('/api/settings/') && method === 'PUT') {
        const denied = requireAdmin();
        if (denied) return denied;
        const key = decodeURIComponent(pathname.slice('/api/settings/'.length)).trim();
        if (!key) return json({error: 'Setting key is required.'}, 400);
        const value = body.value ?? null;
        if (key === 'doc_settings' && value && typeof value === 'object') {
          const ds = value as Record<string, unknown>;
          if (typeof ds.websiteUrl === 'string' && !isSafeHttpUrl(ds.websiteUrl)) {
            return json({error: 'Official Website URL must start with http:// or https://.'}, 400);
          }
          if (typeof ds.facebookUrl === 'string' && !isSafeHttpUrl(ds.facebookUrl)) {
            return json({error: 'Official Facebook URL must start with http:// or https://.'}, 400);
          }
        }
        await env.DB.prepare(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
        )
          .bind(key, JSON.stringify(value), nowIso())
          .run();
        return json({ok: true, key});
      }

      // ---------------- BACKUP & RESTORE (ADMIN ONLY) ----------------
      if (pathname === '/api/backup' && method === 'GET') {
        const denied = requireAdmin();
        if (denied) return denied;

        const [
          customers,
          projects,
          siteVisits,
          followups,
          documents,
          quotations,
          quotationVersions,
          agreements,
          agreementVersions,
          workerCategories,
          workers,
          workerCatLinks,
          workerSkills,
          workerAssignments,
          workerNotes,
          workerDocuments,
          appSettings,
          refCounters,
          knowledgeDocuments,
          knowledgePages,
          knowledgeChunks,
        ] = await Promise.all([
          env.DB.prepare(`SELECT * FROM customers`).all(),
          env.DB.prepare(`SELECT * FROM projects`).all(),
          env.DB.prepare(`SELECT * FROM site_visits`).all(),
          env.DB.prepare(`SELECT * FROM followups`).all(),
          env.DB.prepare(`SELECT * FROM documents`).all<Record<string, unknown>>(),
          env.DB.prepare(`SELECT * FROM quotations`).all(),
          env.DB.prepare(`SELECT * FROM quotation_versions`).all(),
          env.DB.prepare(`SELECT * FROM agreements`).all(),
          env.DB.prepare(`SELECT * FROM agreement_versions`).all(),
          env.DB.prepare(`SELECT * FROM worker_categories`).all(),
          env.DB.prepare(`SELECT * FROM workers`).all(),
          env.DB.prepare(`SELECT * FROM worker_category_links`).all(),
          env.DB.prepare(`SELECT * FROM worker_skills`).all(),
          env.DB.prepare(`SELECT * FROM worker_project_assignments`).all(),
          env.DB.prepare(`SELECT * FROM worker_notes`).all(),
          env.DB.prepare(`SELECT * FROM worker_documents`).all(),
          env.DB.prepare(`SELECT * FROM app_settings`).all(),
          env.DB.prepare(`SELECT * FROM ref_counters`).all(),
          env.DB.prepare(`SELECT * FROM knowledge_documents`).all(),
          env.DB.prepare(`SELECT * FROM knowledge_pages`).all(),
          env.DB.prepare(`SELECT * FROM knowledge_chunks`).all(),
        ]);

        const uploadFiles: Array<{
          stored_name: string;
          mime_type: string;
          content_base64: string;
          sha256: string;
        }> = [];
        if (env.DOCS_BUCKET) {
          const seen = new Set<string>();
          for (const d of documents.results) {
            const stored = String(d.stored_name || '');
            if (!stored || seen.has(stored) || !isSafeStoredName(stored)) continue;
            seen.add(stored);
            const r2Key = String(d.r2_key || '').trim() || `docs/${stored}`;
            const obj = await env.DOCS_BUCKET.get(r2Key);
            if (obj) {
              const bytes = new Uint8Array(await obj.arrayBuffer());
              uploadFiles.push({
                stored_name: stored,
                mime_type: String(d.mime_type || 'application/octet-stream'),
                content_base64: bytesToBase64(bytes),
                sha256: String(d.sha256 || (await computeSha256Hex(bytes))),
              });
            }
          }
        }

        return json({
          schemaVersion: 4,
          exportedAt: nowIso(),
          customers: customers.results,
          projects: projects.results,
          site_visits: siteVisits.results,
          followups: followups.results,
          documents: documents.results,
          upload_files: uploadFiles,
          quotations: quotations.results,
          quotation_versions: quotationVersions.results,
          agreements: agreements.results,
          agreement_versions: agreementVersions.results,
          worker_categories: workerCategories.results,
          workers: workers.results,
          worker_category_links: workerCatLinks.results,
          worker_skills: workerSkills.results,
          worker_project_assignments: workerAssignments.results,
          worker_notes: workerNotes.results,
          worker_documents: workerDocuments.results,
          app_settings: appSettings.results,
          ref_counters: refCounters.results,
          knowledge_documents: knowledgeDocuments.results,
          knowledge_pages: knowledgePages.results,
          knowledge_chunks: knowledgeChunks.results,
        });
      }

      if (pathname === '/api/restore' && method === 'POST') {
        const denied = requireAdmin();
        if (denied) return denied;
        const rawMode = body.mode !== undefined ? String(body.mode) : 'merge';
        if (rawMode !== 'merge' && rawMode !== 'overwrite') {
          return json({error: "Invalid restore mode. Expected 'merge' or 'overwrite'."}, 400);
        }
        const checked = validateBackupForWorker(body.backup ?? null);
        if (checked.ok === false) {
          return json({error: checked.error}, 400);
        }

        const backup = checked.normalized;
        const now = nowIso();
        const dhakaToday = getDhakaDateStr();

        const customers = (backup.customers || []) as Array<Record<string, unknown>>;
        const projects = (backup.projects || []) as Array<Record<string, unknown>>;
        const quotations = (backup.quotations || []) as Array<Record<string, unknown>>;
        const quotationVersions = (backup.quotation_versions || []) as Array<Record<string, unknown>>;
        const agreements = (backup.agreements || []) as Array<Record<string, unknown>>;
        const agreementVersions = (backup.agreement_versions || []) as Array<Record<string, unknown>>;
        const siteVisits = (backup.site_visits || []) as Array<Record<string, unknown>>;
        const followups = (backup.followups || []) as Array<Record<string, unknown>>;
        const documents = (backup.documents || []) as Array<Record<string, unknown>>;
        const uploadFiles = (backup.upload_files || []) as Array<Record<string, unknown>>;
        const appSettings = (backup.app_settings || []) as Array<Record<string, unknown>>;
        const workerCategories = (backup.worker_categories || []) as Array<Record<string, unknown>>;
        const workers = (backup.workers || []) as Array<Record<string, unknown>>;
        const workerCatLinks = (backup.worker_category_links || []) as Array<Record<string, unknown>>;
        const workerSkills = (backup.worker_skills || []) as Array<Record<string, unknown>>;
        const workerAssignments = (backup.worker_project_assignments || []) as Array<
          Record<string, unknown>
        >;
        const workerNotes = (backup.worker_notes || []) as Array<Record<string, unknown>>;
        const workerDocuments = (backup.worker_documents || []) as Array<Record<string, unknown>>;
        const refCounters = (backup.ref_counters || []) as Array<Record<string, unknown>>;
        const knowledgeDocuments = (backup.knowledge_documents || []) as Array<Record<string, unknown>>;
        const knowledgePages = (backup.knowledge_pages || []) as Array<Record<string, unknown>>;
        const knowledgeChunks = (backup.knowledge_chunks || []) as Array<Record<string, unknown>>;

        // Resolve R2 keys for uploaded files
        const docKeyByStoredName = new Map<string, {r2Key: string; sha256: string}>();
        for (const d of documents) {
          const sn = String(d.stored_name || '');
          const id = String(d.id || 'doc');
          if (sn && isSafeStoredName(sn)) {
            const rawOrig = sn.startsWith(`${id}_`) ? sn.slice(id.length + 1) : sn;
            const r2Key = String(d.r2_key || '').trim() || buildR2DocKey(id, rawOrig);
            docKeyByStoredName.set(sn, {r2Key, sha256: String(d.sha256 || '')});
          }
        }

        const uploadedR2Keys: string[] = [];
        try {
          if (rawMode === 'overwrite') {
            const clearTables = [
              'knowledge_chunks',
              'knowledge_pages',
              'knowledge_documents',
              'worker_documents',
              'worker_notes',
              'worker_project_assignments',
              'worker_skills',
              'worker_category_links',
              'workers',
              'worker_categories',
              'documents',
              'followups',
              'site_visits',
              'agreement_versions',
              'agreements',
              'quotation_versions',
              'quotations',
              'projects',
              'customers',
              'app_settings',
              'ref_counters',
            ];
            for (const tbl of clearTables) {
              await env.DB.prepare(`DELETE FROM ${tbl}`).run();
            }
            await seedDefaultWorkerCategoriesD1(env.DB, now);
          }

          for (const c of customers) {
            await env.DB.prepare(
              `INSERT INTO customers (id, name, designation, attention, phone, alt_phone, nid, father_name, address, area_name, project_name, area_code, customer_type, status, priority, notes, last_activity_at, archived, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name=excluded.name, designation=excluded.designation, attention=excluded.attention,
                 phone=excluded.phone, alt_phone=excluded.alt_phone, nid=excluded.nid,
                 father_name=excluded.father_name, address=excluded.address, area_name=excluded.area_name,
                 project_name=excluded.project_name, area_code=excluded.area_code,
                 customer_type=excluded.customer_type, status=excluded.status, priority=excluded.priority,
                 notes=excluded.notes, last_activity_at=excluded.last_activity_at,
                 archived=excluded.archived, updated_at=excluded.updated_at`,
            )
              .bind(
                String(c.id),
                String(c.name),
                String(c.designation || ''),
                String(c.attention || ''),
                String(c.phone || ''),
                String(c.alt_phone || ''),
                String(c.nid || ''),
                String(c.father_name || ''),
                String(c.address || ''),
                String(c.area_name || ''),
                String(c.project_name || ''),
                String(c.area_code || ''),
                String(c.customer_type || 'Individual'),
                String(c.status || 'Active'),
                String(c.priority || 'Normal'),
                String(c.notes || ''),
                String(c.last_activity_at || c.updated_at || now),
                Number(Boolean(c.archived)),
                String(c.created_at || now),
                String(c.updated_at || now),
              )
              .run();
          }

          for (const p of projects) {
            await env.DB.prepare(
              `INSERT INTO projects (id, customer_id, name, address, area_name, area_code, property_type, status, notes, archived, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 customer_id=excluded.customer_id, name=excluded.name, address=excluded.address,
                 area_name=excluded.area_name, area_code=excluded.area_code,
                 property_type=excluded.property_type, status=excluded.status, notes=excluded.notes,
                 archived=excluded.archived, updated_at=excluded.updated_at`,
            )
              .bind(
                String(p.id),
                p.customer_id ? String(p.customer_id) : null,
                String(p.name || 'Project'),
                String(p.address || ''),
                String(p.area_name || ''),
                String(p.area_code || ''),
                String(p.property_type || ''),
                String(p.status || 'Active'),
                String(p.notes || ''),
                Number(Boolean(p.archived)),
                String(p.created_at || now),
                String(p.updated_at || now),
              )
              .run();
          }

          for (const wc of workerCategories) {
            const catId = String(wc.id || '');
            const catName = String(wc.name || '').trim();
            if (!catId || !catName) continue;
            const conflictByName = await env.DB.prepare(
              `SELECT id FROM worker_categories WHERE lower(name) = lower(?) AND id != ?`,
            )
              .bind(catName, catId)
              .first<{id: string}>();
            if (conflictByName) {
              await env.DB.prepare(
                `UPDATE worker_categories SET sort_order = ?, updated_at = ? WHERE id = ?`,
              )
                .bind(
                  Number(wc.sort_order || 100),
                  String(wc.updated_at || now),
                  conflictByName.id,
                )
                .run();
              continue;
            }
            await env.DB.prepare(
              `INSERT INTO worker_categories (id, name, sort_order, is_default, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name=excluded.name, sort_order=excluded.sort_order,
                 is_default=excluded.is_default, updated_at=excluded.updated_at`,
            )
              .bind(
                catId,
                catName,
                Number(wc.sort_order || 100),
                Number(Boolean(wc.is_default)),
                String(wc.created_at || now),
                String(wc.updated_at || now),
              )
              .run();
          }

          for (const w of workers) {
            await env.DB.prepare(
              `INSERT INTO workers
               (id, full_name, primary_phone, normalized_primary_phone, alt_phone, normalized_alt_phone, whatsapp_number,
                primary_category_id, primary_category_name, photo_data_url, address, working_area, years_experience,
                specialization, daily_rate, contract_rate, availability_status, personal_notes, emergency_contact,
                linked_customer_id, is_favorite, import_source, owner_uid, last_contacted_at, last_viewed_at,
                saved_to_phone_at, archived, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 full_name=excluded.full_name, primary_phone=excluded.primary_phone,
                 normalized_primary_phone=excluded.normalized_primary_phone, alt_phone=excluded.alt_phone,
                 normalized_alt_phone=excluded.normalized_alt_phone, whatsapp_number=excluded.whatsapp_number,
                 primary_category_id=excluded.primary_category_id, primary_category_name=excluded.primary_category_name,
                 photo_data_url=excluded.photo_data_url, address=excluded.address, working_area=excluded.working_area,
                 years_experience=excluded.years_experience, specialization=excluded.specialization,
                 daily_rate=excluded.daily_rate, contract_rate=excluded.contract_rate,
                 availability_status=excluded.availability_status, personal_notes=excluded.personal_notes,
                 emergency_contact=excluded.emergency_contact, linked_customer_id=excluded.linked_customer_id,
                 is_favorite=excluded.is_favorite, import_source=excluded.import_source,
                 owner_uid=excluded.owner_uid, last_contacted_at=excluded.last_contacted_at,
                 last_viewed_at=excluded.last_viewed_at, saved_to_phone_at=excluded.saved_to_phone_at,
                 archived=excluded.archived, updated_at=excluded.updated_at`,
            )
              .bind(
                String(w.id),
                String(w.full_name || 'Worker'),
                String(w.primary_phone || ''),
                String(w.normalized_primary_phone || normalizeBdMobile(String(w.primary_phone || ''))),
                String(w.alt_phone || ''),
                String(w.normalized_alt_phone || normalizeBdMobile(String(w.alt_phone || ''))),
                String(w.whatsapp_number || ''),
                w.primary_category_id ? String(w.primary_category_id) : null,
                String(w.primary_category_name || 'Other Worker'),
                String(w.photo_data_url || ''),
                String(w.address || ''),
                String(w.working_area || ''),
                w.years_experience != null ? Number(w.years_experience) : null,
                String(w.specialization || ''),
                String(w.daily_rate || ''),
                String(w.contract_rate || ''),
                String(w.availability_status || 'Available'),
                String(w.personal_notes || ''),
                String(w.emergency_contact || ''),
                w.linked_customer_id ? String(w.linked_customer_id) : null,
                Number(Boolean(w.is_favorite)),
                String(w.import_source || 'manual'),
                String(w.owner_uid || ''),
                String(w.last_contacted_at || ''),
                String(w.last_viewed_at || ''),
                String(w.saved_to_phone_at || ''),
                Number(Boolean(w.archived)),
                String(w.created_at || now),
                String(w.updated_at || now),
              )
              .run();
          }

          for (const sv of siteVisits) {
            await env.DB.prepare(
              `INSERT INTO site_visits (id, customer_id, project_id, worker_id, ref_number, visit_date, site_address, purpose, inspector, category, observations, measurements, surface_conditions, recommendations, required_materials, next_action, followup_date, summary_report, detailed_report, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 customer_id=excluded.customer_id, project_id=excluded.project_id, worker_id=excluded.worker_id,
                 ref_number=excluded.ref_number, visit_date=excluded.visit_date, site_address=excluded.site_address,
                 purpose=excluded.purpose, inspector=excluded.inspector, category=excluded.category,
                 observations=excluded.observations, measurements=excluded.measurements,
                 surface_conditions=excluded.surface_conditions, recommendations=excluded.recommendations,
                 required_materials=excluded.required_materials, next_action=excluded.next_action,
                 followup_date=excluded.followup_date, summary_report=excluded.summary_report,
                 detailed_report=excluded.detailed_report, status=excluded.status, updated_at=excluded.updated_at`,
            )
              .bind(
                String(sv.id),
                sv.customer_id ? String(sv.customer_id) : null,
                sv.project_id ? String(sv.project_id) : null,
                sv.worker_id ? String(sv.worker_id) : null,
                String(sv.ref_number),
                String(sv.visit_date || dhakaToday),
                String(sv.site_address || ''),
                String(sv.purpose || ''),
                String(sv.inspector || ''),
                String(sv.category || ''),
                String(sv.observations || ''),
                String(sv.measurements || ''),
                String(sv.surface_conditions || ''),
                String(sv.recommendations || ''),
                String(sv.required_materials || ''),
                String(sv.next_action || ''),
                String(sv.followup_date || ''),
                String(sv.summary_report || ''),
                String(sv.detailed_report || ''),
                String(sv.status || 'Completed'),
                String(sv.created_at || now),
                String(sv.updated_at || now),
              )
              .run();
          }

          for (const q of quotations) {
            await env.DB.prepare(
              `INSERT INTO quotations (id, ref_number, quotation_no, customer_id, project_id, site_visit_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, followup_date, next_action, archived, current_version, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 ref_number=excluded.ref_number, quotation_no=excluded.quotation_no,
                 customer_id=excluded.customer_id, project_id=excluded.project_id,
                 site_visit_id=excluded.site_visit_id, client_name=excluded.client_name,
                 phone=excluded.phone, project_name=excluded.project_name, quote_date=excluded.quote_date,
                 status=excluded.status, language=excluded.language, length_mode=excluded.length_mode,
                 format_pref=excluded.format_pref, followup_date=excluded.followup_date,
                 next_action=excluded.next_action, archived=excluded.archived,
                 current_version=excluded.current_version, updated_at=excluded.updated_at`,
            )
              .bind(
                String(q.id),
                String(q.ref_number),
                String(q.quotation_no),
                q.customer_id ? String(q.customer_id) : null,
                q.project_id ? String(q.project_id) : null,
                q.site_visit_id ? String(q.site_visit_id) : null,
                String(q.client_name || ''),
                String(q.phone || ''),
                String(q.project_name || ''),
                String(q.quote_date || dhakaToday),
                String(q.status || 'Draft'),
                String(q.language || 'English'),
                String(q.length_mode || 'Full'),
                String(q.format_pref || 'Both'),
                String(q.followup_date || ''),
                String(q.next_action || ''),
                Number(Boolean(q.archived)),
                Number(q.current_version || 1),
                String(q.created_at || now),
                String(q.updated_at || now),
              )
              .run();
          }

          for (const v of quotationVersions) {
            await env.DB.prepare(
              `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, settings_snapshot_json, version_note, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 quotation_id=excluded.quotation_id, version_number=excluded.version_number,
                 ref_number=excluded.ref_number, quotation_no=excluded.quotation_no,
                 quote_date=excluded.quote_date, status=excluded.status, language=excluded.language,
                 length_mode=excluded.length_mode, format_pref=excluded.format_pref,
                 answers_json=excluded.answers_json, boq_rows_json=excluded.boq_rows_json,
                 extra_config_json=excluded.extra_config_json,
                 settings_snapshot_json=excluded.settings_snapshot_json,
                 version_note=excluded.version_note`,
            )
              .bind(
                String(v.id),
                String(v.quotation_id),
                Number(v.version_number),
                String(v.ref_number),
                String(v.quotation_no),
                String(v.quote_date || dhakaToday),
                String(v.status || 'Draft'),
                String(v.language || 'English'),
                String(v.length_mode || 'Full'),
                String(v.format_pref || 'Both'),
                typeof v.answers_json === 'string'
                  ? v.answers_json
                  : JSON.stringify(v.answers || {}),
                typeof v.boq_rows_json === 'string'
                  ? v.boq_rows_json
                  : JSON.stringify(v.boq_rows || []),
                typeof v.extra_config_json === 'string'
                  ? v.extra_config_json
                  : JSON.stringify(v.extra_config || {}),
                typeof v.settings_snapshot_json === 'string'
                  ? v.settings_snapshot_json
                  : JSON.stringify(v.settings_snapshot || {}),
                String(v.version_note || ''),
                String(v.created_at || now),
              )
              .run();
          }

          for (const a of agreements) {
            await env.DB.prepare(
              `INSERT INTO agreements (id, ref_number, agreement_category, quotation_id, quotation_ref, quotation_version, customer_id, project_id, worker_id, client_name, phone, project_name, painter_name, painter_phone, work_type, agreement_date, status, language, page_setup, archived, current_version, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 ref_number=excluded.ref_number, agreement_category=excluded.agreement_category,
                 quotation_id=excluded.quotation_id, quotation_ref=excluded.quotation_ref,
                 quotation_version=excluded.quotation_version, customer_id=excluded.customer_id,
                 project_id=excluded.project_id, worker_id=excluded.worker_id,
                 client_name=excluded.client_name, phone=excluded.phone, project_name=excluded.project_name,
                 painter_name=excluded.painter_name, painter_phone=excluded.painter_phone,
                 work_type=excluded.work_type, agreement_date=excluded.agreement_date,
                 status=excluded.status, language=excluded.language, page_setup=excluded.page_setup,
                 archived=excluded.archived, current_version=excluded.current_version,
                 updated_at=excluded.updated_at`,
            )
              .bind(
                String(a.id),
                String(a.ref_number),
                String(a.agreement_category || 'customer'),
                a.quotation_id ? String(a.quotation_id) : null,
                String(a.quotation_ref || ''),
                a.quotation_version != null ? Number(a.quotation_version) : null,
                a.customer_id ? String(a.customer_id) : null,
                a.project_id ? String(a.project_id) : null,
                a.worker_id ? String(a.worker_id) : null,
                String(a.client_name || ''),
                String(a.phone || ''),
                String(a.project_name || ''),
                String(a.painter_name || ''),
                String(a.painter_phone || ''),
                String(a.work_type || ''),
                String(a.agreement_date || dhakaToday),
                String(a.status || 'Draft'),
                String(a.language || 'Bangla'),
                String(a.page_setup || 'stamp_paper'),
                Number(Boolean(a.archived)),
                Number(a.current_version || 1),
                String(a.created_at || now),
                String(a.updated_at || now),
              )
              .run();
          }

          for (const v of agreementVersions) {
            await env.DB.prepare(
              `INSERT INTO agreement_versions (id, agreement_id, version_number, ref_number, agreement_date, status, language, page_setup, data_json, clauses_json, settings_snapshot_json, version_note, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 agreement_id=excluded.agreement_id, version_number=excluded.version_number,
                 ref_number=excluded.ref_number, agreement_date=excluded.agreement_date,
                 status=excluded.status, language=excluded.language, page_setup=excluded.page_setup,
                 data_json=excluded.data_json, clauses_json=excluded.clauses_json,
                 settings_snapshot_json=excluded.settings_snapshot_json,
                 version_note=excluded.version_note`,
            )
              .bind(
                String(v.id),
                String(v.agreement_id),
                Number(v.version_number),
                String(v.ref_number),
                String(v.agreement_date || dhakaToday),
                String(v.status || 'Draft'),
                String(v.language || 'Bangla'),
                String(v.page_setup || 'stamp_paper'),
                typeof v.data_json === 'string' ? v.data_json : JSON.stringify(v.data || {}),
                typeof v.clauses_json === 'string'
                  ? v.clauses_json
                  : JSON.stringify(v.clauses || []),
                typeof v.settings_snapshot_json === 'string'
                  ? v.settings_snapshot_json
                  : JSON.stringify(v.settings_snapshot || {}),
                String(v.version_note || ''),
                String(v.created_at || now),
              )
              .run();
          }

          for (const f of followups) {
            await env.DB.prepare(
              `INSERT INTO followups (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, title, due_date, priority, purpose, notes, next_action, status, completed_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 customer_id=excluded.customer_id, project_id=excluded.project_id,
                 site_visit_id=excluded.site_visit_id, quotation_id=excluded.quotation_id,
                 agreement_id=excluded.agreement_id, title=excluded.title, due_date=excluded.due_date,
                 priority=excluded.priority, purpose=excluded.purpose, notes=excluded.notes,
                 next_action=excluded.next_action, status=excluded.status,
                 completed_at=excluded.completed_at, updated_at=excluded.updated_at`,
            )
              .bind(
                String(f.id),
                f.customer_id ? String(f.customer_id) : null,
                f.project_id ? String(f.project_id) : null,
                f.site_visit_id ? String(f.site_visit_id) : null,
                f.quotation_id ? String(f.quotation_id) : null,
                f.agreement_id ? String(f.agreement_id) : null,
                String(f.title || 'Follow-up'),
                String(f.due_date || dhakaToday),
                String(f.priority || 'Normal'),
                String(f.purpose || ''),
                String(f.notes || ''),
                String(f.next_action || ''),
                String(f.status || 'Pending'),
                String(f.completed_at || ''),
                String(f.created_at || now),
                String(f.updated_at || now),
              )
              .run();
          }

          let restoredUploadsCount = 0;
          const uploadBytesByStored = new Map<string, {sha256: string; r2Key: string}>();
          if (env.DOCS_BUCKET) {
            for (const uf of uploadFiles) {
              const stored = String(uf.stored_name || '');
              const b64 = String(uf.content_base64 || '');
              if (!stored || !b64 || !isSafeStoredName(stored)) continue;
              const bytes = base64ToBytes(b64);
              if (!bytes.byteLength || bytes.byteLength > MAX_UPLOAD_BYTES) continue;
              const mapped = docKeyByStoredName.get(stored);
              const r2Key = mapped?.r2Key || `docs/${stored}`;
              const sha256 = String(uf.sha256 || (await computeSha256Hex(bytes)));
              await env.DOCS_BUCKET.put(r2Key, bytes, {
                httpMetadata: {contentType: String(uf.mime_type || 'application/octet-stream')},
                customMetadata: {sha256, storedName: stored},
              });
              const verified = await env.DOCS_BUCKET.head(r2Key);
              if (!verified) throw new Error(`Failed to verify restored R2 object ${r2Key}`);
              uploadedR2Keys.push(r2Key);
              uploadBytesByStored.set(stored, {sha256, r2Key});
              restoredUploadsCount += 1;
            }
          }

          for (const d of documents) {
            const stored = String(d.stored_name || d.id);
            const r2Info = uploadBytesByStored.get(stored) || docKeyByStoredName.get(stored);
            await env.DB.prepare(
              `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, storage_backend, r2_key, sha256, upload_status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 customer_id=excluded.customer_id, project_id=excluded.project_id,
                 site_visit_id=excluded.site_visit_id, quotation_id=excluded.quotation_id,
                 agreement_id=excluded.agreement_id, worker_id=excluded.worker_id,
                 category=excluded.category, title=excluded.title, file_name=excluded.file_name,
                 stored_name=excluded.stored_name, mime_type=excluded.mime_type,
                 file_size=excluded.file_size, caption=excluded.caption, notes=excluded.notes,
                 archived=excluded.archived, is_protected=excluded.is_protected,
                 storage_backend=excluded.storage_backend, r2_key=excluded.r2_key,
                 sha256=excluded.sha256, upload_status=excluded.upload_status,
                 updated_at=excluded.updated_at`,
            )
              .bind(
                String(d.id),
                d.customer_id ? String(d.customer_id) : null,
                d.project_id ? String(d.project_id) : null,
                d.site_visit_id ? String(d.site_visit_id) : null,
                d.quotation_id ? String(d.quotation_id) : null,
                d.agreement_id ? String(d.agreement_id) : null,
                d.worker_id ? String(d.worker_id) : null,
                String(d.category || 'General'),
                String(d.title || d.file_name || 'Document'),
                String(d.file_name || 'document'),
                stored,
                String(d.mime_type || 'application/octet-stream'),
                Number(d.file_size || 0),
                String(d.caption || ''),
                String(d.notes || ''),
                Number(Boolean(d.archived)),
                Number(Boolean(d.is_protected)),
                env.DOCS_BUCKET ? 'r2' : String(d.storage_backend || 'r2'),
                r2Info?.r2Key || String(d.r2_key || `docs/${stored}`),
                r2Info?.sha256 || String(d.sha256 || ''),
                String(d.upload_status || 'committed'),
                String(d.created_at || now),
                String(d.updated_at || now),
              )
              .run();
          }

          for (const s of appSettings) {
            await env.DB.prepare(
              `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
            )
              .bind(String(s.key), String(s.value_json), String(s.updated_at || now))
              .run();
          }

          for (const l of workerCatLinks) {
            await env.DB.prepare(
              `INSERT INTO worker_category_links (worker_id, category_id, is_primary) VALUES (?, ?, ?) ON CONFLICT(worker_id, category_id) DO UPDATE SET is_primary=excluded.is_primary`,
            )
              .bind(String(l.worker_id), String(l.category_id), Number(Boolean(l.is_primary)))
              .run();
          }

          for (const sk of workerSkills) {
            await env.DB.prepare(
              `INSERT INTO worker_skills (id, worker_id, skill_name) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET worker_id=excluded.worker_id, skill_name=excluded.skill_name`,
            )
              .bind(String(sk.id || makeId('wsk')), String(sk.worker_id), String(sk.skill_name))
              .run();
          }

          for (const a of workerAssignments) {
            await env.DB.prepare(
              `INSERT INTO worker_project_assignments
               (id, worker_id, project_id, site_visit_id, agreement_id, role_title, work_status, start_date,
                end_date, daily_rate_agreed, attendance_days, total_paid, payment_status, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 worker_id=excluded.worker_id, project_id=excluded.project_id,
                 site_visit_id=excluded.site_visit_id, agreement_id=excluded.agreement_id,
                 role_title=excluded.role_title, work_status=excluded.work_status,
                 start_date=excluded.start_date, end_date=excluded.end_date,
                 daily_rate_agreed=excluded.daily_rate_agreed, attendance_days=excluded.attendance_days,
                 total_paid=excluded.total_paid, payment_status=excluded.payment_status,
                 notes=excluded.notes, updated_at=excluded.updated_at`,
            )
              .bind(
                String(a.id),
                String(a.worker_id),
                a.project_id ? String(a.project_id) : null,
                a.site_visit_id ? String(a.site_visit_id) : null,
                a.agreement_id ? String(a.agreement_id) : null,
                String(a.role_title || ''),
                String(a.work_status || 'Assigned'),
                String(a.start_date || ''),
                String(a.end_date || ''),
                String(a.daily_rate_agreed || ''),
                Number(a.attendance_days || 0),
                String(a.total_paid || ''),
                String(a.payment_status || 'Pending'),
                String(a.notes || ''),
                String(a.created_at || now),
                String(a.updated_at || now),
              )
              .run();
          }

          for (const n of workerNotes) {
            await env.DB.prepare(
              `INSERT INTO worker_notes (id, worker_id, note_text, note_type, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET worker_id=excluded.worker_id, note_text=excluded.note_text, note_type=excluded.note_type`,
            )
              .bind(
                String(n.id),
                String(n.worker_id),
                String(n.note_text || ''),
                String(n.note_type || 'General'),
                String(n.created_at || now),
              )
              .run();
          }

          for (const wd of workerDocuments) {
            await env.DB.prepare(
              `INSERT INTO worker_documents (worker_id, document_id, created_at) VALUES (?, ?, ?) ON CONFLICT(worker_id, document_id) DO UPDATE SET created_at=excluded.created_at`,
            )
              .bind(String(wd.worker_id), String(wd.document_id), String(wd.created_at || now))
              .run();
          }

          for (const rc of refCounters) {
            const ck = String(rc.counter_key || '').trim();
            const ls = Number(rc.last_serial || 0);
            if (ck && Number.isFinite(ls)) {
              await env.DB.prepare(
                `INSERT INTO ref_counters (counter_key, last_serial) VALUES (?, ?) ON CONFLICT(counter_key) DO UPDATE SET last_serial = MAX(ref_counters.last_serial, excluded.last_serial)`,
              )
                .bind(ck, ls)
                .run();
            }
          }

          for (const kd of knowledgeDocuments) {
            await env.DB.prepare(
              `INSERT INTO knowledge_documents
               (id, slug, document_id, title_bn, title_en, category, document_type, language, status, source_file_name, source_sha256, page_count, extracted_pages_count, failed_pages_count, extraction_log_json, tags_json, is_protected, created_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 document_id=excluded.document_id, title_bn=excluded.title_bn, title_en=excluded.title_en,
                 category=excluded.category, document_type=excluded.document_type, language=excluded.language,
                 status=excluded.status, source_file_name=excluded.source_file_name,
                 source_sha256=excluded.source_sha256, page_count=excluded.page_count,
                 extracted_pages_count=excluded.extracted_pages_count, failed_pages_count=excluded.failed_pages_count,
                 extraction_log_json=excluded.extraction_log_json, tags_json=excluded.tags_json,
                 is_protected=excluded.is_protected, updated_at=excluded.updated_at`,
            )
              .bind(
                String(kd.id),
                String(kd.slug),
                kd.document_id ? String(kd.document_id) : null,
                String(kd.title_bn || ''),
                String(kd.title_en || ''),
                String(kd.category || 'Surface Preparation & Wall Finishing'),
                String(kd.document_type || 'Technical Guide'),
                String(kd.language || 'Bengali / English'),
                String(kd.status || 'draft'),
                String(kd.source_file_name || ''),
                String(kd.source_sha256 || ''),
                Number(kd.page_count || 0),
                Number(kd.extracted_pages_count || 0),
                Number(kd.failed_pages_count || 0),
                typeof kd.extraction_log_json === 'string'
                  ? kd.extraction_log_json
                  : JSON.stringify(kd.extraction_log || []),
                typeof kd.tags_json === 'string' ? kd.tags_json : JSON.stringify(kd.tags || []),
                Number(Boolean(kd.is_protected)),
                String(kd.created_by || ''),
                String(kd.created_at || now),
                String(kd.updated_at || now),
              )
              .run();
          }

          for (const kp of knowledgePages) {
            await env.DB.prepare(
              `INSERT INTO knowledge_pages
               (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text, char_count, extraction_status, error_message, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 section_heading=excluded.section_heading, raw_text=excluded.raw_text,
                 normalized_text=excluded.normalized_text, keywords_text=excluded.keywords_text,
                 char_count=excluded.char_count, extraction_status=excluded.extraction_status,
                 error_message=excluded.error_message, updated_at=excluded.updated_at`,
            )
              .bind(
                String(kp.id),
                String(kp.knowledge_doc_id),
                Number(kp.page_number),
                String(kp.section_heading || ''),
                String(kp.raw_text || ''),
                String(kp.normalized_text || ''),
                String(kp.keywords_text || ''),
                Number(kp.char_count || 0),
                String(kp.extraction_status || 'extracted'),
                String(kp.error_message || ''),
                String(kp.created_at || now),
                String(kp.updated_at || now),
              )
              .run();
          }

          for (const kc of knowledgeChunks) {
            await env.DB.prepare(
              `INSERT INTO knowledge_chunks
               (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 section_heading=excluded.section_heading, chunk_text=excluded.chunk_text,
                 normalized_text=excluded.normalized_text, char_count=excluded.char_count`,
            )
              .bind(
                String(kc.id),
                String(kc.knowledge_doc_id),
                Number(kc.page_number),
                Number(kc.chunk_index),
                String(kc.section_heading || ''),
                String(kc.chunk_text || ''),
                String(kc.normalized_text || ''),
                Number(kc.char_count || 0),
                String(kc.created_at || now),
              )
              .run();
          }

          if (rawMode === 'overwrite' && env.DOCS_BUCKET) {
            const keepKeys = new Set<string>();
            for (const d of documents) {
              const stored = String(d.stored_name || '');
              const mapped = uploadBytesByStored.get(stored) || docKeyByStoredName.get(stored);
              if (mapped?.r2Key) keepKeys.add(mapped.r2Key);
              else if (d.r2_key) keepKeys.add(String(d.r2_key));
              else if (stored) keepKeys.add(`docs/${stored}`);
            }
            let cursor: string | undefined;
            do {
              const listed = await env.DOCS_BUCKET.list({prefix: 'docs/', cursor});
              for (const obj of listed.objects) {
                if (!keepKeys.has(obj.key)) {
                  await env.DOCS_BUCKET.delete(obj.key).catch(() => {});
                }
              }
              cursor = listed.truncated ? listed.cursor : undefined;
            } while (cursor);
          }

          return json({
            ok: true,
            counts: {
              customers: customers.length,
              quotations: quotations.length,
              agreements: agreements.length,
              projects: projects.length,
              site_visits: siteVisits.length,
              followups: followups.length,
              documents: documents.length,
              workers: workers.length,
              ref_counters: refCounters.length,
              upload_files: restoredUploadsCount,
              knowledge_documents: knowledgeDocuments.length,
            },
            migratedFrom:
              typeof backup.migratedFromApp === 'string' ? backup.migratedFromApp : undefined,
          });
        } catch {
          if (env.DOCS_BUCKET && uploadedR2Keys.length > 0) {
            await Promise.all(uploadedR2Keys.map((k) => env.DOCS_BUCKET!.delete(k).catch(() => {})));
          }
          return json({error: 'Restore failed due to a database constraint or storage error.'}, 500);
        }
      }

      // ---------------- TECHNICAL KNOWLEDGE LIBRARY & AI BUILDING DOCTOR ----------------
      if (pathname === '/api/knowledge/documents' && method === 'GET') {
        const isPrivileged = authUser.role === 'admin' || authUser.role === 'staff';
        const statusParam = searchParams.get('status') || '';
        const categoryParam = searchParams.get('category') || '';
        const languageParam = searchParams.get('language') || '';
        const qParam = (searchParams.get('q') || '').trim();

        let sql = `SELECT kd.*, d.file_size, d.mime_type FROM knowledge_documents kd LEFT JOIN documents d ON d.id = kd.document_id WHERE 1=1`;
        const sqlParams: string[] = [];
        const effStatus = isPrivileged ? statusParam : 'published';
        if (effStatus && effStatus !== 'all' && isValidKnowledgeStatus(effStatus)) {
          sql += ` AND kd.status = ?`;
          sqlParams.push(effStatus);
        }
        if (categoryParam && categoryParam !== 'All') {
          sql += ` AND kd.category = ?`;
          sqlParams.push(categoryParam);
        }
        if (languageParam && languageParam !== 'All') {
          sql += ` AND kd.language LIKE ?`;
          sqlParams.push(`%${languageParam}%`);
        }
        if (qParam) {
          const like = `%${qParam}%`;
          sql += ` AND (kd.title_bn LIKE ? OR kd.title_en LIKE ? OR kd.category LIKE ? OR kd.tags_json LIKE ?)`;
          sqlParams.push(like, like, like, like);
        }
        sql += ` ORDER BY kd.is_protected DESC, kd.updated_at DESC`;
        const rows = await env.DB.prepare(sql).bind(...sqlParams).all<Record<string, unknown>>();
        return json({
          documents: rows.results.map((r) => ({
            ...r,
            extraction_log: parseJsonSafe(String(r.extraction_log_json || '[]'), []),
            tags: parseJsonSafe(String(r.tags_json || '[]'), []),
          })),
        });
      }

      if (pathname === '/api/knowledge/search' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        if (!q) return json({hits: [], query: ''});
        const isPrivileged = authUser.role === 'admin' || authUser.role === 'staff';
        const statusParam = searchParams.get('status') || 'published';
        const effStatus = isPrivileged ? statusParam : 'published';

        let sql = `SELECT kc.id, kc.knowledge_doc_id, kc.page_number, kc.chunk_index, kc.section_heading,
                          kc.chunk_text, kc.normalized_text,
                          kd.slug as doc_slug, kd.document_id, kd.title_bn, kd.title_en,
                          kd.category, kd.document_type, kd.language, kd.status as doc_status,
                          kd.page_count, kd.tags_json
                   FROM knowledge_chunks kc
                   JOIN knowledge_documents kd ON kd.id = kc.knowledge_doc_id
                   WHERE 1=1`;
        const sqlParams: string[] = [];
        if (effStatus !== 'all' && isValidKnowledgeStatus(effStatus)) {
          sql += ` AND kd.status = ?`;
          sqlParams.push(effStatus);
        } else if (!isPrivileged) {
          sql += ` AND kd.status = 'published'`;
        }
        const categoryParam = searchParams.get('category') || '';
        const docIdParam = searchParams.get('doc_id') || '';
        if (categoryParam && categoryParam !== 'All') {
          sql += ` AND kd.category = ?`;
          sqlParams.push(categoryParam);
        }
        if (docIdParam && docIdParam !== 'all') {
          sql += ` AND kd.id = ?`;
          sqlParams.push(docIdParam);
        }
        const rows = await env.DB.prepare(sql)
          .bind(...sqlParams)
          .all<Omit<KnowledgeSearchCandidate, 'tags'> & {tags_json?: string}>();
        const candidates: KnowledgeSearchCandidate[] = rows.results.map((r) => ({
          ...r,
          tags: parseJsonSafe(String(r.tags_json || '[]'), []) as string[],
        }));
        const hits = rankKnowledgeSearch(candidates, q, {
          limit: Math.min(30, Math.max(1, Number(searchParams.get('limit') || 12))),
          docIdFilter: docIdParam && docIdParam !== 'all' ? docIdParam : undefined,
          languageFilter: searchParams.get('language') || undefined,
        });
        return json({hits, query: q});
      }

      if (pathname === '/api/knowledge/documents' && method === 'POST') {
        if (!env.DOCS_BUCKET) {
          return json({error: 'Document object storage (DOCS_BUCKET) is not configured.'}, 503);
        }
        const rawB64 = String(body.content_base64 || '');
        if (!rawB64) return json({error: 'PDF content_base64 is required.'}, 400);
        const bytes = base64ToBytes(rawB64);
        if (!bytes.byteLength || bytes.byteLength > MAX_UPLOAD_BYTES) {
          return json({error: `PDF size must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`}, 400);
        }
        if (!isValidPdfBytes(bytes)) {
          return json({error: 'Invalid PDF file: missing %PDF- header or valid PDF EOF structure.'}, 400);
        }
        const safeName = sanitizeFileName(String(body.file_name || 'technical-guide.pdf'));
        const finalName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
        const titleBn = String(body.title_bn ?? body.title ?? '').trim();
        const titleEn = String(body.title_en || '').trim();
        if (!titleBn && !titleEn) {
          return json({error: 'At least a Bengali or English document title is required.'}, 400);
        }
        const now = nowIso();
        const sha256 = await computeSha256Hex(bytes);
        const dupByHash = await env.DB.prepare(
          `SELECT id, slug, title_bn, title_en FROM knowledge_documents WHERE source_sha256 = ?`,
        )
          .bind(sha256)
          .first<Record<string, unknown>>();
        if (dupByHash) {
          return json(
            {
              error: `Identical document content (SHA-256 match) is already indexed as "${String(dupByHash.title_bn || dupByHash.title_en || dupByHash.slug)}". Re-index the existing document instead of creating a duplicate.`,
            },
            409,
          );
        }
        const kdocId = makeId('kdoc');
        const docId = makeId('doc');
        const storedName = `${docId}_${finalName}`;
        const r2Key = buildR2DocKey(docId, finalName);
        const slug = String(body.slug || `${finalName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${kdocId.slice(-6)}`);
        const skipIndex = Boolean(body.skip_index);
        const requestedStatus = body.status ? (String(body.status).trim() as KnowledgeDocStatus) : undefined;
        const tags = Array.isArray(body.tags)
          ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
          : [];

        const extraction = skipIndex
          ? {validPdf: true, pageCount: 0, extractedPagesCount: 0, failedPagesCount: 0, pages: [], error: ''}
          : await extractPdfPages(bytes);

        let finalStatus: KnowledgeDocStatus = 'draft';
        if (!skipIndex && extraction.extractedPagesCount > 0) {
          finalStatus =
            requestedStatus === 'published' || requestedStatus === 'archived'
              ? requestedStatus
              : 'indexed';
        }

        const logs: Array<Record<string, unknown>> = [
          {at: now, event: 'registered', message: `Registered source PDF (${finalName}, ${bytes.byteLength} bytes).`},
        ];

        await env.DOCS_BUCKET.put(r2Key, bytes, {
          httpMetadata: {contentType: 'application/pdf'},
          customMetadata: {sha256, storedName},
        });
        const headCheck = await env.DOCS_BUCKET.head(r2Key);
        if (!headCheck) {
          await env.DOCS_BUCKET.delete(r2Key).catch(() => {});
          return json({error: 'Failed to verify knowledge PDF upload in object storage.'}, 500);
        }

        try {
          await env.DB.prepare(
            `INSERT INTO documents (id, customer_id, project_id, site_visit_id, quotation_id, agreement_id, worker_id, category, title, file_name, stored_name, mime_type, file_size, caption, notes, archived, is_protected, storage_backend, r2_key, sha256, upload_status, created_at, updated_at)
             VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, 'Technical Knowledge', ?, ?, ?, 'application/pdf', ?, ?, ?, 0, ?, 'r2', ?, ?, 'committed', ?, ?)`,
          )
            .bind(
              docId,
              titleBn || titleEn || finalName,
              finalName,
              storedName,
              bytes.byteLength,
              titleEn,
              `Linked to Technical Knowledge Library (${slug})`,
              Number(Boolean(body.is_protected)),
              r2Key,
              sha256,
              now,
              now,
            )
            .run();

          for (const p of extraction.pages) {
            if (p.status === 'failed') {
              logs.push({at: now, event: 'page_extraction_failed', pageNumber: p.pageNumber, status: 'failed', message: p.error || 'Page stream failed.'});
            }
          }
          if (!skipIndex) {
            logs.push({at: now, event: 'indexed', status: extraction.failedPagesCount > 0 ? 'partial' : 'complete', message: `Processed ${extraction.pageCount} pages (${extraction.extractedPagesCount} extracted, ${extraction.failedPagesCount} failed).`});
          }

          await env.DB.prepare(
            `INSERT INTO knowledge_documents (id, slug, document_id, title_bn, title_en, category, document_type, language, status, source_file_name, source_sha256, page_count, extracted_pages_count, failed_pages_count, extraction_log_json, tags_json, is_protected, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              kdocId,
              slug,
              docId,
              titleBn,
              titleEn,
              String(body.category || 'Surface Preparation & Wall Finishing'),
              String(body.document_type || 'Technical Guide'),
              String(body.language || 'Bengali / English'),
              finalStatus,
              finalName,
              sha256,
              extraction.pageCount,
              extraction.extractedPagesCount,
              extraction.failedPagesCount,
              JSON.stringify(logs),
              JSON.stringify(tags),
              Number(Boolean(body.is_protected)),
              authUser.email,
              now,
              now,
            )
            .run();

          for (const p of extraction.pages) {
            const cleanRaw = sanitizeExtractedText(p.rawText);
            const heading = cleanRaw ? detectPageSectionHeading(cleanRaw, p.pageNumber) : `Page ${p.pageNumber}`;
            const norm = cleanRaw ? normalizeKnowledgeSearchText(cleanRaw) : '';
            const kw = cleanRaw ? extractPageKeywords(cleanRaw, heading) : '';
            await env.DB.prepare(
              `INSERT INTO knowledge_pages (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text, char_count, extraction_status, error_message, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(makeId('kpg'), kdocId, p.pageNumber, heading, cleanRaw, norm, kw, cleanRaw.length, p.status, p.error || '', now, now)
              .run();

            if (cleanRaw) {
              for (const ch of chunkPageText(cleanRaw, p.pageNumber, heading)) {
                await env.DB.prepare(
                  `INSERT INTO knowledge_chunks (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                  .bind(makeId('kch'), kdocId, ch.pageNumber, ch.chunkIndex, ch.sectionHeading, ch.chunkText, ch.normalizedText, ch.charCount, now)
                  .run();
              }
            }
          }
        } catch {
          await env.DOCS_BUCKET.delete(r2Key).catch(() => {});
          await env.DB.prepare(`DELETE FROM knowledge_documents WHERE id = ?`).bind(kdocId).run().catch(() => {});
          await env.DB.prepare(`DELETE FROM documents WHERE id = ?`).bind(docId).run().catch(() => {});
          return json({error: 'Failed to store knowledge document.'}, 500);
        }

        const created = await env.DB.prepare(
          `SELECT kd.*, d.file_size, d.mime_type FROM knowledge_documents kd LEFT JOIN documents d ON d.id = kd.document_id WHERE kd.id = ?`,
        )
          .bind(kdocId)
          .first<Record<string, unknown>>();
        return json({
          document: {
            ...created,
            extraction_log: parseJsonSafe(String(created?.extraction_log_json || '[]'), []),
            tags: parseJsonSafe(String(created?.tags_json || '[]'), []),
          },
        });
      }

      if (
        pathname.startsWith('/api/knowledge/documents/') &&
        pathname.endsWith('/reindex') &&
        method === 'POST'
      ) {
        if (!env.DOCS_BUCKET) {
          return json({error: 'Document object storage (DOCS_BUCKET) is not configured.'}, 503);
        }
        const id = decodeURIComponent(
          pathname.slice('/api/knowledge/documents/'.length, -'/reindex'.length),
        );
        const kdoc = await env.DB.prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!kdoc) return json({error: 'Knowledge document not found.'}, 404);
        const docRow = kdoc.document_id
          ? await env.DB.prepare(`SELECT * FROM documents WHERE id = ?`)
              .bind(String(kdoc.document_id))
              .first<Record<string, unknown>>()
          : null;
        if (!docRow) return json({error: 'Linked PDF metadata not found.'}, 404);
        const r2Key = String(docRow.r2_key || '').trim() || `docs/${String(docRow.stored_name || '')}`;
        const obj = await env.DOCS_BUCKET.get(r2Key);
        if (!obj) return json({error: 'Source PDF missing from R2 storage.'}, 404);
        const bytes = new Uint8Array(await obj.arrayBuffer());
        const extraction = await extractPdfPages(bytes);
        const now = nowIso();
        const prevLog = parseJsonSafe(
          String(kdoc.extraction_log_json || '[]'),
          [],
        ) as Array<Record<string, unknown>>;
        const nextLog = [
          ...prevLog,
          {at: now, event: 'reindexed', status: extraction.failedPagesCount > 0 ? 'partial' : 'complete', message: `Re-indexed ${extraction.pageCount} pages (${extraction.extractedPagesCount} extracted, ${extraction.failedPagesCount} failed).`},
        ].slice(-40);
        const curStatus = String(kdoc.status || 'draft');
        const nextStatus = extraction.extractedPagesCount > 0 && curStatus === 'draft' ? 'indexed' : curStatus;

        await env.DB.prepare(
          `UPDATE knowledge_documents SET status=?, page_count=?, extracted_pages_count=?, failed_pages_count=?, extraction_log_json=?, updated_at=? WHERE id=?`,
        )
          .bind(nextStatus, extraction.pageCount, extraction.extractedPagesCount, extraction.failedPagesCount, JSON.stringify(nextLog), now, id)
          .run();

        if (extraction.validPdf) {
          await env.DB.prepare(`DELETE FROM knowledge_chunks WHERE knowledge_doc_id = ?`).bind(id).run();
          await env.DB.prepare(`DELETE FROM knowledge_pages WHERE knowledge_doc_id = ?`).bind(id).run();
          for (const p of extraction.pages) {
            const cleanRaw = sanitizeExtractedText(p.rawText);
            const heading = cleanRaw ? detectPageSectionHeading(cleanRaw, p.pageNumber) : `Page ${p.pageNumber}`;
            const norm = cleanRaw ? normalizeKnowledgeSearchText(cleanRaw) : '';
            const kw = cleanRaw ? extractPageKeywords(cleanRaw, heading) : '';
            await env.DB.prepare(
              `INSERT INTO knowledge_pages (id, knowledge_doc_id, page_number, section_heading, raw_text, normalized_text, keywords_text, char_count, extraction_status, error_message, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(makeId('kpg'), id, p.pageNumber, heading, cleanRaw, norm, kw, cleanRaw.length, p.status, p.error || '', now, now)
              .run();
            if (cleanRaw) {
              for (const ch of chunkPageText(cleanRaw, p.pageNumber, heading)) {
                await env.DB.prepare(
                  `INSERT INTO knowledge_chunks (id, knowledge_doc_id, page_number, chunk_index, section_heading, chunk_text, normalized_text, char_count, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                  .bind(makeId('kch'), id, ch.pageNumber, ch.chunkIndex, ch.sectionHeading, ch.chunkText, ch.normalizedText, ch.charCount, now)
                  .run();
              }
            }
          }
        }
        const updated = await env.DB.prepare(
          `SELECT kd.*, d.file_size, d.mime_type FROM knowledge_documents kd LEFT JOIN documents d ON d.id = kd.document_id WHERE kd.id = ?`,
        )
          .bind(id)
          .first<Record<string, unknown>>();
        return json({
          document: {
            ...updated,
            extraction_log: parseJsonSafe(String(updated?.extraction_log_json || '[]'), []),
            tags: parseJsonSafe(String(updated?.tags_json || '[]'), []),
          },
        });
      }

      if (
        pathname.startsWith('/api/knowledge/documents/') &&
        pathname.endsWith('/status') &&
        method === 'PATCH'
      ) {
        const id = decodeURIComponent(
          pathname.slice('/api/knowledge/documents/'.length, -'/status'.length),
        );
        const nextStatusRaw = String(body.status || '').trim();
        const existing = await env.DB.prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Knowledge document not found.'}, 404);
        if (!isValidKnowledgeStatus(nextStatusRaw)) {
          return json({error: 'Invalid status. Expected draft, indexed, published, or archived.'}, 400);
        }
        const check = canTransitionKnowledgeStatus(
          String(existing.status || 'draft'),
          nextStatusRaw,
          Number(existing.extracted_pages_count || 0),
        );
        if (check.allowed === false) return json({error: check.error}, 400);

        const now = nowIso();
        const prevLog = parseJsonSafe(
          String(existing.extraction_log_json || '[]'),
          [],
        ) as Array<Record<string, unknown>>;
        const nextLog = [
          ...prevLog,
          {at: now, event: 'status_changed', status: nextStatusRaw, message: `Status changed from ${String(existing.status)} to ${nextStatusRaw}.`},
        ].slice(-40);
        await env.DB.prepare(
          `UPDATE knowledge_documents SET status = ?, extraction_log_json = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(nextStatusRaw, JSON.stringify(nextLog), now, id)
          .run();
        const updated = await env.DB.prepare(
          `SELECT kd.*, d.file_size, d.mime_type FROM knowledge_documents kd LEFT JOIN documents d ON d.id = kd.document_id WHERE kd.id = ?`,
        )
          .bind(id)
          .first<Record<string, unknown>>();
        return json({
          document: {
            ...updated,
            extraction_log: parseJsonSafe(String(updated?.extraction_log_json || '[]'), []),
            tags: parseJsonSafe(String(updated?.tags_json || '[]'), []),
          },
        });
      }

      if (pathname.startsWith('/api/knowledge/documents/') && method === 'GET') {
        const id = decodeURIComponent(pathname.slice('/api/knowledge/documents/'.length));
        const row = await env.DB.prepare(
          `SELECT kd.*, d.file_size, d.mime_type FROM knowledge_documents kd LEFT JOIN documents d ON d.id = kd.document_id WHERE kd.id = ? OR kd.slug = ?`,
        )
          .bind(id, id)
          .first<Record<string, unknown>>();
        if (!row) return json({error: 'Knowledge document not found.'}, 404);
        const isPrivileged = authUser.role === 'admin' || authUser.role === 'staff';
        if (!isPrivileged && String(row.status) !== 'published') {
          return json({error: 'Only published knowledge documents are visible to viewers.'}, 403);
        }
        const pages = await env.DB.prepare(
          `SELECT id, page_number, section_heading, raw_text, keywords_text, char_count, extraction_status, error_message
           FROM knowledge_pages WHERE knowledge_doc_id = ? ORDER BY page_number ASC`,
        )
          .bind(String(row.id))
          .all();
        return json({
          document: {
            ...row,
            extraction_log: parseJsonSafe(String(row.extraction_log_json || '[]'), []),
            tags: parseJsonSafe(String(row.tags_json || '[]'), []),
          },
          pages: pages.results,
        });
      }

      if (pathname.startsWith('/api/knowledge/documents/') && method === 'DELETE') {
        const denied = requireAdmin();
        if (denied) return denied;
        const id = decodeURIComponent(pathname.slice('/api/knowledge/documents/'.length));
        const existing = await env.DB.prepare(`SELECT * FROM knowledge_documents WHERE id = ?`)
          .bind(id)
          .first<Record<string, unknown>>();
        if (!existing) return json({error: 'Knowledge document not found.'}, 404);
        if (Number(existing.is_protected) === 1) {
          return json(
            {error: 'Protected technical reference document cannot be permanently deleted. Archive it instead.'},
            403,
          );
        }
        if (existing.document_id) {
          const docRow = await env.DB.prepare(`SELECT r2_key, is_protected FROM documents WHERE id = ?`)
            .bind(String(existing.document_id))
            .first<{r2_key: string; is_protected: number}>();
          if (docRow && Number(docRow.is_protected) !== 1) {
            if (env.DOCS_BUCKET && docRow.r2_key) {
              await env.DOCS_BUCKET.delete(docRow.r2_key).catch(() => {});
            }
            await env.DB.prepare(`DELETE FROM documents WHERE id = ? AND is_protected = 0`)
              .bind(String(existing.document_id))
              .run();
          }
        }
        await env.DB.prepare(`DELETE FROM knowledge_documents WHERE id = ?`).bind(id).run();
        return json({ok: true});
      }

      if (pathname === '/api/ai-doctor/ask' && method === 'POST') {
        const query = String(body.query || '').trim();
        if (!query) {
          return json({error: 'Please enter a building or wall finishing question.'}, 400);
        }
        const safeHistory = Array.isArray(body.history)
          ? (body.history as Array<{role?: string; content?: string}>)
              .filter(
                (m) =>
                  m &&
                  (m.role === 'user' || m.role === 'assistant') &&
                  typeof m.content === 'string' &&
                  m.content.trim().length > 0,
              )
              .slice(-6)
              .map((m) => ({
                role: m.role as 'user' | 'assistant',
                content: String(m.content).trim().slice(0, 600),
              }))
          : [];
        let retrievalQuery = query;
        if (query.length < 40 && safeHistory.length > 0) {
          const prevUser = [...safeHistory].reverse().find((m) => m.role === 'user');
          if (prevUser) {
            retrievalQuery = `${prevUser.content.slice(0, 160)} ${query}`;
          }
        }
        const docIdFilter = body.doc_id ? String(body.doc_id) : undefined;
        let sql = `SELECT kc.id, kc.knowledge_doc_id, kc.page_number, kc.chunk_index, kc.section_heading,
                          kc.chunk_text, kc.normalized_text,
                          kd.slug as doc_slug, kd.document_id, kd.title_bn, kd.title_en,
                          kd.category, kd.document_type, kd.language, kd.status as doc_status,
                          kd.page_count, kd.tags_json
                   FROM knowledge_chunks kc
                   JOIN knowledge_documents kd ON kd.id = kc.knowledge_doc_id
                   WHERE kd.status = 'published'`;
        const sqlParams: string[] = [];
        if (docIdFilter && docIdFilter !== 'all') {
          sql += ` AND kd.id = ?`;
          sqlParams.push(docIdFilter);
        }
        const rows = await env.DB.prepare(sql)
          .bind(...sqlParams)
          .all<Omit<KnowledgeSearchCandidate, 'tags'> & {tags_json?: string}>();
        const candidates: KnowledgeSearchCandidate[] = rows.results.map((r) => ({
          ...r,
          tags: parseJsonSafe(String(r.tags_json || '[]'), []) as string[],
        }));
        const hits = rankKnowledgeSearch(candidates, retrievalQuery, {limit: 6, docIdFilter});
        if (!hasSufficientKnowledgeEvidence(query, hits) && !hasSufficientKnowledgeEvidence(retrievalQuery, hits)) {
          return json(buildInsufficientEvidenceDoctorResponse(query));
        }

        const enrichedHits = await Promise.all(
          hits.map(async (h) => {
            const pRow = await env.DB.prepare(
              `SELECT raw_text FROM knowledge_pages WHERE knowledge_doc_id = ? AND page_number = ?`,
            )
              .bind(h.knowledgeDocId, h.pageNumber)
              .first<{raw_text?: string}>();
            return {
              ...h,
              fullPageText: pRow?.raw_text ? sanitizeExtractedText(pRow.raw_text) : h.snippet,
            };
          }),
        );

        const apiKey = String(env.GEMINI_API_KEY || '').trim();
        const hasRealKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
        let fallbackReason: 'gemini_unconfigured' | 'gemini_timeout' | 'gemini_error' | 'citation_unverified' =
          hasRealKey ? 'citation_unverified' : 'gemini_unconfigured';

        if (hasRealKey) {
          try {
            const ai = new GoogleGenAI({
              apiKey,
              httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
            });
            const interaction = await Promise.race([
              ai.interactions.create({
                model: 'gemini-4-hydrogen',
                input: buildGeminiDoctorPrompt(query, enrichedHits, safeHistory),
                system_instruction: buildGeminiDoctorSystemInstruction(),
                store: false,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: JSON.parse(JSON.stringify(AI_DOCTOR_RESPONSE_JSON_SCHEMA)),
                },
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Gemini timeout')), 15000),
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
                const insuff = buildInsufficientEvidenceDoctorResponse(query);
                return json({
                  ...insuff,
                  generationMode: 'gemini',
                  ...(parsed.answer?.trim() ? {answer: sanitizeExtractedText(parsed.answer)} : {}),
                });
              }
              const verifiedCitations = verifyAndMapDoctorCitations(parsed.citedPassages, enrichedHits);
              if (parsed.answer?.trim() && verifiedCitations.length > 0) {
                return json({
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
                });
              }
              fallbackReason = 'citation_unverified';
            } else {
              fallbackReason = 'gemini_error';
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            fallbackReason = msg.toLowerCase().includes('timeout') ? 'gemini_timeout' : 'gemini_error';
          }
        }

        return json({
          ...buildAiDoctorDeterministicAnswer(query, enrichedHits),
          fallbackReason,
        });
      }

      return json({error: 'API endpoint not found.'}, 404);
    } catch (err) {
      if (err instanceof URIError) {
        return json({error: 'Malformed URL encoding in request path.'}, 400);
      }
      const msg = err instanceof Error ? err.message : '';
      if (/no such table/i.test(msg)) {
        return json(
          {error: 'Database schema is not initialized yet. Apply migrations 0001–0005.'},
          503,
        );
      }
      return json({error: 'Internal server error.'}, 500);
    }
  },
};

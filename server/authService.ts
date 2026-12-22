import type express from 'express';
import type {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACCOUNT_LOCKOUT_MS,
  buildAllowedOriginSet,
  buildSecurityHeaders,
  classifyRateLimitCategory,
  constantTimeEqualBytes,
  evaluateCorsOrigin,
  extractBearerToken,
  generateRandomSecretHex,
  hashPassword,
  InMemoryRateLimiter,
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
import {makeId, nowIso} from './db.ts';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

export interface ApiSecurityConfig {
  sessionSecret?: string;
  firebaseProjectId?: string;
  jwksProvider?: JwksProvider;
  allowedOrigins?: string;
  bootstrapSecret?: string;
  adminEmails?: string;
  rateLimitOverride?: Partial<Record<RateLimitCategory, {max: number; windowMs: number}>>;
  disableAuthForLocalDev?: boolean;
}

function loadDefaultFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID.trim();
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {projectId?: string};
      if (parsed.projectId) return parsed.projectId.trim();
    }
  } catch {
    // Fallback below
  }
  return '';
}

export function resolveApiSecurityConfig(options?: ApiSecurityConfig) {
  const envSecret = options?.sessionSecret ?? process.env.AUTH_SESSION_SECRET ?? '';
  const sessionSecret = envSecret.trim().length >= 16 ? envSecret.trim() : generateRandomSecretHex(32);
  const firebaseProjectId =
    options?.firebaseProjectId ?? loadDefaultFirebaseProjectId();
  const bootstrapSecret = (
    options?.bootstrapSecret ??
    process.env.BOOTSTRAP_ADMIN_SECRET ??
    ''
  ).trim();
  const adminEmailsRaw =
    options?.adminEmails ?? process.env.ADMIN_EMAILS ?? '';
  const adminEmailSet = new Set(
    adminEmailsRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const allowedOriginsEnv =
    options?.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? '';

  return {
    sessionSecret,
    firebaseProjectId,
    jwksProvider: options?.jwksProvider,
    bootstrapSecret,
    adminEmailSet,
    allowedOriginsEnv,
    appUrlEnv: process.env.APP_URL ?? '',
    rateLimitOverride: options?.rateLimitOverride || {},
    disableAuthForLocalDev: Boolean(
      options?.disableAuthForLocalDev && process.env.NODE_ENV !== 'production',
    ),
  };
}

function getLocalDevAdminUser(db: DatabaseSync): AuthenticatedUser {
  const row = db
    .prepare(
      `SELECT id, email, display_name, role, auth_provider, token_version
       FROM app_users
       WHERE role = 'admin' AND status = 'active'
       ORDER BY created_at ASC
       LIMIT 1`,
    )
    .get() as Record<string, unknown> | undefined;
  if (row) return sanitizePublicUser(row);
  return {
    id: 'local_dev_admin',
    email: 'local@localhost',
    display_name: 'COLOUR CAT',
    role: 'admin',
    auth_provider: 'local_dev',
    token_version: 1,
  };
}

export function getClientIp(req: express.Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export async function authenticateExpressRequest(
  req: express.Request,
  db: DatabaseSync,
  cfg: ReturnType<typeof resolveApiSecurityConfig>,
): Promise<{ok: true; user: AuthenticatedUser} | {ok: false; status: number; error: string}> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return {ok: false, status: 401, error: 'Authentication required.'};
  }

  const alg = peekJwtAlg(token);
  if (alg === 'HS256') {
    const claims = await verifySessionJwt(token, cfg.sessionSecret);
    if (!claims) {
      return {ok: false, status: 401, error: 'Invalid or expired session token.'};
    }
    const row = db
      .prepare(`SELECT * FROM app_users WHERE id = ?`)
      .get(claims.sub) as Record<string, unknown> | undefined;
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
    const row = db
      .prepare(`SELECT * FROM app_users WHERE firebase_uid = ? OR lower(email) = lower(?)`)
      .get(fbClaims.sub, fbClaims.email) as Record<string, unknown> | undefined;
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

export function requireRole(...roles: UserRole[]): express.RequestHandler {
  return (req, res, next) => {
    if (!req.authUser) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Insufficient permissions. Required role: ${roles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

export function registerExpressSecurityAndAuth(
  app: express.Express,
  db: DatabaseSync,
  options?: ApiSecurityConfig,
) {
  const cfg = resolveApiSecurityConfig(options);
  const limiter = new InMemoryRateLimiter();

  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // CORS + API Security Headers + Rate Limiting
  app.use('/api', (req, res, next) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const effectiveProto =
      forwardedProto === 'https' || forwardedProto === 'http'
        ? forwardedProto
        : req.protocol || 'http';
    const requestOrigin = req.headers.host
      ? `${effectiveProto}://${req.headers.host}`
      : undefined;
    const allowedOrigins = buildAllowedOriginSet({
      allowedOriginsEnv: cfg.allowedOriginsEnv,
      appUrlEnv: cfg.appUrlEnv,
      requestOrigin,
    });
    const cors = evaluateCorsOrigin(req.headers.origin, allowedOrigins);
    if (cors.originHeader) {
      res.setHeader('Access-Control-Allow-Origin', cors.originHeader);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Cache-Control, Pragma',
      );
    }

    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const secHeaders = buildSecurityHeaders({isApi: true, isHttps});
    for (const [k, v] of Object.entries(secHeaders)) {
      res.setHeader(k, v);
    }

    if (req.method === 'OPTIONS') {
      if (req.headers.origin && !cors.allowed) {
        res.status(403).json({error: 'Origin not allowed by CORS policy.'});
        return;
      }
      res.status(204).end();
      return;
    }

    const fullPath = req.originalUrl.split('?')[0];
    if (fullPath !== '/api/health') {
      const category = classifyRateLimitCategory(fullPath, req.method);
      const policy = cfg.rateLimitOverride[category] || RATE_LIMIT_POLICIES[category];
      const clientIp = getClientIp(req);
      const result = limiter.check(`${category}:${clientIp}`, policy.max, policy.windowMs);
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
          error: 'Too many requests. Please wait a moment and try again.',
          retryAfterSec: result.retryAfterSec,
        });
        return;
      }
    }

    next();
  });

  // Public Health endpoint (minimal metadata only)
  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // Public Auth status check (no sensitive data)
  app.get('/api/auth/status', async (req, res) => {
    if (cfg.disableAuthForLocalDev) {
      res.json({
        authenticated: true,
        bootstrapRequired: false,
        authDisabled: true,
        firebaseProjectId: cfg.firebaseProjectId,
        user: getLocalDevAdminUser(db),
      });
      return;
    }
    const adminCountRow = db
      .prepare(`SELECT COUNT(*) as c FROM app_users WHERE role = 'admin' AND status = 'active'`)
      .get() as {c: number};
    const bootstrapRequired = (adminCountRow?.c || 0) === 0;
    let user: AuthenticatedUser | null = null;
    if (req.headers.authorization) {
      const check = await authenticateExpressRequest(req, db, cfg);
      if (check.ok) user = check.user;
    }
    res.json({
      authenticated: Boolean(user),
      bootstrapRequired,
      authDisabled: false,
      firebaseProjectId: cfg.firebaseProjectId,
      user,
    });
  });

  // First-Run Initial Admin Bootstrap (locks permanently once 1 active admin exists)
  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    if (cfg.bootstrapSecret) {
      const provided = String(
        req.headers['x-bootstrap-secret'] || req.body?.bootstrapSecret || '',
      );
      const enc = new TextEncoder();
      if (
        !provided ||
        !constantTimeEqualBytes(enc.encode(provided), enc.encode(cfg.bootstrapSecret))
      ) {
        res.status(403).json({error: 'Invalid setup authorization key.'});
        return;
      }
    }

    const preCount = db
      .prepare(`SELECT COUNT(*) as c FROM app_users WHERE role = 'admin'`)
      .get() as {c: number};
    if ((preCount?.c || 0) > 0) {
      res.status(409).json({
        error: 'An administrator account already exists. Please sign in normally.',
      });
      return;
    }

    const body = req.body || {};
    const idToken = String(body.idToken || '').trim();
    const now = nowIso();

    let email = '';
    let displayName = '';
    let firebaseUid = '';
    let authProvider = 'password';
    let passwordHash = '';

    if (idToken) {
      if (!cfg.firebaseProjectId) {
        res.status(400).json({error: 'Firebase authentication is not configured.'});
        return;
      }
      const fbClaims = await verifyFirebaseIdToken(idToken, {
        projectId: cfg.firebaseProjectId,
        jwksProvider: cfg.jwksProvider,
      });
      if (!fbClaims) {
        res.status(401).json({error: 'Invalid or expired Google sign-in token.'});
        return;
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
        res.status(400).json({error: 'Valid administrator email address is required.'});
        return;
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        res.status(400).json({error: pwErr});
        return;
      }
      passwordHash = await hashPassword(password);
    }

    const userId = makeId('usr');
    let txOpen = false;
    try {
      db.exec('BEGIN IMMEDIATE;');
      txOpen = true;
      const lockedCount = db
        .prepare(`SELECT COUNT(*) as c FROM app_users WHERE role = 'admin'`)
        .get() as {c: number};
      if ((lockedCount?.c || 0) > 0) {
        db.exec('ROLLBACK;');
        txOpen = false;
        res.status(409).json({
          error: 'An administrator account already exists. Please sign in normally.',
        });
        return;
      }

      db.prepare(
        `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, 'admin', 'active', ?, ?, ?, 1, 0, '', ?, ?, ?)`,
      ).run(userId, email, displayName, authProvider, firebaseUid, passwordHash, now, now, now);

      db.exec('COMMIT;');
      txOpen = false;
    } catch (err) {
      if (txOpen) db.exec('ROLLBACK;');
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({error: 'Email is already registered.'});
        return;
      }
      res.status(500).json({error: 'Could not initialize administrator account.'});
      return;
    }

    const row = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(userId) as Record<
      string,
      unknown
    >;
    const token = await signSessionJwt(
      {userId, email, tokenVersion: 1},
      cfg.sessionSecret,
    );
    res.json({user: sanitizePublicUser(row), token});
  });

  // Password Login
  app.post('/api/auth/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({error: 'Email and password are required.'});
      return;
    }

    const row = db
      .prepare(`SELECT * FROM app_users WHERE lower(email) = lower(?)`)
      .get(email) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(401).json({error: 'Invalid email or password.'});
      return;
    }

    const lockedUntil = String(row.locked_until || '');
    if (lockedUntil) {
      const lockedMs = new Date(lockedUntil).getTime();
      if (Number.isFinite(lockedMs) && lockedMs > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((lockedMs - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: 'Account temporarily locked due to repeated failed sign-in attempts.',
          retryAfterSec,
        });
        return;
      }
    }

    if (String(row.status) !== 'active') {
      res.status(403).json({error: 'This account has been disabled by an administrator.'});
      return;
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
      db.prepare(
        `UPDATE app_users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
      ).run(nextFails, nextLock, now, String(row.id));

      if (nextLock) {
        res.setHeader('Retry-After', String(Math.ceil(ACCOUNT_LOCKOUT_MS / 1000)));
        res.status(429).json({
          error: 'Too many failed sign-in attempts. Account temporarily locked for 15 minutes.',
        });
        return;
      }
      res.status(401).json({error: 'Invalid email or password.'});
      return;
    }

    db.prepare(
      `UPDATE app_users SET failed_login_count = 0, locked_until = '', last_login_at = ?, updated_at = ? WHERE id = ?`,
    ).run(now, now, String(row.id));

    const tokenVersion = Number(row.token_version || 1);
    const token = await signSessionJwt(
      {userId: String(row.id), email: String(row.email), tokenVersion},
      cfg.sessionSecret,
    );
    res.json({user: sanitizePublicUser(row), token});
  });

  // Firebase ID Token Exchange -> Server Session JWT
  app.post('/api/auth/firebase', async (req, res) => {
    const idToken =
      String(req.body?.idToken || '').trim() ||
      extractBearerToken(req.headers.authorization) ||
      '';
    if (!idToken) {
      res.status(400).json({error: 'Firebase ID token is required.'});
      return;
    }
    if (!cfg.firebaseProjectId) {
      res.status(503).json({error: 'Firebase authentication is not configured.'});
      return;
    }
    const fbClaims = await verifyFirebaseIdToken(idToken, {
      projectId: cfg.firebaseProjectId,
      jwksProvider: cfg.jwksProvider,
    });
    if (!fbClaims) {
      res.status(401).json({error: 'Invalid or expired Firebase ID token.'});
      return;
    }

    const now = nowIso();
    let row = db
      .prepare(`SELECT * FROM app_users WHERE firebase_uid = ? OR lower(email) = lower(?)`)
      .get(fbClaims.sub, fbClaims.email) as Record<string, unknown> | undefined;

    if (!row && cfg.adminEmailSet.has(fbClaims.email.toLowerCase())) {
      const userId = makeId('usr');
      db.prepare(
        `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, 'admin', 'active', 'firebase', ?, '', 1, 0, '', ?, ?, ?)`,
      ).run(userId, fbClaims.email.toLowerCase(), fbClaims.name, fbClaims.sub, now, now, now);
      row = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(userId) as Record<
        string,
        unknown
      >;
    }

    if (!row) {
      res.status(403).json({
        error: 'This Google account is not authorized. Ask an administrator to invite your email.',
      });
      return;
    }
    if (String(row.status) !== 'active') {
      res.status(403).json({error: 'This account has been disabled by an administrator.'});
      return;
    }

    db.prepare(
      `UPDATE app_users SET firebase_uid = COALESCE(NULLIF(firebase_uid, ''), ?), last_login_at = ?, updated_at = ? WHERE id = ?`,
    ).run(fbClaims.sub, now, now, String(row.id));

    const tokenVersion = Number(row.token_version || 1);
    const token = await signSessionJwt(
      {userId: String(row.id), email: String(row.email), tokenVersion},
      cfg.sessionSecret,
    );
    res.json({user: sanitizePublicUser(row), token});
  });

  // Logout (revokes current session token version if valid HS256 token present)
  app.post('/api/auth/logout', async (req, res) => {
    const auth = await authenticateExpressRequest(req, db, cfg);
    if (auth.ok) {
      db.prepare(
        `UPDATE app_users SET token_version = token_version + 1, updated_at = ? WHERE id = ?`,
      ).run(nowIso(), auth.user.id);
    }
    res.json({ok: true});
  });

  // Global Private API Authentication Guard for all routes below
  app.use('/api', async (req, res, next) => {
    if (cfg.disableAuthForLocalDev) {
      req.authUser = getLocalDevAdminUser(db);
      next();
      return;
    }
    const auth = await authenticateExpressRequest(req, db, cfg);
    if (auth.ok === false) {
      res.status(auth.status).json({error: auth.error});
      return;
    }
    req.authUser = auth.user;
    next();
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({user: req.authUser});
  });

  // Admin User Management (RBAC: Admin Only)
  app.get('/api/auth/users', requireRole('admin'), (_req, res) => {
    const users = db
      .prepare(
        `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at
         FROM app_users
         ORDER BY created_at ASC`,
      )
      .all();
    res.json({users});
  });

  app.post('/api/auth/users', requireRole('admin'), async (req, res) => {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const displayName = String(body.display_name || email.split('@')[0] || 'User').trim();
    const roleRaw = String(body.role || 'staff');
    const role: UserRole =
      roleRaw === 'admin' || roleRaw === 'staff' || roleRaw === 'viewer' ? roleRaw : 'staff';
    const authProvider = String(body.auth_provider || 'password') === 'firebase' ? 'firebase' : 'password';
    const password = String(body.password || '');

    if (!isValidEmail(email)) {
      res.status(400).json({error: 'Valid email address is required.'});
      return;
    }

    let passwordHash = '';
    if (authProvider === 'password') {
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        res.status(400).json({error: pwErr});
        return;
      }
      passwordHash = await hashPassword(password);
    }

    const existing = db
      .prepare(`SELECT id FROM app_users WHERE lower(email) = lower(?)`)
      .get(email);
    if (existing) {
      res.status(409).json({error: 'A user with that email already exists.'});
      return;
    }

    const id = makeId('usr');
    const now = nowIso();
    db.prepare(
      `INSERT INTO app_users (id, email, display_name, role, status, auth_provider, firebase_uid, password_hash, token_version, failed_login_count, locked_until, last_login_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, '', ?, 1, 0, '', '', ?, ?)`,
    ).run(id, email, displayName, role, authProvider, passwordHash, now, now);

    const created = db
      .prepare(
        `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at FROM app_users WHERE id = ?`,
      )
      .get(id);
    res.json({user: created});
  });

  app.patch('/api/auth/users/:id', requireRole('admin'), async (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const existing = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(targetId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'User not found.'});
      return;
    }

    const body = req.body || {};
    const nextRoleRaw = body.role !== undefined ? String(body.role) : String(existing.role);
    if (!['admin', 'staff', 'viewer'].includes(nextRoleRaw)) {
      res.status(400).json({error: 'Invalid role.'});
      return;
    }
    const nextStatusRaw = body.status !== undefined ? String(body.status) : String(existing.status);
    if (!['active', 'disabled'].includes(nextStatusRaw)) {
      res.status(400).json({error: 'Invalid user status.'});
      return;
    }

    // Prevent removing/disabling the last active admin
    if (String(existing.role) === 'admin' && (nextRoleRaw !== 'admin' || nextStatusRaw !== 'active')) {
      const otherAdmins = db
        .prepare(
          `SELECT COUNT(*) as c FROM app_users WHERE role = 'admin' AND status = 'active' AND id != ?`,
        )
        .get(targetId) as {c: number};
      if ((otherAdmins?.c || 0) === 0) {
        res.status(409).json({error: 'Cannot demote or disable the only active administrator.'});
        return;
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
      if (pwErr) {
        res.status(400).json({error: pwErr});
        return;
      }
      nextPasswordHash = await hashPassword(body.password);
      bumpTokenVer = 1;
    }

    const now = nowIso();
    db.prepare(
      `UPDATE app_users
       SET display_name = ?, role = ?, status = ?, password_hash = ?,
           token_version = token_version + ?, failed_login_count = 0, locked_until = '', updated_at = ?
       WHERE id = ?`,
    ).run(nextDisplayName, nextRoleRaw, nextStatusRaw, nextPasswordHash, bumpTokenVer, now, targetId);

    const updated = db
      .prepare(
        `SELECT id, email, display_name, role, status, auth_provider, last_login_at, created_at, updated_at FROM app_users WHERE id = ?`,
      )
      .get(targetId);
    res.json({user: updated});
  });

  // Global mutation guard: Viewer role is strictly read-only across business endpoints
  app.use('/api', (req, res, next) => {
    const method = req.method;
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }
    const fullPath = req.originalUrl.split('?')[0];
    if (
      fullPath === '/api/customers/check-duplicate' ||
      fullPath === '/api/workers/check-duplicates' ||
      fullPath === '/api/ai-doctor/ask'
    ) {
      next();
      return;
    }
    if (!req.authUser || (req.authUser.role !== 'admin' && req.authUser.role !== 'staff')) {
      res.status(403).json({error: 'Read-only viewers cannot modify workspace records.'});
      return;
    }
    next();
  });

  return cfg;
}

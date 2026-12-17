// Runtime-agnostic WebCrypto security, auth, RBAC, CORS, CSP, and rate-limit core
// Shared between Node/Express backend and Cloudflare Worker without Node built-in dependencies.

export type UserRole = 'admin' | 'staff' | 'viewer';
export type UserStatus = 'active' | 'disabled';

export interface AppUserRecord {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  auth_provider: string;
  firebase_uid: string;
  password_hash: string;
  token_version: number;
  failed_login_count: number;
  locked_until: string;
  last_login_at: string;
  created_at: string;
  updated_at: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  auth_provider: string;
  token_version: number;
}

export interface SessionJwtClaims {
  iss: string;
  aud: string;
  sub: string;
  email: string;
  ver: number;
  iat: number;
  exp: number;
}

export interface FirebaseJwk {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

export interface FirebaseVerifiedClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
}

export type JwksProvider = () => Promise<FirebaseJwk[]>;

const GOOGLE_FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: {keys: FirebaseJwk[]; expiresAtMs: number} | null = null;

export const JWT_ISSUER = 'cc-bms-pro';
export const JWT_AUDIENCE = 'cc-bms-api';
export const PBKDF2_ITERATIONS = 100_000;
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(rawBase64: string): Uint8Array {
  const clean = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
  const normalized = clean.replace(/\s+/g, '');
  const binary = atob(normalized);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function strToBase64Url(str: string): string {
  return bytesToBase64Url(textEncoder.encode(str));
}

export function base64UrlToStr(input: string): string {
  return textDecoder.decode(base64UrlToBytes(input));
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function generateRandomSecretHex(byteLength = 32): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function validatePasswordStrength(password: string): string | null {
  const pw = String(password || '');
  if (pw.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (pw.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasDigitOrSymbol = /[\d\W_]/.test(pw);
  if (!hasLower || !hasUpper || !hasDigitOrSymbol) {
    return 'Password must include uppercase, lowercase, and at least one number or symbol.';
  }
  const lower = pw.toLowerCase();
  if (['password123', 'admin12345', 'colourcat123', 'qwerty12345'].includes(lower)) {
    return 'Please choose a stronger, non-common password.';
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256,
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64UrlToBytes(parts[2]);
    expected = base64UrlToBytes(parts[3]);
  } catch {
    return false;
  }
  if (!salt.length || !expected.length) return false;

  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltCopy,
      iterations,
    },
    keyMaterial,
    expected.length * 8,
  );
  return constantTimeEqualBytes(new Uint8Array(derived), expected);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign', 'verify'],
  );
}

export async function signSessionJwt(
  params: {userId: string; email: string; tokenVersion: number; ttlSeconds?: number; nowSec?: number},
  secret: string,
): Promise<string> {
  if (!secret || secret.length < 16) {
    throw new Error('Authentication session secret is missing or too short.');
  }
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 8 * 3600;
  const headerB64 = strToBase64Url(JSON.stringify({alg: 'HS256', typ: 'JWT'}));
  const payload: SessionJwtClaims = {
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    sub: params.userId,
    email: params.email,
    ver: params.tokenVersion,
    iat: nowSec,
    exp: nowSec + ttl,
  };
  const payloadB64 = strToBase64Url(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionJwt(
  token: string,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<SessionJwtClaims | null> {
  if (!secret || secret.length < 16) return null;
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64UrlToStr(parts[0])) as {alg?: string; typ?: string};
    if (header.alg !== 'HS256') return null;
    const sigBytes = base64UrlToBytes(parts[2]);
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const key = await importHmacKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigCopy,
      textEncoder.encode(`${parts[0]}.${parts[1]}`),
    );
    if (!valid) return null;

    const claims = JSON.parse(base64UrlToStr(parts[1])) as Partial<SessionJwtClaims>;
    if (
      claims.iss !== JWT_ISSUER ||
      claims.aud !== JWT_AUDIENCE ||
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      typeof claims.email !== 'string' ||
      typeof claims.ver !== 'number' ||
      typeof claims.exp !== 'number' ||
      typeof claims.iat !== 'number'
    ) {
      return null;
    }
    if (claims.exp <= nowSec || claims.iat > nowSec + 60) {
      return null;
    }
    return claims as SessionJwtClaims;
  } catch {
    return null;
  }
}

export async function fetchGoogleFirebaseJwks(): Promise<FirebaseJwk[]> {
  const nowMs = Date.now();
  if (cachedJwks && cachedJwks.expiresAtMs > nowMs) {
    return cachedJwks.keys;
  }
  const res = await fetch(GOOGLE_FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Firebase public keys (${res.status}).`);
  }
  const cacheCtrl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheCtrl);
  const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 3600_000) : 300_000;
  const body = (await res.json()) as {keys?: FirebaseJwk[]};
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (keys.length > 0) {
    cachedJwks = {keys, expiresAtMs: nowMs + ttlMs};
  }
  return keys;
}

export async function verifyFirebaseIdToken(
  token: string,
  options: {
    projectId: string;
    nowSec?: number;
    jwksProvider?: JwksProvider;
  },
): Promise<FirebaseVerifiedClaims | null> {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !options.projectId) return null;
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  try {
    const header = JSON.parse(base64UrlToStr(parts[0])) as {alg?: string; kid?: string};
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }
    const keys = await (options.jwksProvider ? options.jwksProvider() : fetchGoogleFirebaseJwks());
    const matchedJwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
    if (!matchedJwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'RSA',
        n: matchedJwk.n,
        e: matchedJwk.e,
        alg: 'RS256',
        ext: true,
      },
      {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'},
      false,
      ['verify'],
    );
    const sigBytes = base64UrlToBytes(parts[2]);
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigCopy,
      textEncoder.encode(`${parts[0]}.${parts[1]}`),
    );
    if (!valid) return null;

    const claims = JSON.parse(base64UrlToStr(parts[1])) as Record<string, unknown>;
    const expectedIss = `https://securetoken.google.com/${options.projectId}`;
    if (claims.iss !== expectedIss || claims.aud !== options.projectId) {
      return null;
    }
    if (
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      claims.sub.length > 128 ||
      typeof claims.exp !== 'number' ||
      typeof claims.iat !== 'number' ||
      typeof claims.auth_time !== 'number'
    ) {
      return null;
    }
    if (claims.exp <= nowSec || claims.iat > nowSec + 300 || claims.auth_time > nowSec + 300) {
      return null;
    }
    const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    const emailVerified = Boolean(claims.email_verified);
    if (!email || !emailVerified) {
      return null;
    }
    return {
      sub: claims.sub,
      email,
      email_verified: true,
      name: typeof claims.name === 'string' ? claims.name.trim() : email.split('@')[0] || 'User',
    };
  } catch {
    return null;
  }
}

export function peekJwtAlg(token: string): string | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64UrlToStr(parts[0])) as {alg?: unknown};
    return typeof header.alg === 'string' ? header.alg : null;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function sanitizePublicUser(row: Record<string, unknown>): AuthenticatedUser {
  const roleRaw = String(row.role || 'viewer');
  const role: UserRole = roleRaw === 'admin' || roleRaw === 'staff' ? roleRaw : 'viewer';
  return {
    id: String(row.id || ''),
    email: String(row.email || ''),
    display_name: String(row.display_name || ''),
    role,
    auth_provider: String(row.auth_provider || 'password'),
    token_version: Number(row.token_version || 1),
  };
}

export function isValidEmail(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  return trimmed.length >= 5 && trimmed.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function normalizeOrigin(raw: string | null | undefined): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildAllowedOriginSet(config: {
  allowedOriginsEnv?: string;
  appUrlEnv?: string;
  requestOrigin?: string;
}): Set<string> {
  const set = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://localhost',
    'http://localhost',
  ]);
  const self = normalizeOrigin(config.requestOrigin);
  if (self) set.add(self);
  const appUrl = normalizeOrigin(config.appUrlEnv);
  if (appUrl) set.add(appUrl);
  if (config.allowedOriginsEnv) {
    for (const part of config.allowedOriginsEnv.split(',')) {
      const origin = normalizeOrigin(part);
      if (origin) set.add(origin);
    }
  }
  return set;
}

export function evaluateCorsOrigin(
  requestOriginHeader: string | null | undefined,
  allowedOrigins: Set<string>,
): {allowed: boolean; originHeader: string | null} {
  if (!requestOriginHeader) {
    return {allowed: true, originHeader: null};
  }
  const normalized = normalizeOrigin(requestOriginHeader);
  if (normalized && allowedOrigins.has(normalized)) {
    return {allowed: true, originHeader: normalized};
  }
  return {allowed: false, originHeader: null};
}

export function buildSecurityHeaders(options: {
  isApi: boolean;
  isHttps?: boolean;
  isInlineDocument?: boolean;
  isDevHtml?: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };

  if (options.isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  if (options.isInlineDocument) {
    headers['Content-Security-Policy'] = "sandbox; default-src 'none'";
    headers['Cache-Control'] = 'private, no-store';
    return headers;
  }

  if (options.isApi) {
    headers['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'";
    headers['X-Frame-Options'] = 'DENY';
    headers['Cache-Control'] = 'no-store';
    return headers;
  }

  const scriptSrc = options.isDevHtml
    ? "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com"
    : "script-src 'self' https://apis.google.com https://accounts.google.com";

  headers['Content-Security-Policy'] = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://www.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com https://gen-lang-client-0545011197.firebaseapp.com",
    "frame-src 'self' blob: https://gen-lang-client-0545011197.firebaseapp.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com",
  ].join('; ');

  return headers;
}

export type RateLimitCategory = 'auth_login' | 'admin' | 'upload' | 'write' | 'read';

export const RATE_LIMIT_POLICIES: Record<RateLimitCategory, {max: number; windowMs: number}> = {
  auth_login: {max: 10, windowMs: 60_000},
  admin: {max: 40, windowMs: 60_000},
  upload: {max: 30, windowMs: 60_000},
  write: {max: 120, windowMs: 60_000},
  read: {max: 300, windowMs: 60_000},
};

export function classifyRateLimitCategory(pathname: string, method: string): RateLimitCategory {
  if (
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/firebase' ||
    pathname === '/api/auth/bootstrap-admin'
  ) {
    return 'auth_login';
  }
  if (
    pathname === '/api/backup' ||
    pathname === '/api/restore' ||
    pathname.startsWith('/api/auth/users') ||
    pathname === '/api/documents/reconcile' ||
    (pathname.startsWith('/api/settings/') && method !== 'GET')
  ) {
    return 'admin';
  }
  if ((pathname === '/api/documents' || pathname === '/api/knowledge/documents') && method === 'POST') {
    return 'upload';
  }
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    return 'write';
  }
  return 'read';
}

export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, {windowStart: number; count: number}>();

  check(
    key: string,
    max: number,
    windowMs: number,
    nowMs: number = Date.now(),
  ): {allowed: boolean; remaining: number; retryAfterSec: number} {
    const cur = this.buckets.get(key);
    if (!cur || nowMs - cur.windowStart >= windowMs) {
      this.buckets.set(key, {windowStart: nowMs, count: 1});
      // Opportunistic prune when map grows
      if (this.buckets.size > 2000) {
        for (const [k, v] of this.buckets.entries()) {
          if (nowMs - v.windowStart >= windowMs) this.buckets.delete(k);
        }
      }
      return {
        allowed: true,
        remaining: Math.max(0, max - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }
    if (cur.count >= max) {
      const retryMs = Math.max(1000, windowMs - (nowMs - cur.windowStart));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryMs / 1000),
      };
    }
    cur.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, max - cur.count),
      retryAfterSec: Math.ceil((windowMs - (nowMs - cur.windowStart)) / 1000),
    };
  }
}

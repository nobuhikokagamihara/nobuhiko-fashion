import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { OWNER_ADMIN_EMAIL } from '../../src/utils/accessControl';
import type { ServerConfig } from '../config';
import { signHmacSha256, verifyHmacSha256, verifyTotpCode } from '../crypto/piiVault';
import type { SessionManager, SessionRecord } from '../services/sessionManager';
import type { SecurityAuditLogger } from '../utils/auditLog';

export interface AuthenticatedActor {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: 'owner' | 'customer';
  mfaVerified: boolean;
  authMethod: 'firebase_jwt' | 'session_cookie';
  sessionId?: string;
}

declare global {
  namespace Express {
    interface Request {
      actor?: AuthenticatedActor;
    }
  }
}

export interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  x5c?: string[];
}

export type JwksFetcher = () => Promise<JwkKey[]>;

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

export async function defaultJwksFetcher(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }

  const resp = await fetch(GOOGLE_SECURETOKEN_JWKS_URL, {
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS: ${resp.status}`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 300_000;
  const body = (await resp.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedJwks = { keys, expiresAt: now + Math.min(maxAgeMs, 3_600_000) };
  return keys;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw) as T;
}

/**
 * Strictly verifies a Firebase ID Token (RS256 only — rejects alg:none, HS256, and algorithm confusion).
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  fetchJwks: JwksFetcher = defaultJwksFetcher
): Promise<AuthenticatedActor> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Disallowed JWT algorithm or missing kid');
  }

  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: { sign_in_second_factor?: string };
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer');
  }
  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }

  const keys = await fetchJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Signing key not found');
  }

  const publicKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

  const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!verified) {
    throw new Error('Invalid token signature');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const isOwner = emailVerified && email === OWNER_ADMIN_EMAIL;

  return {
    uid: payload.sub,
    email,
    emailVerified,
    role: isOwner ? 'owner' : 'customer',
    mfaVerified: Boolean(payload.firebase?.sign_in_second_factor),
    authMethod: 'firebase_jwt',
  };
}

export interface CompactSessionCookiePayload {
  sid: string;
  exp: number;
}

export function getSessionCookieName(config: ServerConfig): string {
  return config.isProduction ? '__Host-koharu_session' : 'koharu_session';
}

export function signSessionCookieToken(session: SessionRecord, config: ServerConfig): string {
  const payload: CompactSessionCookiePayload = {
    sid: session.sid,
    exp: Math.floor(session.absoluteExpiresAt / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signHmacSha256(encoded, config.sessionSigningSecret);
  return `${encoded}.${sig}`;
}

export function verifySessionCookieSignature(
  token: string,
  config: ServerConfig
): CompactSessionCookiePayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!verifyHmacSha256(encoded, sig, config.sessionSigningSecret)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as CompactSessionCookiePayload;
    if (!payload.sid || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function extractSessionIdFromRequest(req: Request, config: ServerConfig): string | null {
  const cookieToken = readCookie(req, getSessionCookieName(config));
  if (!cookieToken) return null;
  const parsed = verifySessionCookieSignature(cookieToken, config);
  return parsed?.sid || null;
}

export function createAuthMiddleware(
  config: ServerConfig,
  audit: SecurityAuditLogger,
  sessionManager: SessionManager,
  options?: {
    jwksFetcher?: JwksFetcher;
  }
) {
  const cookieName = getSessionCookieName(config);
  const jwksFetcher = options?.jwksFetcher || defaultJwksFetcher;

  async function resolveActor(req: Request): Promise<AuthenticatedActor | null> {
    const cookieToken = readCookie(req, cookieName);
    if (cookieToken) {
      const signedCookie = verifySessionCookieSignature(cookieToken, config);
      if (signedCookie) {
        const session = sessionManager.validateSession(signedCookie.sid);
        if (session) {
          return {
            uid: session.uid,
            email: session.email,
            emailVerified: session.emailVerified,
            role: session.role,
            mfaVerified: session.mfaVerified,
            authMethod: 'session_cookie',
            sessionId: session.sid,
          };
        }
      }
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        return verifyFirebaseIdToken(token, config.firebaseProjectId, jwksFetcher);
      }
    }

    return null;
  }

  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actor = await resolveActor(req);
      if (!actor) {
        res.status(401).json({ error: 'Autentikasi diperlukan untuk mengakses layanan ini.' });
        return;
      }
      if (!actor.emailVerified) {
        audit.record({
          severity: 'WARN',
          eventType: 'AUTH_LOGIN_FAILED',
          actorUid: actor.uid,
          ip: req.ip,
          resource: req.originalUrl,
          outcome: 'DENIED',
          metadata: { reason: 'EMAIL_NOT_VERIFIED' },
        });
        res.status(403).json({ error: 'Email akun harus terverifikasi.' });
        return;
      }
      req.actor = actor;
      next();
    } catch {
      audit.record({
        severity: 'WARN',
        eventType: 'AUTH_LOGIN_FAILED',
        ip: req.ip,
        resource: req.originalUrl,
        outcome: 'DENIED',
        metadata: { reason: 'INVALID_CREDENTIAL' },
      });
      res.status(401).json({ error: 'Sesi atau token autentikasi tidak valid.' });
    }
  };

  const requireAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    await requireAuth(req, res, () => {
      const actor = req.actor;
      if (!actor || actor.role !== 'owner' || actor.email !== OWNER_ADMIN_EMAIL) {
        audit.record({
          severity: 'HIGH',
          eventType: 'AUTH_ADMIN_DENIED',
          actorUid: actor?.uid,
          actorRole: actor?.role || 'guest',
          ip: req.ip,
          resource: req.originalUrl,
          outcome: 'DENIED',
          metadata: { reason: 'NON_OWNER_ADMIN_ACCESS' },
        });
        res.status(403).json({ error: 'Akses khusus pemilik toko ditolak.' });
        return;
      }

      if (config.adminTotpSecret && !actor.mfaVerified) {
        const totpHeader =
          typeof req.headers['x-admin-totp'] === 'string' ? req.headers['x-admin-totp'] : '';
        if (!verifyTotpCode(config.adminTotpSecret, totpHeader)) {
          audit.record({
            severity: 'HIGH',
            eventType: 'AUTH_MFA_FAILED',
            actorUid: actor.uid,
            actorRole: 'owner',
            ip: req.ip,
            resource: req.originalUrl,
            outcome: 'DENIED',
            metadata: { reason: 'MFA_STEP_UP_REQUIRED' },
          });
          res.status(403).json({
            error: 'Verifikasi MFA dua langkah diperlukan untuk tindakan pemilik toko.',
            code: 'MFA_STEP_UP_REQUIRED',
          });
          return;
        }
        actor.mfaVerified = true;
      }

      next();
    });
  };

  return {
    requireAuth,
    requireAdmin,
  };
}

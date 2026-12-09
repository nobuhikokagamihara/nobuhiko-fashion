import crypto from 'node:crypto';

export interface SessionRecord {
  sid: string;
  uid: string;
  email: string;
  emailVerified: boolean;
  role: 'owner' | 'customer';
  mfaVerified: boolean;
  deviceLabel: string;
  userAgentHash: string;
  createdAt: number;
  lastActivityAt: number;
  idleExpiresAt: number;
  absoluteExpiresAt: number;
}

export interface SessionPublicView {
  sessionId: string;
  role: 'owner' | 'customer';
  mfaVerified: boolean;
  deviceLabel: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  current: boolean;
}

export interface SessionStats {
  activeSessions: number;
  createdTotal: number;
  rotatedTotal: number;
  revokedTotal: number;
  expiredTotal: number;
  failedLookups: number;
}

export const SESSION_POLICIES = {
  customer: {
    idleTimeoutMs: 30 * 60_000, // 30 minutes
    absoluteTimeoutMs: 8 * 60 * 60_000, // 8 hours
    maxConcurrent: 10,
  },
  owner: {
    idleTimeoutMs: 15 * 60_000, // 15 minutes
    absoluteTimeoutMs: 4 * 60 * 60_000, // 4 hours
    maxConcurrent: 5,
  },
} as const;

const ACTIVITY_TOUCH_THROTTLE_MS = 60_000;

function extractDeviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Browser';
  if (/Mobile|Android|iPhone|iPad/i.test(ua)) return 'Perangkat Seluler';
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/Chrome\//i.test(ua)) return 'Google Chrome';
  if (/Firefox\//i.test(ua)) return 'Mozilla Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Desktop Browser';
}

function hashUserAgent(userAgent: string | undefined): string {
  return crypto
    .createHash('sha256')
    .update(userAgent || 'unknown')
    .digest('hex')
    .slice(0, 16);
}

/**
 * Server-managed session lifecycle store supporting:
 * - 192-bit CSPRNG session IDs
 * - Risk-based idle & absolute timeouts (stricter for owner admin)
 * - Session rotation on login and privilege/MFA elevation
 * - 60-second write-throttled sliding activity extension
 * - Multi-device session listing, per-device revocation, and logout-all
 */
export class SessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly userSessionIds = new Map<string, Set<string>>();
  private createdTotal = 0;
  private rotatedTotal = 0;
  private revokedTotal = 0;
  private expiredTotal = 0;
  private failedLookups = 0;

  constructor() {
    const timer = setInterval(() => this.sweepExpired(), 60_000);
    timer.unref?.();
  }

  createSession(params: {
    uid: string;
    email: string;
    emailVerified: boolean;
    role: 'owner' | 'customer';
    mfaVerified: boolean;
    userAgent?: string;
    nowMs?: number;
  }): SessionRecord {
    const now = params.nowMs ?? Date.now();
    const policy = SESSION_POLICIES[params.role];
    const sid = crypto.randomBytes(24).toString('base64url');

    const record: SessionRecord = {
      sid,
      uid: params.uid,
      email: params.email,
      emailVerified: params.emailVerified,
      role: params.role,
      mfaVerified: params.mfaVerified,
      deviceLabel: extractDeviceLabel(params.userAgent),
      userAgentHash: hashUserAgent(params.userAgent),
      createdAt: now,
      lastActivityAt: now,
      idleExpiresAt: now + policy.idleTimeoutMs,
      absoluteExpiresAt: now + policy.absoluteTimeoutMs,
    };

    const userSet = this.userSessionIds.get(params.uid) || new Set<string>();
    while (userSet.size >= policy.maxConcurrent) {
      const oldestSid = userSet.values().next().value;
      if (!oldestSid) break;
      this.revokeSession(oldestSid);
    }

    this.sessions.set(sid, record);
    userSet.add(sid);
    this.userSessionIds.set(params.uid, userSet);
    this.createdTotal += 1;
    return { ...record };
  }

  validateSession(sid: string, nowMs = Date.now()): SessionRecord | null {
    const record = this.sessions.get(sid);
    if (!record) {
      this.failedLookups += 1;
      return null;
    }

    if (nowMs > record.absoluteExpiresAt || nowMs > record.idleExpiresAt) {
      this.deleteRecord(sid);
      this.expiredTotal += 1;
      return null;
    }

    // Write-throttle sliding idle extension to at most once every 60s
    if (nowMs - record.lastActivityAt >= ACTIVITY_TOUCH_THROTTLE_MS) {
      const policy = SESSION_POLICIES[record.role];
      record.lastActivityAt = nowMs;
      record.idleExpiresAt = Math.min(record.absoluteExpiresAt, nowMs + policy.idleTimeoutMs);
    }

    return { ...record };
  }

  rotateSession(
    oldSid: string,
    updates?: { mfaVerified?: boolean; userAgent?: string; nowMs?: number }
  ): SessionRecord | null {
    const existing = this.validateSession(oldSid, updates?.nowMs);
    if (!existing) return null;

    this.deleteRecord(oldSid);
    this.rotatedTotal += 1;

    return this.createSession({
      uid: existing.uid,
      email: existing.email,
      emailVerified: existing.emailVerified,
      role: existing.role,
      mfaVerified: updates?.mfaVerified ?? existing.mfaVerified,
      userAgent: updates?.userAgent,
      nowMs: updates?.nowMs,
    });
  }

  revokeSession(sid: string): boolean {
    const deleted = this.deleteRecord(sid);
    if (deleted) {
      this.revokedTotal += 1;
    }
    return deleted;
  }

  revokeSessionForUser(uid: string, sid: string): boolean {
    const record = this.sessions.get(sid);
    if (!record || record.uid !== uid) return false;
    return this.revokeSession(sid);
  }

  revokeAllUserSessions(uid: string): number {
    const userSet = this.userSessionIds.get(uid);
    if (!userSet) return 0;
    let count = 0;
    for (const sid of Array.from(userSet)) {
      if (this.deleteRecord(sid)) {
        count += 1;
        this.revokedTotal += 1;
      }
    }
    this.userSessionIds.delete(uid);
    return count;
  }

  listUserSessions(uid: string, currentSid?: string, nowMs = Date.now()): SessionPublicView[] {
    const userSet = this.userSessionIds.get(uid);
    if (!userSet) return [];
    const results: SessionPublicView[] = [];
    for (const sid of Array.from(userSet)) {
      const rec = this.validateSession(sid, nowMs);
      if (!rec) continue;
      results.push({
        // Return a public opaque identifier for UI revocation without exposing raw cookie sid
        sessionId: crypto.createHash('sha256').update(`pub:${rec.sid}`).digest('hex').slice(0, 16),
        role: rec.role,
        mfaVerified: rec.mfaVerified,
        deviceLabel: rec.deviceLabel,
        createdAt: new Date(rec.createdAt).toISOString(),
        lastActivityAt: new Date(rec.lastActivityAt).toISOString(),
        expiresAt: new Date(Math.min(rec.idleExpiresAt, rec.absoluteExpiresAt)).toISOString(),
        current: rec.sid === currentSid,
      });
    }
    return results.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  }

  revokeByPublicSessionId(uid: string, publicSessionId: string): boolean {
    const userSet = this.userSessionIds.get(uid);
    if (!userSet) return false;
    for (const sid of Array.from(userSet)) {
      const hashed = crypto.createHash('sha256').update(`pub:${sid}`).digest('hex').slice(0, 16);
      if (hashed === publicSessionId) {
        return this.revokeSession(sid);
      }
    }
    return false;
  }

  sweepExpired(nowMs = Date.now()): number {
    let swept = 0;
    for (const [sid, rec] of this.sessions.entries()) {
      if (nowMs > rec.absoluteExpiresAt || nowMs > rec.idleExpiresAt) {
        this.deleteRecord(sid);
        this.expiredTotal += 1;
        swept += 1;
      }
    }
    return swept;
  }

  getStats(): SessionStats {
    return {
      activeSessions: this.sessions.size,
      createdTotal: this.createdTotal,
      rotatedTotal: this.rotatedTotal,
      revokedTotal: this.revokedTotal,
      expiredTotal: this.expiredTotal,
      failedLookups: this.failedLookups,
    };
  }

  private deleteRecord(sid: string): boolean {
    const rec = this.sessions.get(sid);
    if (!rec) return false;
    this.sessions.delete(sid);
    const userSet = this.userSessionIds.get(rec.uid);
    if (userSet) {
      userSet.delete(sid);
      if (userSet.size === 0) {
        this.userSessionIds.delete(rec.uid);
      }
    }
    return true;
  }
}

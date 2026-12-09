import crypto from 'node:crypto';

export type SecurityEventSeverity = 'INFO' | 'WARN' | 'HIGH' | 'CRITICAL';

export type SecurityEventType =
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_ADMIN_DENIED'
  | 'AUTH_MFA_FAILED'
  | 'SESSION_REVOKED'
  | 'ORDER_CREATED'
  | 'ORDER_STATUS_CHANGED'
  | 'ORDER_REFUNDED'
  | 'PAYMENT_WEBHOOK_VERIFIED'
  | 'PAYMENT_WEBHOOK_REJECTED'
  | 'PAYMENT_WEBHOOK_REPLAY'
  | 'PRODUCT_MODIFIED'
  | 'PRODUCT_DELETED'
  | 'PRIVACY_EXPORT'
  | 'PRIVACY_ERASE'
  | 'RATE_LIMIT_EXCEEDED'
  | 'CSRF_REJECTED'
  | 'ACCESS_DENIED';

export interface SecurityAuditEntry {
  id: string;
  timestamp: string;
  severity: SecurityEventSeverity;
  eventType: SecurityEventType;
  actorUid: string;
  actorRole: 'owner' | 'customer' | 'guest' | 'system' | 'webhook';
  ipHash: string;
  resource: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadata: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|cvv|cvc|cardNumber|pan|whatsapp|phone|address|email|privateKey|encryptedPayload|decryptedPreview/i;

export function redactSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.length > 256) return `${value.slice(0, 64)}...[REDACTED_LEN:${value.length}]`;
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveFields(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSensitiveFields(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function hashIpAddress(ip: string): string {
  return crypto.createHash('sha256').update(`ip:${ip || 'unknown'}`).digest('hex').slice(0, 16);
}

export class SecurityAuditLogger {
  private entries: SecurityAuditEntry[] = [];
  private lastHash = '0'.repeat(64);
  private readonly maxEntries: number;
  private readonly emitToConsole: boolean;

  constructor(options?: { maxEntries?: number; emitToConsole?: boolean }) {
    this.maxEntries = options?.maxEntries ?? 2000;
    this.emitToConsole = options?.emitToConsole ?? process.env.NODE_ENV !== 'test';
  }

  record(input: {
    severity: SecurityEventSeverity;
    eventType: SecurityEventType;
    actorUid?: string;
    actorRole?: SecurityAuditEntry['actorRole'];
    ip?: string;
    resource: string;
    outcome: SecurityAuditEntry['outcome'];
    metadata?: Record<string, unknown>;
  }): SecurityAuditEntry {
    const id = `aud_${crypto.randomUUID()}`;
    const timestamp = new Date().toISOString();
    const sanitizedMeta = (redactSensitiveFields(input.metadata || {}) as Record<string, unknown>) || {};
    const payload = {
      id,
      timestamp,
      severity: input.severity,
      eventType: input.eventType,
      actorUid: input.actorUid ? input.actorUid.slice(0, 64) : 'anonymous',
      actorRole: input.actorRole || 'guest',
      ipHash: hashIpAddress(input.ip || ''),
      resource: input.resource.slice(0, 160),
      outcome: input.outcome,
      metadata: sanitizedMeta,
      prevHash: this.lastHash,
    };

    const entryHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    const entry: SecurityAuditEntry = { ...payload, entryHash };
    this.lastHash = entryHash;
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }

    if (this.emitToConsole) {
      console.info(JSON.stringify({ audit: entry }));
    }
    return entry;
  }

  listRecent(limitCount = 100): SecurityAuditEntry[] {
    return this.entries.slice(-Math.min(limitCount, 500)).reverse();
  }

  verifyChainIntegrity(): boolean {
    let expectedPrev = '0'.repeat(64);
    for (const entry of this.entries) {
      if (entry.prevHash !== expectedPrev) return false;
      const { entryHash, ...withoutHash } = entry;
      const computed = crypto
        .createHash('sha256')
        .update(JSON.stringify(withoutHash))
        .digest('hex');
      if (computed !== entryHash) return false;
      expectedPrev = entryHash;
    }
    return true;
  }
}

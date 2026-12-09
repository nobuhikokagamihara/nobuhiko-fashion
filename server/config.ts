import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  appUrl: string;
  allowedOrigins: string[];
  firebaseProjectId: string;
  piiMasterKey: Buffer;
  sessionSigningSecret: Buffer;
  paymentWebhookSecret: Buffer;
  adminTotpSecret: string;
  paymentMode: 'sandbox' | 'gateway';
  sandboxPaymentEnabled: boolean;
}

function resolveProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(import.meta.dirname, '..', 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (raw.projectId) return raw.projectId;
  } catch {
    // Fallback below
  }
  return 'brave-harbor-pwpgt';
}

function resolveSecretBytes(
  envName: string,
  isProduction: boolean,
  ephemeralFallbackSeed?: string
): Buffer {
  const raw = process.env[envName]?.trim() || '';
  const isPlaceholder =
    !raw ||
    raw.startsWith('REPLACE_WITH_') ||
    raw === 'MY_GEMINI_API_KEY' ||
    raw.length < 32;

  if (isPlaceholder) {
    if (isProduction) {
      throw new Error(
        `SECURITY CONFIGURATION ERROR: ${envName} must be configured with at least 32 characters in production.`
      );
    }
    // Ephemeral process-scoped random key for local dev/testing (never hardcoded static secret)
    return ephemeralFallbackSeed
      ? crypto.createHash('sha256').update(ephemeralFallbackSeed).digest()
      : crypto.randomBytes(32);
  }

  // Accept hex (64+ chars), base64, or utf8 passphrase hashed via SHA-256 to 32 bytes
  if (/^[0-9a-fA-F]{64,}$/.test(raw)) {
    return Buffer.from(raw.slice(0, 64), 'hex');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function loadServerConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const port = Number(process.env.PORT) || 4000;
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  const rawOrigins = (
    process.env.ALLOWED_ORIGINS ||
    `${appUrl},http://localhost:3000,http://127.0.0.1:3000,http://localhost:${port}`
  )
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const paymentMode = process.env.PAYMENT_MODE === 'gateway' ? 'gateway' : 'sandbox';
  const sandboxPaymentEnabled =
    process.env.SANDBOX_PAYMENT_ENABLED === 'true' || (!isProduction && paymentMode === 'sandbox');

  return {
    nodeEnv,
    isProduction,
    port,
    appUrl,
    allowedOrigins: Array.from(new Set(rawOrigins)),
    firebaseProjectId: resolveProjectId(),
    piiMasterKey: resolveSecretBytes('PII_ENCRYPTION_MASTER_KEY', isProduction),
    sessionSigningSecret: resolveSecretBytes('SESSION_SIGNING_SECRET', isProduction),
    paymentWebhookSecret: resolveSecretBytes('PAYMENT_WEBHOOK_SECRET', isProduction),
    adminTotpSecret: (process.env.ADMIN_TOTP_SECRET || '').trim(),
    paymentMode,
    sandboxPaymentEnabled,
  };
}

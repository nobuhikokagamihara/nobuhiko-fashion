import crypto from 'node:crypto';

export interface ServerEncryptedEnvelope {
  version: 2;
  algorithm: 'AES-256-GCM';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

function deriveRecordKey(masterKey: Buffer, salt: Buffer, context: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    masterKey,
    salt,
    Buffer.from(`koharu-pii-vault:${context}`, 'utf8'),
    32
  );
  return Buffer.from(derived);
}

/**
 * Encrypts sensitive customer PII using AES-256-GCM with per-record random 16-byte salt,
 * HKDF-SHA256 subkey derivation from a server-held master key, and AAD context binding.
 */
export function encryptPiiRecord(
  payload: unknown,
  masterKey: Buffer,
  aadContext: string
): ServerEncryptedEnvelope {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveRecordKey(masterKey, salt, aadContext);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aadContext, 'utf8'));

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    version: 2,
    algorithm: 'AES-256-GCM',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptPiiRecord<T>(
  envelope: ServerEncryptedEnvelope,
  masterKey: Buffer,
  aadContext: string
): T {
  if (envelope.version !== 2 || envelope.algorithm !== 'AES-256-GCM') {
    throw new Error('Unsupported encryption envelope');
  }
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const key = deriveRecordKey(masterKey, salt, aadContext);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aadContext, 'utf8'));
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function signHmacSha256(payload: string, secret: Buffer): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function verifyHmacSha256(payload: string, signatureHex: string, secret: Buffer): boolean {
  if (!/^[0-9a-fA-F]{64}$/.test(signatureHex)) {
    return false;
  }
  const expected = Buffer.from(signHmacSha256(payload, secret), 'hex');
  const provided = Buffer.from(signatureHex, 'hex');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
}

/**
 * Decodes RFC 4648 Base32 secret and verifies a 6-digit RFC 6238 TOTP code (±1 step window).
 */
function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, timestampMs = Date.now()): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  timestampMs = Date.now()
): boolean {
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode) || !secretBase32) return false;

  for (const stepOffset of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, timestampMs + stepOffset * 30_000);
    if (crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

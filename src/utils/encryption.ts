/**
 * Web Crypto API AES-256-GCM encryption module with per-record random 16-byte salt
 * and AAD context binding for protecting sensitive browser payloads.
 * Note: Authoritative at-rest PII encryption is performed server-side in
 * server/crypto/piiVault.ts using PII_ENCRYPTION_MASTER_KEY.
 */

export interface EncryptedEnvelope {
  version?: 1 | 2;
  ciphertext: string;
  iv: string;
  salt?: string;
  algorithm: 'AES-256-GCM';
}

const LEGACY_V1_SALT_BYTES = new Uint8Array([
  75, 111, 104, 97, 114, 117, 65, 116, 101, 108, 105, 101, 114, 50, 48, 50,
]);

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphraseSeed: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passphraseSeed),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(saltBytes),
      iterations: 150000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptSensitivePayload(
  payload: unknown,
  userKeySeed: string
): Promise<EncryptedEnvelope> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKey(`koharu-vault:${userKeySeed}`, salt);
  const encoder = new TextEncoder();
  const encoded = encoder.encode(JSON.stringify(payload));
  const additionalData = encoder.encode(`koharu-aad:${userKeySeed}`);

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    encoded
  );

  return {
    version: 2,
    ciphertext: toBase64(new Uint8Array(encryptedBuffer)),
    iv: toBase64(iv),
    salt: toBase64(salt),
    algorithm: 'AES-256-GCM',
  };
}

export async function decryptSensitivePayload<T>(
  envelope: EncryptedEnvelope,
  userKeySeed: string
): Promise<T> {
  const encoder = new TextEncoder();
  const iv = fromBase64(envelope.iv);
  const cipherBytes = fromBase64(envelope.ciphertext);

  if (envelope.version === 2 || envelope.salt) {
    const salt = fromBase64(envelope.salt || '');
    const key = await deriveAesKey(`koharu-vault:${userKeySeed}`, salt);
    const additionalData = encoder.encode(`koharu-aad:${userKeySeed}`);
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData },
      key,
      new Uint8Array(cipherBytes)
    );
    return JSON.parse(new TextDecoder().decode(decryptedBuffer)) as T;
  }

  // Legacy v1 compatibility for reading previously stored envelopes
  const key = await deriveAesKey(`koharu-vault:${userKeySeed}`, LEGACY_V1_SALT_BYTES);
  const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new Uint8Array(cipherBytes)
  );
  const jsonText = new TextDecoder().decode(decryptedBuffer);
  return JSON.parse(jsonText) as T;
}

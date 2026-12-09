import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptSensitivePayload, encryptSensitivePayload } from './encryption';

test('AES-256-GCM encryption round-trips sensitive PII with distinct random IVs', async () => {
  const pii = {
    whatsapp: '081234567890',
    address: 'Jl. Dago Pakar No. 8, Bandung',
    postalCode: '40198',
  };

  const enc1 = await encryptSensitivePayload(pii, 'user-123');
  const enc2 = await encryptSensitivePayload(pii, 'user-123');

  assert.equal(enc1.algorithm, 'AES-256-GCM');
  assert.notEqual(enc1.iv, enc2.iv);
  assert.notEqual(enc1.ciphertext, enc2.ciphertext);
  assert.equal(enc1.ciphertext.includes('081234567890'), false);

  const dec = await decryptSensitivePayload<typeof pii>(enc1, 'user-123');
  assert.deepEqual(dec, pii);
});

test('AES-256-GCM rejects decryption with wrong user key seed or tampered ciphertext', async () => {
  const enc = await encryptSensitivePayload({ secret: 'tok-991' }, 'user-a');
  assert.equal(enc.version, 2);
  assert.ok(enc.salt && enc.salt.length >= 16);

  await assert.rejects(async () => {
    await decryptSensitivePayload(enc, 'user-b');
  });

  // Tampering with ciphertext must fail GCM authentication tag verification
  const tamperedCipher = {
    ...enc,
    ciphertext: enc.ciphertext.slice(0, -4) + 'AAAA',
  };
  await assert.rejects(async () => {
    await decryptSensitivePayload(tamperedCipher, 'user-a');
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { OWNER_ADMIN_EMAIL } from '../src/utils/accessControl';
import { createApp } from './app';
import type { ServerConfig } from './config';
import { decryptPiiRecord, encryptPiiRecord, generateTotpCode, signHmacSha256 } from './crypto/piiVault';
import type { JwkKey } from './middleware/auth';

const TEST_PROJECT_ID = 'test-koharu-project';
const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const publicJwk = publicKey.export({ format: 'jwk' }) as unknown as JwkKey;
publicJwk.kid = 'test-kid-1';
publicJwk.alg = 'RS256';
publicJwk.use = 'sig';

function signTestJwt(
  payload: Record<string, unknown>,
  headerOverrides?: Record<string, unknown>
): string {
  const header = { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT', ...(headerOverrides || {}) };
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

function makeTestConfig(overrides?: Partial<ServerConfig>): ServerConfig {
  return {
    nodeEnv: 'test',
    isProduction: false,
    port: 0,
    appUrl: 'http://localhost:3000',
    allowedOrigins: ['http://localhost:3000'],
    firebaseProjectId: TEST_PROJECT_ID,
    piiMasterKey: crypto.randomBytes(32),
    sessionSigningSecret: crypto.randomBytes(32),
    paymentWebhookSecret: crypto.randomBytes(32),
    adminTotpSecret: TEST_TOTP_SECRET,
    paymentMode: 'sandbox',
    sandboxPaymentEnabled: true,
    ...(overrides || {}),
  };
}

async function startTestServer(overrides?: Partial<ServerConfig>) {
  const bundle = createApp({
    config: makeTestConfig(overrides),
    jwksFetcher: async () => [publicJwk],
  });
  const server = http.createServer(bundle.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    ...bundle,
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

function makeUserToken(uid: string, email: string, emailVerified = true, extra?: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  return signTestJwt({
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    aud: TEST_PROJECT_ID,
    sub: uid,
    email,
    email_verified: emailVerified,
    iat: now - 10,
    exp: now + 3600,
    ...(extra || {}),
  });
}

test('Server PII vault encrypts with random salt/IV, binds AAD, and rejects tampering', () => {
  const masterKey = crypto.randomBytes(32);
  const pii = { whatsapp: '081234567890', address: 'Jl. Dago No. 10, Bandung' };
  const e1 = encryptPiiRecord(pii, masterKey, 'uid-1:profile:pii');
  const e2 = encryptPiiRecord(pii, masterKey, 'uid-1:profile:pii');

  assert.notEqual(e1.salt, e2.salt);
  assert.notEqual(e1.iv, e2.iv);
  assert.notEqual(e1.ciphertext, e2.ciphertext);
  assert.deepEqual(decryptPiiRecord(e1, masterKey, 'uid-1:profile:pii'), pii);

  // Wrong AAD context or wrong master key must reject
  assert.throws(() => decryptPiiRecord(e1, masterKey, 'uid-2:profile:pii'));
  assert.throws(() => decryptPiiRecord(e1, crypto.randomBytes(32), 'uid-1:profile:pii'));
});

test('Security headers, CORS allowlist, and CSRF protection work end-to-end', async () => {
  const srv = await startTestServer();
  try {
    const health = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
    assert.match(health.headers.get('content-security-policy') || '', /object-src 'none'/);
    assert.match(health.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    assert.equal(health.headers.get('x-powered-by'), null);

    // Disallowed CORS origin must be rejected
    const badCors = await fetch(`${srv.baseUrl}/api/products`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(badCors.status, 403);

    // Cookie-authenticated POST without CSRF token must be rejected
    const customerJwt = makeUserToken('cust-1', 'buyer@example.com');
    const sessionRes = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ idToken: customerJwt }),
    });
    assert.equal(sessionRes.status, 200);
    const setCookies = sessionRes.headers.getSetCookie();
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    assert.ok(cookieHeader.includes('koharu_session='));
    assert.ok(setCookies.some((c) => c.includes('HttpOnly')));

    const noCsrf = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({}),
    });
    assert.equal(noCsrf.status, 403);
  } finally {
    await srv.close();
  }
});

test('JWT verification rejects alg:none, HS256 confusion, expired tokens, and unverified emails', async () => {
  const srv = await startTestServer();
  try {
    const noAuth = await fetch(`${srv.baseUrl}/api/orders`);
    assert.equal(noAuth.status, 401);

    // alg: none attack
    const hNone = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const pNone = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
        aud: TEST_PROJECT_ID,
        sub: 'attacker',
        email: OWNER_ADMIN_EMAIL,
        email_verified: true,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const resNone = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${hNone}.${pNone}.` },
    });
    assert.equal(resNone.status, 401);

    // HS256 algorithm confusion
    const hs256Token = signTestJwt(
      {
        iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
        aud: TEST_PROJECT_ID,
        sub: 'attacker',
        email: OWNER_ADMIN_EMAIL,
        email_verified: true,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      { alg: 'HS256' }
    );
    const resHs = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${hs256Token}` },
    });
    assert.equal(resHs.status, 401);

    // Expired JWT
    const now = Math.floor(Date.now() / 1000);
    const expiredJwt = signTestJwt({
      iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
      aud: TEST_PROJECT_ID,
      sub: 'cust-1',
      email: 'cust@example.com',
      email_verified: true,
      iat: now - 7200,
      exp: now - 60,
    });
    const resExp = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${expiredJwt}` },
    });
    assert.equal(resExp.status, 401);

    // Unverified email
    const unverifiedJwt = makeUserToken('cust-unv', OWNER_ADMIN_EMAIL, false);
    const resUnv = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${unverifiedJwt}` },
    });
    assert.equal(resUnv.status, 403);
  } finally {
    await srv.close();
  }
});

test('E-commerce checkout prevents price tampering, negative qty, overselling, and voucher abuse', async () => {
  const srv = await startTestServer();
  try {
    const cust1Token = makeUserToken('cust-1', 'cust1@example.com');
    const cust2Token = makeUserToken('cust-2', 'cust2@example.com');

    // Attempt price tampering via extra fields + prototype pollution keys
    const orderRes = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cust1Token}`,
        'Idempotency-Key': 'idem-key-1111',
      },
      body: JSON.stringify({
        customerName: 'Nadia Kusuma',
        phone: '081234567890',
        address: 'Jl. Kemang Selatan No. 12',
        postalCode: '12730',
        cityId: 'jakarta-selatan',
        courierRateId: 'jne-reg-jakarta-selatan',
        paymentMethod: 'QRIS',
        voucherCode: 'KOHARU15',
        subtotal: 1,
        totalAmount: 1,
        shippingCost: 0,
        orderStatus: 'paid',
        paymentStatus: 'terverifikasi',
        items: [{ productId: 'koharu-spring-set', size: 'M', quantity: 1, unitPrice: 1 }],
      }),
    });
    assert.equal(orderRes.status, 201);
    const created = (await orderRes.json()) as {
      order: { id: string; subtotal: number; discountAmount: number; shippingCost: number; totalAmount: number; orderStatus: string; paymentStatus: string; items: { unitPrice: number }[] };
      paymentIntent: { intentId: string; amount: number };
    };
    // Server must enforce authoritative price (625000), 15% discount (93750), JNE REG (14000), and pending_payment!
    assert.equal(created.order.subtotal, 625000);
    assert.equal(created.order.discountAmount, 93750);
    assert.equal(created.order.shippingCost, 14000);
    assert.equal(created.order.totalAmount, 625000 - 93750 + 14000);
    assert.equal(created.order.items[0].unitPrice, 625000);
    assert.equal(created.order.orderStatus, 'pending_payment');
    assert.equal(created.order.paymentStatus, 'menunggu');

    // Idempotency replay returns same order without double-decrementing stock
    const replayOrder = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cust1Token}`,
        'Idempotency-Key': 'idem-key-1111',
      },
      body: JSON.stringify({
        customerName: 'Nadia Kusuma',
        phone: '081234567890',
        address: 'Jl. Kemang Selatan No. 12',
        postalCode: '12730',
        cityId: 'jakarta-selatan',
        courierRateId: 'jne-reg-jakarta-selatan',
        paymentMethod: 'QRIS',
        voucherCode: 'KOHARU15',
        items: [{ productId: 'koharu-spring-set', size: 'M', quantity: 1 }],
      }),
    });
    assert.equal(replayOrder.status, 201);
    const replayedJson = (await replayOrder.json()) as { order: { id: string } };
    assert.equal(replayedJson.order.id, created.order.id);

    // Second order by cust-1 trying to reuse first-order-only KOHARU15 must fail
    const reuseVoucher = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        customerName: 'Nadia Kusuma',
        phone: '081234567890',
        address: 'Jl. Kemang Selatan No. 12',
        postalCode: '12730',
        cityId: 'jakarta-selatan',
        courierRateId: 'jne-reg-jakarta-selatan',
        paymentMethod: 'QRIS',
        voucherCode: 'KOHARU15',
        items: [{ productId: 'koharu-spring-set', size: 'M', quantity: 1 }],
      }),
    });
    assert.equal(reuseVoucher.status, 400);

    // Negative quantity must be rejected
    const negQty = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
      body: JSON.stringify({
        customerName: 'Nadia',
        phone: '081234567890',
        address: 'Jl. Kemang Selatan No. 12',
        postalCode: '12730',
        cityId: 'jakarta-selatan',
        courierRateId: 'jne-reg-jakarta-selatan',
        paymentMethod: 'QRIS',
        items: [{ productId: 'sakura-rib-cardigan', size: 'M', quantity: -2 }],
      }),
    });
    assert.equal(negQty.status, 400);

    // Concurrent oversell test: koharu-spring-set started with 7 stock, 1 bought above -> 6 left.
    // Two concurrent buyers each requesting 4 units must allow strictly 1 success (stock=2) and 1 conflict (409)!
    const makeConcurrentBody = () =>
      JSON.stringify({
        customerName: 'Pembeli Paralel',
        phone: '081299998888',
        address: 'Jl. Sudirman No. 45, Bandung',
        postalCode: '40135',
        cityId: 'bandung',
        courierRateId: 'jne-reg-bandung',
        paymentMethod: 'QRIS',
        items: [{ productId: 'koharu-spring-set', size: 'S', quantity: 4 }],
      });

    const [r1, r2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust1Token}` },
        body: makeConcurrentBody(),
      }),
      fetch(`${srv.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cust2Token}` },
        body: makeConcurrentBody(),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const remaining = srv.engine.getProduct('koharu-spring-set')?.stock;
    assert.equal(remaining, 2);

    // IDOR: cust-2 cannot read cust-1's order
    const idorRead = await fetch(`${srv.baseUrl}/api/orders/${created.order.id}`, {
      headers: { Authorization: `Bearer ${cust2Token}` },
    });
    assert.equal(idorRead.status, 404);
  } finally {
    await srv.close();
  }
});

test('Payment webhook verifies HMAC, timestamp freshness, amount, idempotency, and admin MFA refund', async () => {
  const srv = await startTestServer();
  try {
    const custToken = makeUserToken('cust-pay', 'payer@example.com');
    const adminToken = makeUserToken('owner-1', OWNER_ADMIN_EMAIL);

    const createRes = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({
        customerName: 'Rina Sato',
        phone: '081344556677',
        address: 'Jl. Dago Asri No. 5, Bandung',
        postalCode: '40135',
        cityId: 'bandung',
        courierRateId: 'jne-reg-bandung',
        paymentMethod: 'Virtual Account BCA',
        items: [{ productId: 'sakura-rib-cardigan', size: 'M', quantity: 1 }],
      }),
    });
    assert.equal(createRes.status, 201);
    const { order } = (await createRes.json()) as { order: { id: string; totalAmount: number } };

    // Customer cannot mark own order paid
    const selfPay = await fetch(`${srv.baseUrl}/api/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ orderStatus: 'paid' }),
    });
    assert.equal(selfPay.status, 403);

    // Forged webhook signature rejected
    const nowTs = String(Math.floor(Date.now() / 1000));
    const webhookBody = JSON.stringify({
      eventId: 'evt-valid-1',
      orderId: order.id,
      amount: order.totalAmount,
      currency: 'IDR',
      status: 'paid',
    });
    const forgedWebhook = await fetch(`${srv.baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': nowTs,
        'X-Webhook-Signature': '0'.repeat(64),
      },
      body: webhookBody,
    });
    assert.equal(forgedWebhook.status, 401);

    // Stale webhook timestamp (>300s) rejected even with valid HMAC
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = signHmacSha256(`${staleTs}.${webhookBody}`, srv.config.paymentWebhookSecret);
    const staleWebhook = await fetch(`${srv.baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': staleTs,
        'X-Webhook-Signature': staleSig,
      },
      body: webhookBody,
    });
    assert.equal(staleWebhook.status, 401);

    // Amount mismatch rejected
    const mismatchBody = JSON.stringify({
      eventId: 'evt-mismatch',
      orderId: order.id,
      amount: 1000,
      currency: 'IDR',
      status: 'paid',
    });
    const mismatchSig = signHmacSha256(`${nowTs}.${mismatchBody}`, srv.config.paymentWebhookSecret);
    const mismatchRes = await fetch(`${srv.baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': nowTs,
        'X-Webhook-Signature': mismatchSig,
      },
      body: mismatchBody,
    });
    assert.equal(mismatchRes.status, 400);

    // Valid signed webhook succeeds
    const validSig = signHmacSha256(`${nowTs}.${webhookBody}`, srv.config.paymentWebhookSecret);
    const okWebhook = await fetch(`${srv.baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': nowTs,
        'X-Webhook-Signature': validSig,
      },
      body: webhookBody,
    });
    assert.equal(okWebhook.status, 200);
    const okJson = (await okWebhook.json()) as { status: string; order: { orderStatus: string; paymentStatus: string } };
    assert.equal(okJson.status, 'processed');
    assert.equal(okJson.order.orderStatus, 'paid');
    assert.equal(okJson.order.paymentStatus, 'terverifikasi');

    // Replay of same eventId is idempotently ignored
    const replayWebhook = await fetch(`${srv.baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': nowTs,
        'X-Webhook-Signature': validSig,
      },
      body: webhookBody,
    });
    assert.equal(replayWebhook.status, 200);
    const replayJson = (await replayWebhook.json()) as { status: string };
    assert.equal(replayJson.status, 'duplicate_ignored');

    // Customer cannot refund
    const custRefund = await fetch(`${srv.baseUrl}/api/orders/${order.id}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
      body: JSON.stringify({ reason: 'Saya ingin refund sendiri' }),
    });
    assert.equal(custRefund.status, 403);

    // Owner without TOTP step-up is rejected when ADMIN_TOTP_SECRET is configured
    const adminNoMfa = await fetch(`${srv.baseUrl}/api/orders/${order.id}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ reason: 'Batal atas permintaan pembeli' }),
    });
    assert.equal(adminNoMfa.status, 403);

    // Owner with valid TOTP succeeds and restores stock
    const validTotp = generateTotpCode(TEST_TOTP_SECRET);
    const adminRefund = await fetch(`${srv.baseUrl}/api/orders/${order.id}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
        'X-Admin-Totp': validTotp,
      },
      body: JSON.stringify({ reason: 'Batal atas permintaan pembeli' }),
    });
    assert.equal(adminRefund.status, 200);
    assert.equal(srv.engine.getProduct('sakura-rib-cardigan')?.stock, 18);

    // Privacy export & erase (UU PDP)
    const expRes = await fetch(`${srv.baseUrl}/api/privacy/export`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(expRes.status, 200);

    const eraseRes = await fetch(`${srv.baseUrl}/api/privacy/erase`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(eraseRes.status, 200);

    // Audit log chain integrity & secret redaction
    const logsRes = await fetch(`${srv.baseUrl}/api/admin/audit-logs`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'X-Admin-Totp': validTotp,
      },
    });
    assert.equal(logsRes.status, 200);
    const logsJson = (await logsRes.json()) as { chainValid: boolean; entries: unknown[] };
    assert.equal(logsJson.chainValid, true);
    assert.ok(logsJson.entries.length >= 4);

    // Rate-limit test on voucher endpoint (max 15/min)
    const rateStatuses: number[] = [];
    for (let i = 0; i < 17; i += 1) {
      const r = await fetch(`${srv.baseUrl}/api/vouchers/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
        body: JSON.stringify({ code: 'SAKURA10', subtotal: 300000 }),
      });
      rateStatuses.push(r.status);
    }
    assert.ok(rateStatuses.includes(429));
  } finally {
    await srv.close();
  }
});

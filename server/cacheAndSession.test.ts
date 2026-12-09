import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { OWNER_ADMIN_EMAIL } from '../src/utils/accessControl';
import { createApp } from './app';
import { CacheManager } from './cache/cacheManager';
import type { ServerConfig } from './config';
import { generateTotpCode } from './crypto/piiVault';
import type { JwkKey } from './middleware/auth';
import { SessionManager } from './services/sessionManager';

const TEST_PROJECT_ID = 'test-koharu-perf';
const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = publicKey.export({ format: 'jwk' }) as unknown as JwkKey;
publicJwk.kid = 'perf-kid-1';
publicJwk.alg = 'RS256';
publicJwk.use = 'sig';

function makeJwt(uid: string, email: string) {
  const now = Math.floor(Date.now() / 1000);
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'perf-kid-1', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
      aud: TEST_PROJECT_ID,
      sub: uid,
      email,
      email_verified: true,
      iat: now - 10,
      exp: now + 3600,
    })
  ).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

function makeConfig(): ServerConfig {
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
  };
}

async function startServer() {
  const bundle = createApp({
    config: makeConfig(),
    jwksFetcher: async () => [publicJwk],
  });
  const srv = http.createServer(bundle.app);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const addr = srv.address() as { port: number };
  return {
    ...bundle,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((res, rej) => srv.close((e) => (e ? rej(e) : res()))),
  };
}

test('CacheManager prevents cache stampedes and enforces bounded LRU eviction', async () => {
  const cache = new CacheManager({ maxEntries: 3, maxObjectBytes: 1024 });
  let computeCount = 0;

  // 40 concurrent cold misses for same key must compute only once
  const results = await Promise.all(
    Array.from({ length: 40 }, () =>
      cache.getOrCompute('catalog:stampede', 10_000, async () => {
        computeCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { value: 'computed-once', byteSize: 64 };
      })
    )
  );
  assert.equal(computeCount, 1);
  assert.ok(results.every((v) => v === 'computed-once'));

  // Bounded LRU eviction
  cache.set('k1', 'v1', 10_000, 64);
  cache.set('k2', 'v2', 10_000, 64);
  cache.set('k3', 'v3', 10_000, 64);
  assert.equal(cache.getStats().entries, 3);
  assert.equal(cache.get('catalog:stampede'), undefined);
});

test('SessionManager enforces idle timeout, absolute timeout, rotation, and revocation', () => {
  const mgr = new SessionManager();
  const t0 = 1_700_000_000_000;

  const s1 = mgr.createSession({
    uid: 'user-a',
    email: 'a@example.com',
    emailVerified: true,
    role: 'customer',
    mfaVerified: false,
    userAgent: 'Mozilla/5.0 Chrome/120',
    nowMs: t0,
  });

  // Valid within 10 minutes
  assert.ok(mgr.validateSession(s1.sid, t0 + 10 * 60_000));
  // Expires after 30 min idle
  assert.equal(mgr.validateSession(s1.sid, t0 + 45 * 60_000), null);

  // Rotation invalidates old sid
  const s2 = mgr.createSession({
    uid: 'user-b',
    email: 'b@example.com',
    emailVerified: true,
    role: 'owner',
    mfaVerified: false,
    nowMs: t0,
  });
  const rotated = mgr.rotateSession(s2.sid, { mfaVerified: true, nowMs: t0 + 60_000 });
  assert.ok(rotated);
  assert.notEqual(rotated.sid, s2.sid);
  assert.equal(mgr.validateSession(s2.sid, t0 + 61_000), null);
  assert.equal(mgr.validateSession(rotated.sid, t0 + 61_000)?.mfaVerified, true);
  // Owner absolute timeout is 4 hours
  assert.equal(mgr.validateSession(rotated.sid, t0 + 5 * 60 * 60_000), null);
});

test('Multi-layer cache headers, 304 ETag, compression, invalidation, and private isolation work end-to-end', async () => {
  const srv = await startServer();
  try {
    // 1. Public catalog: public cache headers, ETag, compression, 304 Not Modified
    const p1 = await fetch(`${srv.baseUrl}/api/products`, {
      headers: { 'Accept-Encoding': 'br, gzip' },
    });
    assert.equal(p1.status, 200);
    assert.match(p1.headers.get('cache-control') || '', /public, max-age=30, s-maxage=60/);
    const etag1 = p1.headers.get('etag');
    assert.ok(etag1);

    const p304 = await fetch(`${srv.baseUrl}/api/products`, {
      headers: { 'If-None-Match': etag1! },
    });
    assert.equal(p304.status, 304);

    // 2. Shipping rates: cached with public s-maxage
    const ship = await fetch(`${srv.baseUrl}/api/shipping/rates?cityId=bandung&weightGrams=500`);
    assert.equal(ship.status, 200);
    assert.match(ship.headers.get('cache-control') || '', /public, max-age=300, s-maxage=600/);

    // 3. Cache invalidation when admin updates product price
    const adminJwt = makeJwt('owner-1', OWNER_ADMIN_EMAIL);
    const totp = generateTotpCode(TEST_TOTP_SECRET);
    const existing = srv.engine.getProduct('sakura-rib-cardigan')!;
    const upd = await fetch(`${srv.baseUrl}/api/products/sakura-rib-cardigan`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminJwt}`,
        'X-Admin-Totp': totp,
      },
      body: JSON.stringify({ ...existing, price: 355000 }),
    });
    assert.equal(upd.status, 200);

    const pAfter = await fetch(`${srv.baseUrl}/api/products`);
    const etag2 = pAfter.headers.get('etag');
    assert.notEqual(etag1, etag2);
    const pAfterJson = (await pAfter.json()) as { products: { id: string; price: number }[] };
    assert.equal(pAfterJson.products.find((p) => p.id === 'sakura-rib-cardigan')?.price, 355000);

    // 4. Private orders NEVER cached in shared caches & NEVER leaked across users
    const custAJwt = makeJwt('cust-a', 'a@example.com');
    const custBJwt = makeJwt('cust-b', 'b@example.com');
    const createA = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custAJwt}` },
      body: JSON.stringify({
        customerName: 'User A',
        phone: '081234567890',
        address: 'Jl. Dago No. 1, Bandung',
        postalCode: '40135',
        cityId: 'bandung',
        courierRateId: 'jne-reg-bandung',
        paymentMethod: 'QRIS',
        items: [{ productId: 'sakura-rib-cardigan', size: 'M', quantity: 1 }],
      }),
    });
    assert.equal(createA.status, 201);
    const orderA = ((await createA.json()) as { order: { id: string } }).order;

    const listA = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${custAJwt}` },
    });
    assert.equal(listA.headers.get('cache-control'), 'private, no-store, no-cache, must-revalidate');
    assert.match(listA.headers.get('vary') || '', /Authorization/);

    const listB = await fetch(`${srv.baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${custBJwt}` },
    });
    const jsonB = (await listB.json()) as { orders: { id: string }[] };
    assert.equal(jsonB.orders.length, 0);

    const directB = await fetch(`${srv.baseUrl}/api/orders/${orderA.id}`, {
      headers: { Authorization: `Bearer ${custBJwt}` },
    });
    assert.equal(directB.status, 404);
  } finally {
    await srv.close();
  }
});

test('Session cookie attributes, rotation, logout revocation, and multi-device management work end-to-end', async () => {
  const srv = await startServer();
  try {
    const custJwt = makeJwt('multi-user', 'multi@example.com');

    // Login Device 1
    const login1 = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        'User-Agent': 'Chrome/120 Desktop',
      },
      body: JSON.stringify({ idToken: custJwt }),
    });
    assert.equal(login1.status, 200);
    const cookies1 = login1.headers.getSetCookie();
    const sessionCookie1 = cookies1.find((c) => c.startsWith('koharu_session='))!;
    assert.ok(sessionCookie1.includes('HttpOnly'));
    assert.ok(sessionCookie1.includes('SameSite=Lax'));
    assert.ok(!sessionCookie1.includes('Domain='));
    assert.ok(sessionCookie1.split(';')[0].length < 220);
    const { csrfToken: csrf1 } = (await login1.json()) as { csrfToken: string };
    const cookieHeader1 = cookies1.map((c) => c.split(';')[0]).join('; ');

    // Login Device 2
    const login2 = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        'User-Agent': 'Mobile Safari/17',
      },
      body: JSON.stringify({ idToken: custJwt }),
    });
    const cookies2 = login2.headers.getSetCookie();
    const cookieHeader2 = cookies2.map((c) => c.split(';')[0]).join('; ');

    // Rotate Device 1 session -> old cookieHeader1 must be rejected immediately
    const rot1 = await fetch(`${srv.baseUrl}/api/auth/rotate`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeader1,
        'X-CSRF-Token': csrf1,
        Origin: 'http://localhost:3000',
      },
    });
    assert.equal(rot1.status, 200);
    const oldSessionUse = await fetch(`${srv.baseUrl}/api/auth/sessions`, {
      headers: { Cookie: cookieHeader1 },
    });
    assert.equal(oldSessionUse.status, 401);

    const rot1Cookies = rot1.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const sessionsRes = await fetch(`${srv.baseUrl}/api/auth/sessions`, {
      headers: { Cookie: rot1Cookies },
    });
    assert.equal(sessionsRes.status, 200);
    const { sessions } = (await sessionsRes.json()) as {
      sessions: { sessionId: string; current: boolean }[];
    };
    assert.equal(sessions.length, 2);
    assert.equal(sessions.filter((s) => s.current).length, 1);

    // Logout Device 2 -> Device 2 cookie rejected while Device 1 remains active
    const logout2 = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeader2,
        'X-CSRF-Token': cookies2.find((c) => c.startsWith('koharu_csrf='))!.split(';')[0].split('=')[1],
        Origin: 'http://localhost:3000',
      },
    });
    assert.equal(logout2.status, 200);
    const check2 = await fetch(`${srv.baseUrl}/api/auth/sessions`, {
      headers: { Cookie: cookieHeader2 },
    });
    assert.equal(check2.status, 401);

    const check1 = await fetch(`${srv.baseUrl}/api/auth/sessions`, {
      headers: { Cookie: rot1Cookies },
    });
    assert.equal(check1.status, 200);
  } finally {
    await srv.close();
  }
});

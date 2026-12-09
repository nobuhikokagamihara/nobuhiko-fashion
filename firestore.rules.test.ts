import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(new URL('./firebase-blueprint.json', import.meta.url), 'utf8')
);

test('firestore.rules enforces default-deny catch-all and rules_version 2', () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules verifies email_verified and locks admin strictly to owner email', () => {
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /request\.auth\.token\.email\s*==\s*'nobuhikokagamihara@gmail\.com'/);
  assert.doesNotMatch(rules, /exists\(\/databases\/\$\(database\)\/documents\/admins/);
});

test('firestore.rules isolates PII and enforces secure list queries', () => {
  assert.match(rules, /match \/private\/\{docId\}/);
  assert.match(rules, /allow list:\s*if isVerifiedUser\(\) && \(resource\.data\.userId == request\.auth\.uid \|\| isAdmin\(\)\);/);
  assert.doesNotMatch(rules, /allow list:\s*if isSignedIn\(\);/);
});

test('firestore.rules validates all blueprint collections and Master Gate on chat messages', () => {
  const expectedMatches = ['/products/', '/users/', '/private/', '/orders/', '/chatThreads/', '/messages/'];
  for (const m of expectedMatches) {
    assert.ok(rules.includes(m), `Missing match block for ${m}`);
  }
  assert.ok(blueprint.firestore['/orders/{orderId}']);
  assert.match(rules, /get\(\/databases\/\$\(database\)\/documents\/chatThreads\/\$\(threadId\)\)\.data\.userId == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
});

test('firestore.rules blocks client self-approval of paid orders and enforces state transitions', () => {
  assert.match(rules, /incoming\(\)\.orderStatus == 'pending_payment'/);
  assert.match(rules, /incoming\(\)\.paymentStatus == 'menunggu'/);
  assert.match(rules, /incoming\(\)\.trackingNumber == ''/);
  assert.doesNotMatch(rules, /incoming\(\)\.orderStatus in \['pending_payment', 'paid'\]/);
  assert.match(rules, /isValidAdminOrderTransition\(/);
  assert.match(rules, /incoming\(\)\.items == existing\(\)\.items/);
});

test('firestore.rules prevents customers from mutating whatsappLogs and enforces safe image URLs', () => {
  assert.match(rules, /isSafeImageUrl\(/);
  assert.match(rules, /isValidOrderItem\(/);
  assert.match(rules, /incoming\(\)\.orderStatus == 'delivered'[\s\S]*affectedKeys\(\)\.hasOnly\(\['orderStatus', 'updatedAt'\]\)/);
  assert.match(rules, /match \/auditLogs\/\{logId\}/);
  assert.match(rules, /match \/paymentLedger\/\{txId\}/);
});

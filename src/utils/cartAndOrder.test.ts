import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeWhatsAppUrl,
  buildWhatsAppNotification,
  calculateCartSummary,
  NEXT_ORDER_STATUS,
  sanitizeCartItems,
  sanitizeIndonesianPhone,
} from './cartAndOrder';
import { SEED_PRODUCTS } from '../data/seedCatalog';

test('calculateCartSummary computes subtotal, weight, and valid voucher discounts', () => {
  const summary = calculateCartSummary(
    [
      {
        productId: 'p1',
        name: 'Sakura Cardigan',
        price: 349000,
        weightGrams: 380,
        size: 'M',
        colorName: 'Sakura',
        imageUrl: '/img.jpg',
        quantity: 2,
      },
    ],
    'sakura10'
  );
  assert.equal(summary.subtotal, 698000);
  assert.equal(summary.totalWeightGrams, 760);
  assert.equal(summary.totalItems, 2);
  assert.equal(summary.discountAmount, 69800);
  assert.equal(summary.netSubtotal, 628200);
});

test('sanitizeIndonesianPhone and buildSafeWhatsAppUrl normalize numbers and block unsafe URLs', () => {
  assert.equal(sanitizeIndonesianPhone('0812-3456-7890'), '6281234567890');
  assert.equal(sanitizeIndonesianPhone('+62 813 9988 7766'), '6281399887766');

  const safeUrl = buildSafeWhatsAppUrl('081234567890', 'Halo Koharu');
  assert.ok(safeUrl.startsWith('https://wa.me/6281234567890?text='));

  const fallbackUrl = buildSafeWhatsAppUrl('javascript:alert(1)', 'test');
  assert.equal(fallbackUrl, 'https://wa.me/6281224008899');
});

test('buildWhatsAppNotification formats real-time tracking message and masks phone', () => {
  const notif = buildWhatsAppNotification({
    orderNumber: 'KHR-2612-1029',
    customerName: 'Nadia',
    phone: '081299887766',
    status: 'shipped',
    totalAmount: 420000,
    courierName: 'SiCepat',
    courierService: 'SiCepat BEST',
    trackingNumber: 'SCP-2612-5551234',
    paymentMethod: 'QRIS',
  });
  assert.equal(notif.recipientMasked, '0812••••7766');
  assert.equal('recipientRaw' in notif, false);
  assert.ok(notif.message.includes('KHR-2612-1029'));
  assert.ok(notif.message.includes('SCP-2612-5551234'));
  assert.equal(NEXT_ORDER_STATUS.processing, 'shipped');
});

test('sanitizeCartItems rejects tampered prices, negative quantities, and unknown variants', () => {
  const target = SEED_PRODUCTS[0];
  const sanitized = sanitizeCartItems(
    [
      {
        productId: target.id,
        name: 'Hacked Cheap Item',
        price: 1,
        weightGrams: -500,
        size: target.sizes[0],
        colorName: 'Fake',
        imageUrl: 'javascript:alert(1)',
        quantity: 2,
      },
      {
        productId: target.id,
        size: 'NON_EXISTENT_SIZE',
        quantity: 1,
      },
      {
        productId: target.id,
        size: target.sizes[0],
        quantity: -5,
      },
      {
        productId: 'unknown-product',
        size: 'M',
        quantity: 1,
      },
    ],
    SEED_PRODUCTS
  );

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].price, target.price);
  assert.equal(sanitized[0].weightGrams, target.weightGrams);
  assert.equal(sanitized[0].imageUrl, target.imageUrl);
  assert.equal(sanitized[0].quantity, 2);
});

test('calculateCartSummary rejects expired vouchers', () => {
  const summary = calculateCartSummary(
    [
      {
        productId: 'p1',
        name: 'Sakura Cardigan',
        price: 349000,
        weightGrams: 380,
        size: 'M',
        colorName: 'Sakura',
        imageUrl: '/img.jpg',
        quantity: 2,
      },
    ],
    'SAKURA10',
    Date.parse('2027-01-01T00:00:00.000Z')
  );
  assert.equal(summary.discountAmount, 0);
  assert.equal(summary.appliedVoucherLabel, null);
});

import type {
  OrderStatus,
  PaymentMethod,
  ProductCategory,
  SeasonalCollection,
} from '../../src/types/store';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizePlainObject<T extends Record<string, unknown>>(raw: unknown): T | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean as T;
}

export function cleanText(raw: unknown, minLen: number, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  // Strip ASCII control chars except basic whitespace, then trim
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (cleaned.length < minLen || cleaned.length > maxLen) return null;
  return cleaned;
}

export function isValidDocumentId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw);
}

export function isValidIndonesianPhone(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15;
}

export function isValidPostalCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (!/^\d{5}$/.test(digits)) return null;
  return digits;
}

export function isSafeProductImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 300) return false;
  return /^(\/src\/assets\/images\/|\/assets\/|https:\/\/)/.test(trimmed);
}

export const ALLOWED_CATEGORIES: ProductCategory[] = [
  'Outerwear',
  'Atasan',
  'Bawahan',
  'Dress',
  'Setelan',
];

export const ALLOWED_SEASONS: SeasonalCollection[] = [
  'Sakura Spring',
  'Autumn Kimono',
  'Summer Linen Look',
];

export const ALLOWED_PAYMENT_METHODS: PaymentMethod[] = [
  'QRIS',
  'Virtual Account BCA',
  'Virtual Account Mandiri',
  'Kartu Kredit Terenkripsi',
];

export const ALLOWED_ORDER_STATUSES: OrderStatus[] = [
  'pending_payment',
  'paid',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
];

export interface ValidatedOrderInput {
  customerName: string;
  phone: string;
  address: string;
  postalCode: string;
  cityId: string;
  courierRateId: string;
  paymentMethod: PaymentMethod;
  voucherCode?: string;
  items: { productId: string; size: string; quantity: number }[];
  idempotencyKey?: string;
}

export function validateCreateOrderInput(
  body: unknown
): { ok: true; data: ValidatedOrderInput } | { ok: false; error: string } {
  const obj = sanitizePlainObject(body);
  if (!obj) return { ok: false, error: 'Payload pesanan tidak valid.' };

  const customerName = cleanText(obj.customerName, 2, 100);
  if (!customerName) return { ok: false, error: 'Nama penerima harus 2–100 karakter.' };

  if (!isValidIndonesianPhone(obj.phone)) {
    return { ok: false, error: 'Nomor WhatsApp Indonesia harus 9–15 digit.' };
  }

  const address = cleanText(obj.address, 8, 500);
  if (!address) return { ok: false, error: 'Alamat pengiriman harus 8–500 karakter.' };

  const postalCode = isValidPostalCode(obj.postalCode || '40135');
  if (!postalCode) return { ok: false, error: 'Kode pos harus 5 digit angka.' };

  const cityId = cleanText(obj.cityId, 2, 64);
  if (!cityId || !/^[a-z0-9-]+$/.test(cityId)) {
    return { ok: false, error: 'ID kota tujuan tidak valid.' };
  }

  const courierRateId = cleanText(obj.courierRateId, 3, 96);
  if (!courierRateId || !/^[a-z0-9-]+$/.test(courierRateId)) {
    return { ok: false, error: 'Layanan ekspedisi tidak valid.' };
  }

  if (!ALLOWED_PAYMENT_METHODS.includes(obj.paymentMethod as PaymentMethod)) {
    return { ok: false, error: 'Metode pembayaran tidak didukung.' };
  }

  if (!Array.isArray(obj.items) || obj.items.length < 1 || obj.items.length > 20) {
    return { ok: false, error: 'Keranjang harus berisi 1–20 item.' };
  }

  const items: { productId: string; size: string; quantity: number }[] = [];
  for (const rawItem of obj.items) {
    const item = sanitizePlainObject(rawItem);
    if (!item) return { ok: false, error: 'Format item pesanan tidak valid.' };
    if (!isValidDocumentId(item.productId)) {
      return { ok: false, error: 'ID produk tidak valid.' };
    }
    const size = cleanText(item.size, 1, 16);
    if (!size) return { ok: false, error: 'Ukuran produk tidak valid.' };
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return { ok: false, error: 'Jumlah per item harus bilangan bulat 1–20.' };
    }
    items.push({ productId: item.productId, size, quantity: qty });
  }

  let voucherCode: string | undefined;
  if (typeof obj.voucherCode === 'string' && obj.voucherCode.trim()) {
    const cleanedCode = obj.voucherCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(cleanedCode)) {
      return { ok: false, error: 'Format kode voucher tidak valid.' };
    }
    voucherCode = cleanedCode;
  }

  let idempotencyKey: string | undefined;
  if (typeof obj.idempotencyKey === 'string' && obj.idempotencyKey.trim()) {
    const key = obj.idempotencyKey.trim();
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(key)) {
      return { ok: false, error: 'Idempotency key tidak valid.' };
    }
    idempotencyKey = key;
  }

  return {
    ok: true,
    data: {
      customerName,
      phone: obj.phone.trim(),
      address,
      postalCode,
      cityId,
      courierRateId,
      paymentMethod: obj.paymentMethod as PaymentMethod,
      voucherCode,
      items,
      idempotencyKey,
    },
  };
}

export interface ValidatedProductInput {
  name: string;
  slug: string;
  category: ProductCategory;
  seasonalCollection: SeasonalCollection;
  price: number;
  stock: number;
  weightGrams: number;
  fabric: string;
  description: string;
  imageUrl: string;
  sizes: string[];
  colorName: string;
  colorHex: string;
  featured: boolean;
}

export function validateProductInput(
  body: unknown
): { ok: true; data: ValidatedProductInput } | { ok: false; error: string } {
  const obj = sanitizePlainObject(body);
  if (!obj) return { ok: false, error: 'Payload produk tidak valid.' };

  const name = cleanText(obj.name, 2, 120);
  if (!name) return { ok: false, error: 'Nama produk harus 2–120 karakter.' };

  const rawSlug = typeof obj.slug === 'string' ? obj.slug.trim().toLowerCase() : '';
  const slug = rawSlug
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/(^-|-$)/g, '');
  if (!/^[a-z0-9-]{2,120}$/.test(slug)) {
    return { ok: false, error: 'Slug produk tidak valid.' };
  }

  if (!ALLOWED_CATEGORIES.includes(obj.category as ProductCategory)) {
    return { ok: false, error: 'Kategori produk tidak valid.' };
  }
  if (!ALLOWED_SEASONS.includes(obj.seasonalCollection as SeasonalCollection)) {
    return { ok: false, error: 'Koleksi musiman tidak valid.' };
  }

  const price = Number(obj.price);
  if (!Number.isFinite(price) || price < 1000 || price > 50_000_000) {
    return { ok: false, error: 'Harga produk harus antara Rp 1.000 dan Rp 50.000.000.' };
  }

  const stock = Number(obj.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 100_000) {
    return { ok: false, error: 'Stok produk harus bilangan bulat 0–100.000.' };
  }

  const weightGrams = Number(obj.weightGrams);
  if (!Number.isInteger(weightGrams) || weightGrams < 50 || weightGrams > 50_000) {
    return { ok: false, error: 'Berat produk harus bilangan bulat 50–50.000 gram.' };
  }

  const fabric = cleanText(obj.fabric, 2, 120);
  if (!fabric) return { ok: false, error: 'Bahan kain harus 2–120 karakter.' };

  const description = cleanText(obj.description, 10, 800);
  if (!description) return { ok: false, error: 'Deskripsi produk harus 10–800 karakter.' };

  if (!isSafeProductImageUrl(obj.imageUrl)) {
    return { ok: false, error: 'URL foto produk harus menggunakan https:// atau /src/assets/images/.' };
  }

  if (!Array.isArray(obj.sizes) || obj.sizes.length < 1 || obj.sizes.length > 8) {
    return { ok: false, error: 'Ukuran produk harus berisi 1–8 pilihan.' };
  }
  const sizes = obj.sizes
    .map((s) => cleanText(s, 1, 16))
    .filter((s): s is string => Boolean(s));
  if (sizes.length === 0) return { ok: false, error: 'Daftar ukuran tidak valid.' };

  const colorName = cleanText(obj.colorName, 2, 60);
  if (!colorName) return { ok: false, error: 'Nama warna harus 2–60 karakter.' };

  const colorHex = typeof obj.colorHex === 'string' ? obj.colorHex.trim() : '';
  if (!/^#[0-9A-Fa-f]{6}$/.test(colorHex)) {
    return { ok: false, error: 'Kode warna hex tidak valid.' };
  }

  return {
    ok: true,
    data: {
      name,
      slug,
      category: obj.category as ProductCategory,
      seasonalCollection: obj.seasonalCollection as SeasonalCollection,
      price: Math.round(price),
      stock,
      weightGrams,
      fabric,
      description,
      imageUrl: obj.imageUrl.trim(),
      sizes,
      colorName,
      colorHex,
      featured: Boolean(obj.featured),
    },
  };
}

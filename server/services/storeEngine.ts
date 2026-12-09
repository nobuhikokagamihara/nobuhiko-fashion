import crypto from 'node:crypto';
import { INDONESIAN_CITIES, SEED_PRODUCTS } from '../../src/data/seedCatalog';
import type {
  DecryptedPii,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  PaymentMethod,
  Product,
  ShippingRate,
  WhatsAppNotification,
} from '../../src/types/store';
import {
  buildWhatsAppNotification,
  NEXT_ORDER_STATUS,
} from '../../src/utils/cartAndOrder';
import { calculateShippingRates, generateTrackingNumber, getCityById } from '../../src/utils/shipping';
import type { ServerConfig } from '../config';
import {
  decryptPiiRecord,
  encryptPiiRecord,
  signHmacSha256,
  verifyHmacSha256,
  type ServerEncryptedEnvelope,
} from '../crypto/piiVault';
import type { SecurityAuditLogger } from '../utils/auditLog';
import type { ValidatedOrderInput, ValidatedProductInput } from '../utils/validation';

export interface ServerVoucherRule {
  code: string;
  percent: number;
  label: string;
  minSubtotal: number;
  expiresAt: string;
  firstOrderOnly: boolean;
  maxPerUser: number;
  maxGlobalRedemptions: number;
}

export const SERVER_VOUCHER_RULES: Record<string, ServerVoucherRule> = {
  SAKURA10: {
    code: 'SAKURA10',
    percent: 10,
    label: 'Diskon Musim Sakura 10%',
    minSubtotal: 250_000,
    expiresAt: '2026-12-31T23:59:59.000Z',
    firstOrderOnly: false,
    maxPerUser: 5,
    maxGlobalRedemptions: 5000,
  },
  KOHARU15: {
    code: 'KOHARU15',
    percent: 15,
    label: 'Diskon Pelanggan Baru 15%',
    minSubtotal: 450_000,
    expiresAt: '2026-12-31T23:59:59.000Z',
    firstOrderOnly: true,
    maxPerUser: 1,
    maxGlobalRedemptions: 2000,
  },
  HANAMI20: {
    code: 'HANAMI20',
    percent: 20,
    label: 'Diskon Spesial Hanami 20%',
    minSubtotal: 600_000,
    expiresAt: '2026-12-31T23:59:59.000Z',
    firstOrderOnly: false,
    maxPerUser: 1,
    maxGlobalRedemptions: 100,
  },
};

export interface PaymentIntentRecord {
  intentId: string;
  orderId: string;
  orderNumber: string;
  userId: string;
  amount: number;
  currency: 'IDR';
  paymentMethod: PaymentMethod;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  createdAt: string;
  expiresAt: string;
}

export interface PaymentLedgerEntry {
  txId: string;
  orderId: string;
  userId: string;
  type: 'payment' | 'refund';
  amount: number;
  currency: 'IDR';
  paymentMethod: PaymentMethod;
  providerEventId: string;
  status: 'succeeded' | 'rejected' | 'refunded';
  reason?: string;
  createdAt: string;
}

export interface StoredUserPiiRecord {
  uid: string;
  displayName: string;
  email: string;
  envelope: ServerEncryptedEnvelope;
  cityId: string;
  consentAcceptedAt: string;
  updatedAt: string;
}

export interface ServerOrderRecord extends Omit<Order, 'decryptedPreview'> {
  piiEnvelope: ServerEncryptedEnvelope;
  appliedVoucherCode?: string;
  refundedAmount?: number;
  refundReason?: string;
}

export class StoreBusinessError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class StoreEngine {
  private products = new Map<string, Product>();
  private orders = new Map<string, ServerOrderRecord>();
  private paymentIntents = new Map<string, PaymentIntentRecord>();
  private paymentLedger: PaymentLedgerEntry[] = [];
  private processedWebhookEvents = new Set<string>();
  private idempotencyOrders = new Map<string, string>();
  private voucherGlobalUsage = new Map<string, number>();
  private voucherUserUsage = new Map<string, number>();
  private userPii = new Map<string, StoredUserPiiRecord>();
  private lockTail: Promise<void> = Promise.resolve();

  private readonly config: ServerConfig;
  private readonly audit: SecurityAuditLogger;
  private readonly onCatalogMutated?: () => void;

  constructor(
    config: ServerConfig,
    audit: SecurityAuditLogger,
    options?: { onCatalogMutated?: () => void }
  ) {
    this.config = config;
    this.audit = audit;
    this.onCatalogMutated = options?.onCatalogMutated;
    for (const p of SEED_PRODUCTS) {
      this.products.set(p.id, { ...p, sizes: [...p.sizes] });
    }
  }

  private async withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const prev = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  listProducts(): Product[] {
    return Array.from(this.products.values()).map((p) => ({ ...p, sizes: [...p.sizes] }));
  }

  getProduct(id: string): Product | undefined {
    const found = this.products.get(id);
    return found ? { ...found, sizes: [...found.sizes] } : undefined;
  }

  async saveProduct(
    actorUid: string,
    input: ValidatedProductInput,
    existingId?: string,
    ip?: string
  ): Promise<Product> {
    return this.withLock(() => {
      const nowIso = new Date().toISOString();
      const id = existingId || `${input.slug}-${crypto.randomInt(100, 999)}`;
      const existing = this.products.get(id);

      const saved: Product = {
        id,
        name: input.name,
        slug: input.slug,
        category: input.category,
        seasonalCollection: input.seasonalCollection,
        price: input.price,
        stock: input.stock,
        weightGrams: input.weightGrams,
        fabric: input.fabric,
        description: input.description,
        imageUrl: input.imageUrl,
        modelImageUrl: existing?.modelImageUrl,
        sizes: [...input.sizes],
        colorName: input.colorName,
        colorHex: input.colorHex,
        featured: input.featured,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      this.products.set(id, saved);
      this.onCatalogMutated?.();

      this.audit.record({
        severity: 'INFO',
        eventType: 'PRODUCT_MODIFIED',
        actorUid,
        actorRole: 'owner',
        ip,
        resource: `products/${id}`,
        outcome: 'SUCCESS',
        metadata: { action: existing ? 'update' : 'create', price: saved.price, stock: saved.stock },
      });

      return { ...saved, sizes: [...saved.sizes] };
    });
  }

  async deleteProduct(actorUid: string, productId: string, ip?: string): Promise<boolean> {
    return this.withLock(() => {
      const existed = this.products.delete(productId);
      if (existed) {
        this.onCatalogMutated?.();
        this.audit.record({
          severity: 'INFO',
          eventType: 'PRODUCT_DELETED',
          actorUid,
          actorRole: 'owner',
          ip,
          resource: `products/${productId}`,
          outcome: 'SUCCESS',
        });
      }
      return existed;
    });
  }

  validateVoucherForUser(
    userId: string,
    rawCode: string,
    subtotal: number,
    nowMs = Date.now()
  ): { ok: true; rule: ServerVoucherRule; discountAmount: number } | { ok: false; reason: string } {
    const code = rawCode.trim().toUpperCase();
    const rule = SERVER_VOUCHER_RULES[code];
    if (!rule) {
      return { ok: false, reason: 'Kode voucher tidak ditemukan.' };
    }
    if (nowMs > Date.parse(rule.expiresAt)) {
      return { ok: false, reason: 'Masa berlaku voucher sudah berakhir.' };
    }
    if (subtotal < rule.minSubtotal) {
      return { ok: false, reason: 'Total belanja belum memenuhi minimum transaksi voucher.' };
    }
    const globalUsed = this.voucherGlobalUsage.get(code) || 0;
    if (globalUsed >= rule.maxGlobalRedemptions) {
      return { ok: false, reason: 'Kuota global voucher telah habis.' };
    }
    const userKey = `${userId}:${code}`;
    const userUsed = this.voucherUserUsage.get(userKey) || 0;
    if (userUsed >= rule.maxPerUser) {
      return { ok: false, reason: 'Anda sudah mencapai batas penggunaan voucher ini.' };
    }
    if (rule.firstOrderOnly) {
      const hasPriorOrder = Array.from(this.orders.values()).some(
        (o) => o.userId === userId && o.orderStatus !== 'cancelled'
      );
      if (hasPriorOrder) {
        return { ok: false, reason: 'Voucher ini hanya berlaku untuk pesanan pertama.' };
      }
    }

    const discountAmount = Math.round((subtotal * rule.percent) / 100);
    return { ok: true, rule, discountAmount };
  }

  private toPublicOrderView(record: ServerOrderRecord, includeDecryptedForOwner: boolean): Order {
    const baseLogs = record.whatsappLogs.map((l) => ({
      ...l,
      recipientRaw: undefined,
    }));
    const out: Order = {
      id: record.id,
      orderNumber: record.orderNumber,
      userId: record.userId,
      customerName: record.customerName,
      encryptedContact: record.encryptedContact,
      encryptionIv: record.encryptionIv,
      destinationCity: record.destinationCity,
      courierName: record.courierName,
      courierService: record.courierService,
      shippingCost: record.shippingCost,
      subtotal: record.subtotal,
      discountAmount: record.discountAmount,
      totalAmount: record.totalAmount,
      totalWeightGrams: record.totalWeightGrams,
      paymentMethod: record.paymentMethod,
      paymentStatus: record.paymentStatus,
      orderStatus: record.orderStatus,
      trackingNumber: record.trackingNumber,
      items: record.items.map((i) => ({ ...i })),
      whatsappLogs: baseLogs,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };

    if (includeDecryptedForOwner) {
      try {
        out.decryptedPreview = decryptPiiRecord<{ phone: string; address: string; postalCode: string }>(
          record.piiEnvelope,
          this.config.piiMasterKey,
          `${record.userId}:order:${record.id}`
        );
      } catch {
        // Ignore if master key rotated without re-wrapping
      }
    }
    return out;
  }

  listOrdersForActor(actorUid: string, isOwner: boolean): Order[] {
    const all = Array.from(this.orders.values()).filter((o) => isOwner || o.userId === actorUid);
    all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return all.map((o) => this.toPublicOrderView(o, true));
  }

  getOrderForActor(orderId: string, actorUid: string, isOwner: boolean): Order | null {
    const found = this.orders.get(orderId);
    if (!found) return null;
    if (!isOwner && found.userId !== actorUid) return null;
    return this.toPublicOrderView(found, true);
  }

  async createOrder(
    userId: string,
    input: ValidatedOrderInput,
    ip?: string
  ): Promise<{ order: Order; paymentIntent: PaymentIntentRecord }> {
    return this.withLock(() => {
      if (input.idempotencyKey) {
        const existingOrderId = this.idempotencyOrders.get(`${userId}:${input.idempotencyKey}`);
        if (existingOrderId) {
          const existingOrder = this.orders.get(existingOrderId);
          const existingIntent = Array.from(this.paymentIntents.values()).find(
            (pi) => pi.orderId === existingOrderId
          );
          if (existingOrder && existingIntent) {
            return {
              order: this.toPublicOrderView(existingOrder, true),
              paymentIntent: { ...existingIntent },
            };
          }
        }
      }

      // 1. Aggregate quantities per productId and validate against authoritative catalog
      const requestedQtyByProduct = new Map<string, number>();
      const orderItems: OrderItemSnapshot[] = [];
      let subtotal = 0;
      let totalWeightGrams = 0;

      for (const item of input.items) {
        const product = this.products.get(item.productId);
        if (!product) {
          throw new StoreBusinessError(400, 'PRODUCT_NOT_FOUND', `Produk ${item.productId} tidak ditemukan.`);
        }
        if (!product.sizes.includes(item.size)) {
          throw new StoreBusinessError(
            400,
            'INVALID_VARIANT',
            `Ukuran ${item.size} tidak tersedia untuk ${product.name}.`
          );
        }

        const prevQty = requestedQtyByProduct.get(product.id) || 0;
        const nextTotalQty = prevQty + item.quantity;
        if (nextTotalQty > product.stock) {
          throw new StoreBusinessError(
            409,
            'INSUFFICIENT_STOCK',
            `Stok ${product.name} tidak mencukupi (tersedia ${product.stock}).`
          );
        }
        requestedQtyByProduct.set(product.id, nextTotalQty);

        // Authoritative price & weight from server catalog ONLY
        subtotal += product.price * item.quantity;
        totalWeightGrams += product.weightGrams * item.quantity;
        orderItems.push({
          productId: product.id,
          name: product.name,
          size: item.size,
          quantity: item.quantity,
          unitPrice: product.price,
          imageUrl: product.imageUrl,
        });
      }

      // 2. Authoritative voucher calculation
      let discountAmount = 0;
      let appliedVoucherCode: string | undefined;
      if (input.voucherCode) {
        const vResult = this.validateVoucherForUser(userId, input.voucherCode, subtotal);
        if ('reason' in vResult) {
          throw new StoreBusinessError(400, 'VOUCHER_INVALID', vResult.reason);
        }
        discountAmount = vResult.discountAmount;
        appliedVoucherCode = vResult.rule.code;
      }

      // 3. Authoritative shipping rate calculation
      const city = getCityById(input.cityId);
      if (!city) {
        throw new StoreBusinessError(400, 'CITY_NOT_FOUND', 'Kota tujuan pengiriman tidak valid.');
      }
      const rates = calculateShippingRates(city.id, Math.max(200, totalWeightGrams), subtotal);
      const selectedRate = rates.find((r) => r.id === input.courierRateId);
      if (!selectedRate) {
        throw new StoreBusinessError(400, 'SHIPPING_RATE_INVALID', 'Layanan ekspedisi tidak valid untuk rute ini.');
      }

      const netSubtotal = Math.max(0, subtotal - discountAmount);
      const totalAmount = netSubtotal + selectedRate.cost;

      // 4. Atomic stock decrement & voucher redemption recording
      for (const [productId, qty] of requestedQtyByProduct.entries()) {
        const prod = this.products.get(productId)!;
        prod.stock -= qty;
        prod.updatedAt = new Date().toISOString();
      }
      this.onCatalogMutated?.();
      if (appliedVoucherCode) {
        this.voucherGlobalUsage.set(
          appliedVoucherCode,
          (this.voucherGlobalUsage.get(appliedVoucherCode) || 0) + 1
        );
        const userKey = `${userId}:${appliedVoucherCode}`;
        this.voucherUserUsage.set(userKey, (this.voucherUserUsage.get(userKey) || 0) + 1);
      }

      // 5. Encrypt PII with server master key + per-record salt + AAD
      const orderId = `ord-${crypto.randomUUID().slice(0, 12)}`;
      const orderNumber = `KHR-2612-${crypto.randomInt(1000, 9999)}`;
      const piiEnvelope = encryptPiiRecord(
        {
          phone: input.phone,
          address: input.address,
          postalCode: input.postalCode,
        },
        this.config.piiMasterKey,
        `${userId}:order:${orderId}`
      );

      const initialWaLog = buildWhatsAppNotification({
        orderNumber,
        customerName: input.customerName,
        phone: input.phone,
        status: 'pending_payment',
        totalAmount,
        courierName: selectedRate.courierName,
        courierService: selectedRate.service,
        trackingNumber: '',
        paymentMethod: input.paymentMethod,
      });
      // Never persist raw phone number in logs
      const maskedLog: WhatsAppNotification = { ...initialWaLog, recipientRaw: undefined };

      const nowIso = new Date().toISOString();
      const record: ServerOrderRecord = {
        id: orderId,
        orderNumber,
        userId,
        customerName: input.customerName,
        encryptedContact: piiEnvelope.ciphertext,
        encryptionIv: piiEnvelope.iv,
        piiEnvelope,
        destinationCity: `${city.name}, ${city.province}`,
        courierName: selectedRate.courierName,
        courierService: selectedRate.service,
        shippingCost: selectedRate.cost,
        subtotal,
        discountAmount,
        totalAmount,
        totalWeightGrams: Math.max(50, totalWeightGrams),
        paymentMethod: input.paymentMethod,
        paymentStatus: 'menunggu',
        orderStatus: 'pending_payment',
        trackingNumber: '',
        items: orderItems,
        whatsappLogs: [maskedLog],
        appliedVoucherCode,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      this.orders.set(orderId, record);
      if (input.idempotencyKey) {
        this.idempotencyOrders.set(`${userId}:${input.idempotencyKey}`, orderId);
      }

      const intent: PaymentIntentRecord = {
        intentId: `pi_${crypto.randomUUID()}`,
        orderId,
        orderNumber,
        userId,
        amount: totalAmount,
        currency: 'IDR',
        paymentMethod: input.paymentMethod,
        status: 'pending',
        createdAt: nowIso,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      };
      this.paymentIntents.set(intent.intentId, intent);

      this.audit.record({
        severity: 'INFO',
        eventType: 'ORDER_CREATED',
        actorUid: userId,
        actorRole: 'customer',
        ip,
        resource: `orders/${orderId}`,
        outcome: 'SUCCESS',
        metadata: {
          orderNumber,
          subtotal,
          discountAmount,
          shippingCost: selectedRate.cost,
          totalAmount,
          paymentMethod: input.paymentMethod,
        },
      });

      return {
        order: this.toPublicOrderView(record, true),
        paymentIntent: { ...intent },
      };
    });
  }

  /**
   * Verifies HMAC-SHA256 webhook signature, timestamp freshness (<=300s), replay eventId,
   * exact amount & currency, and updates payment/order state idempotently.
   */
  async processPaymentWebhook(params: {
    rawBody: string;
    signatureHex: string;
    timestampHeader: string;
    ip?: string;
  }): Promise<{ status: 'processed' | 'duplicate_ignored'; order: Order }> {
    const timestampSec = Number(params.timestampHeader);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(timestampSec) || Math.abs(nowSec - timestampSec) > 300) {
      this.audit.record({
        severity: 'HIGH',
        eventType: 'PAYMENT_WEBHOOK_REJECTED',
        actorRole: 'webhook',
        ip: params.ip,
        resource: '/api/payments/webhook',
        outcome: 'DENIED',
        metadata: { reason: 'STALE_OR_INVALID_TIMESTAMP' },
      });
      throw new StoreBusinessError(401, 'WEBHOOK_TIMESTAMP_INVALID', 'Timestamp webhook tidak valid atau kedaluwarsa.');
    }

    const signedPayload = `${params.timestampHeader}.${params.rawBody}`;
    if (!verifyHmacSha256(signedPayload, params.signatureHex, this.config.paymentWebhookSecret)) {
      this.audit.record({
        severity: 'CRITICAL',
        eventType: 'PAYMENT_WEBHOOK_REJECTED',
        actorRole: 'webhook',
        ip: params.ip,
        resource: '/api/payments/webhook',
        outcome: 'DENIED',
        metadata: { reason: 'INVALID_HMAC_SIGNATURE' },
      });
      throw new StoreBusinessError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Tanda tangan webhook tidak valid.');
    }

    let payload: {
      eventId?: string;
      orderId?: string;
      amount?: number;
      currency?: string;
      status?: 'paid' | 'failed';
    };
    try {
      payload = JSON.parse(params.rawBody);
    } catch {
      throw new StoreBusinessError(400, 'WEBHOOK_MALFORMED', 'Payload JSON webhook tidak valid.');
    }

    if (
      !payload.eventId ||
      typeof payload.eventId !== 'string' ||
      !payload.orderId ||
      typeof payload.orderId !== 'string' ||
      payload.currency !== 'IDR' ||
      typeof payload.amount !== 'number' ||
      (payload.status !== 'paid' && payload.status !== 'failed')
    ) {
      throw new StoreBusinessError(400, 'WEBHOOK_FIELDS_INVALID', 'Field webhook tidak lengkap atau tidak valid.');
    }

    return this.withLock(() => {
      const order = this.orders.get(payload.orderId!);
      if (!order) {
        throw new StoreBusinessError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.');
      }

      if (this.processedWebhookEvents.has(payload.eventId!)) {
        this.audit.record({
          severity: 'INFO',
          eventType: 'PAYMENT_WEBHOOK_REPLAY',
          actorUid: order.userId,
          actorRole: 'webhook',
          ip: params.ip,
          resource: `orders/${order.id}`,
          outcome: 'SUCCESS',
          metadata: { eventId: payload.eventId, duplicate: true },
        });
        return { status: 'duplicate_ignored' as const, order: this.toPublicOrderView(order, false) };
      }

      if (Math.round(payload.amount!) !== order.totalAmount) {
        this.audit.record({
          severity: 'CRITICAL',
          eventType: 'PAYMENT_WEBHOOK_REJECTED',
          actorUid: order.userId,
          actorRole: 'webhook',
          ip: params.ip,
          resource: `orders/${order.id}`,
          outcome: 'DENIED',
          metadata: {
            reason: 'AMOUNT_MISMATCH',
            expectedAmount: order.totalAmount,
            receivedAmount: payload.amount,
          },
        });
        throw new StoreBusinessError(400, 'AMOUNT_MISMATCH', 'Nominal pembayaran tidak sesuai total pesanan.');
      }

      this.processedWebhookEvents.add(payload.eventId!);

      // Out-of-order protection: do not re-open cancelled or already-paid orders
      if (order.orderStatus === 'cancelled') {
        this.paymentLedger.push({
          txId: `tx_${crypto.randomUUID()}`,
          orderId: order.id,
          userId: order.userId,
          type: 'payment',
          amount: payload.amount!,
          currency: 'IDR',
          paymentMethod: order.paymentMethod,
          providerEventId: payload.eventId!,
          status: 'rejected',
          reason: 'Order already cancelled',
          createdAt: new Date().toISOString(),
        });
        return { status: 'duplicate_ignored' as const, order: this.toPublicOrderView(order, false) };
      }

      if (payload.status === 'paid' && order.orderStatus === 'pending_payment') {
        order.paymentStatus = 'terverifikasi';
        order.orderStatus = 'paid';
        order.updatedAt = new Date().toISOString();

        const decrypted = decryptPiiRecord<{ phone: string }>(
          order.piiEnvelope,
          this.config.piiMasterKey,
          `${order.userId}:order:${order.id}`
        );
        const waLog = buildWhatsAppNotification({
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          phone: decrypted.phone,
          status: 'paid',
          totalAmount: order.totalAmount,
          courierName: order.courierName,
          courierService: order.courierService,
          trackingNumber: order.trackingNumber,
          paymentMethod: order.paymentMethod,
        });
        order.whatsappLogs = [...order.whatsappLogs, { ...waLog, recipientRaw: undefined }].slice(-15);

        for (const pi of this.paymentIntents.values()) {
          if (pi.orderId === order.id) pi.status = 'succeeded';
        }
        this.paymentLedger.push({
          txId: `tx_${crypto.randomUUID()}`,
          orderId: order.id,
          userId: order.userId,
          type: 'payment',
          amount: order.totalAmount,
          currency: 'IDR',
          paymentMethod: order.paymentMethod,
          providerEventId: payload.eventId!,
          status: 'succeeded',
          createdAt: new Date().toISOString(),
        });
      } else if (payload.status === 'failed' && order.orderStatus === 'pending_payment') {
        order.paymentStatus = 'gagal';
        order.orderStatus = 'cancelled';
        order.updatedAt = new Date().toISOString();
        this.restoreStockAndVoucherForOrder(order);
        for (const pi of this.paymentIntents.values()) {
          if (pi.orderId === order.id) pi.status = 'failed';
        }
      }

      this.audit.record({
        severity: 'INFO',
        eventType: 'PAYMENT_WEBHOOK_VERIFIED',
        actorUid: order.userId,
        actorRole: 'webhook',
        ip: params.ip,
        resource: `orders/${order.id}`,
        outcome: 'SUCCESS',
        metadata: { eventId: payload.eventId, paymentStatus: order.paymentStatus, orderStatus: order.orderStatus },
      });

      return { status: 'processed' as const, order: this.toPublicOrderView(order, false) };
    });
  }

  /**
   * Sandbox-only payment confirmation for dev/demo UX. Routes through the exact same HMAC-signed
   * webhook verification pipeline using the server's authoritative PaymentIntent amount.
   */
  async confirmSandboxPayment(userId: string, intentId: string, ip?: string): Promise<Order> {
    if (!this.config.sandboxPaymentEnabled) {
      throw new StoreBusinessError(
        403,
        'SANDBOX_DISABLED',
        'Konfirmasi sandbox dinonaktifkan dalam mode produksi. Gunakan webhook gateway resmi.'
      );
    }

    const intent = this.paymentIntents.get(intentId);
    if (!intent || intent.userId !== userId) {
      throw new StoreBusinessError(404, 'PAYMENT_INTENT_NOT_FOUND', 'Payment intent tidak ditemukan.');
    }
    if (Date.now() > Date.parse(intent.expiresAt)) {
      throw new StoreBusinessError(400, 'PAYMENT_INTENT_EXPIRED', 'Sesi pembayaran sudah kedaluwarsa.');
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      eventId: `sandbox_evt_${intent.intentId}`,
      orderId: intent.orderId,
      amount: intent.amount,
      currency: intent.currency,
      status: 'paid',
    });
    const signatureHex = signHmacSha256(`${timestamp}.${rawBody}`, this.config.paymentWebhookSecret);

    const result = await this.processPaymentWebhook({
      rawBody,
      signatureHex,
      timestampHeader: timestamp,
      ip,
    });
    return this.getOrderForActor(result.order.id, userId, false) || result.order;
  }

  private restoreStockAndVoucherForOrder(order: ServerOrderRecord): void {
    let stockChanged = false;
    for (const item of order.items) {
      const prod = this.products.get(item.productId);
      if (prod) {
        prod.stock += item.quantity;
        prod.updatedAt = new Date().toISOString();
        stockChanged = true;
      }
    }
    if (stockChanged) {
      this.onCatalogMutated?.();
    }
    if (order.appliedVoucherCode) {
      const g = this.voucherGlobalUsage.get(order.appliedVoucherCode) || 0;
      if (g > 0) this.voucherGlobalUsage.set(order.appliedVoucherCode, g - 1);
      const uKey = `${order.userId}:${order.appliedVoucherCode}`;
      const u = this.voucherUserUsage.get(uKey) || 0;
      if (u > 0) this.voucherUserUsage.set(uKey, u - 1);
    }
  }

  async updateOrderStatus(params: {
    orderId: string;
    actorUid: string;
    isOwnerAdmin: boolean;
    newStatus: OrderStatus;
    trackingNumber?: string;
    ip?: string;
  }): Promise<Order> {
    return this.withLock(() => {
      const order = this.orders.get(params.orderId);
      if (!order) {
        throw new StoreBusinessError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.');
      }

      const isCustomerConfirmDelivery =
        !params.isOwnerAdmin &&
        order.userId === params.actorUid &&
        order.orderStatus === 'shipped' &&
        params.newStatus === 'delivered';
      const isCustomerCancelPending =
        !params.isOwnerAdmin &&
        order.userId === params.actorUid &&
        order.orderStatus === 'pending_payment' &&
        params.newStatus === 'cancelled';

      if (!params.isOwnerAdmin && !isCustomerConfirmDelivery && !isCustomerCancelPending) {
        this.audit.record({
          severity: 'HIGH',
          eventType: 'ACCESS_DENIED',
          actorUid: params.actorUid,
          actorRole: 'customer',
          ip: params.ip,
          resource: `orders/${order.id}`,
          outcome: 'DENIED',
          metadata: { attemptedStatus: params.newStatus, currentStatus: order.orderStatus },
        });
        throw new StoreBusinessError(403, 'FORBIDDEN_STATUS_TRANSITION', 'Anda tidak memiliki izin untuk mengubah status pesanan ini.');
      }

      if (params.isOwnerAdmin) {
        const expectedNext = NEXT_ORDER_STATUS[order.orderStatus];
        const canCancel =
          params.newStatus === 'cancelled' &&
          ['pending_payment', 'paid', 'processing', 'shipped'].includes(order.orderStatus);
        if (params.newStatus !== expectedNext && !canCancel) {
          throw new StoreBusinessError(
            400,
            'INVALID_STATE_TRANSITION',
            `Transisi status dari ${order.orderStatus} ke ${params.newStatus} tidak diizinkan.`
          );
        }
      }

      const courierCodeMap: Record<string, ShippingRate['courierCode']> = {
        JNE: 'JNE',
        'J&T Express': 'JNT',
        SiCepat: 'SICEPAT',
        AnterAja: 'ANTERAJA',
        'Pos Indonesia': 'POS',
        Paxel: 'PAXEL',
      };

      const resolvedTracking = params.isOwnerAdmin
        ? params.trackingNumber?.trim().slice(0, 64) ||
          order.trackingNumber ||
          (params.newStatus === 'shipped'
            ? generateTrackingNumber(courierCodeMap[order.courierName] || 'JNE')
            : '')
        : order.trackingNumber;

      if (params.newStatus === 'cancelled' && order.orderStatus !== 'cancelled') {
        this.restoreStockAndVoucherForOrder(order);
        order.paymentStatus = 'gagal';
      }

      order.orderStatus = params.newStatus;
      order.trackingNumber = resolvedTracking;
      order.updatedAt = new Date().toISOString();

      try {
        const decrypted = decryptPiiRecord<{ phone: string }>(
          order.piiEnvelope,
          this.config.piiMasterKey,
          `${order.userId}:order:${order.id}`
        );
        const waLog = buildWhatsAppNotification({
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          phone: decrypted.phone,
          status: params.newStatus,
          totalAmount: order.totalAmount,
          courierName: order.courierName,
          courierService: order.courierService,
          trackingNumber: resolvedTracking,
          paymentMethod: order.paymentMethod,
        });
        order.whatsappLogs = [...order.whatsappLogs, { ...waLog, recipientRaw: undefined }].slice(-15);
      } catch {
        // Keep existing logs if PII was erased under UU PDP
      }

      this.audit.record({
        severity: 'INFO',
        eventType: 'ORDER_STATUS_CHANGED',
        actorUid: params.actorUid,
        actorRole: params.isOwnerAdmin ? 'owner' : 'customer',
        ip: params.ip,
        resource: `orders/${order.id}`,
        outcome: 'SUCCESS',
        metadata: { newStatus: params.newStatus },
      });

      return this.toPublicOrderView(order, true);
    });
  }

  async refundOrder(params: {
    orderId: string;
    adminUid: string;
    reason: string;
    ip?: string;
  }): Promise<Order> {
    return this.withLock(() => {
      const order = this.orders.get(params.orderId);
      if (!order) {
        throw new StoreBusinessError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.');
      }
      if (order.paymentStatus !== 'terverifikasi' || order.orderStatus === 'cancelled') {
        throw new StoreBusinessError(400, 'REFUND_NOT_ELIGIBLE', 'Pesanan ini tidak dapat di-refund.');
      }

      const alreadyRefunded = this.paymentLedger.some(
        (tx) => tx.orderId === order.id && tx.type === 'refund' && tx.status === 'refunded'
      );
      if (alreadyRefunded) {
        throw new StoreBusinessError(409, 'ALREADY_REFUNDED', 'Refund untuk pesanan ini sudah diproses.');
      }

      if (order.orderStatus === 'paid' || order.orderStatus === 'processing') {
        this.restoreStockAndVoucherForOrder(order);
      }

      order.paymentStatus = 'gagal';
      order.orderStatus = 'cancelled';
      order.refundedAmount = order.totalAmount;
      order.refundReason = params.reason;
      order.updatedAt = new Date().toISOString();

      this.paymentLedger.push({
        txId: `rf_${crypto.randomUUID()}`,
        orderId: order.id,
        userId: order.userId,
        type: 'refund',
        amount: order.totalAmount,
        currency: 'IDR',
        paymentMethod: order.paymentMethod,
        providerEventId: `refund_${order.id}`,
        status: 'refunded',
        reason: params.reason,
        createdAt: new Date().toISOString(),
      });

      this.audit.record({
        severity: 'HIGH',
        eventType: 'ORDER_REFUNDED',
        actorUid: params.adminUid,
        actorRole: 'owner',
        ip: params.ip,
        resource: `orders/${order.id}`,
        outcome: 'SUCCESS',
        metadata: { refundedAmount: order.totalAmount, reason: params.reason },
      });

      return this.toPublicOrderView(order, true);
    });
  }

  upsertUserPii(
    uid: string,
    email: string,
    displayName: string,
    pii: DecryptedPii,
    ip?: string
  ): { encryptedPayload: string; encryptionIv: string; encryptionAlgo: 'AES-256-GCM-V2'; updatedAt: string } {
    const existing = this.userPii.get(uid);
    const nowIso = new Date().toISOString();
    const envelope = encryptPiiRecord(pii, this.config.piiMasterKey, `${uid}:profile:pii`);
    this.userPii.set(uid, {
      uid,
      displayName,
      email,
      envelope,
      cityId: pii.cityId,
      consentAcceptedAt: existing?.consentAcceptedAt || nowIso,
      updatedAt: nowIso,
    });
    return {
      encryptedPayload: envelope.ciphertext,
      encryptionIv: `${envelope.iv}:${envelope.salt}:${envelope.tag}`,
      encryptionAlgo: 'AES-256-GCM-V2',
      updatedAt: nowIso,
    };
  }

  exportUserPersonalData(uid: string, ip?: string) {
    const profileRecord = this.userPii.get(uid);
    let decryptedProfilePii: DecryptedPii | null = null;
    if (profileRecord) {
      decryptedProfilePii = decryptPiiRecord<DecryptedPii>(
        profileRecord.envelope,
        this.config.piiMasterKey,
        `${uid}:profile:pii`
      );
    }

    const orders = this.listOrdersForActor(uid, false);
    this.audit.record({
      severity: 'INFO',
      eventType: 'PRIVACY_EXPORT',
      actorUid: uid,
      actorRole: 'customer',
      ip,
      resource: `users/${uid}/export`,
      outcome: 'SUCCESS',
    });

    return {
      exportedAt: new Date().toISOString(),
      regulation: 'UU No. 27 Tahun 2022 (Pelindungan Data Pribadi)',
      profile: profileRecord
        ? {
            uid: profileRecord.uid,
            displayName: profileRecord.displayName,
            email: profileRecord.email,
            consentAcceptedAt: profileRecord.consentAcceptedAt,
            updatedAt: profileRecord.updatedAt,
            pii: decryptedProfilePii,
          }
        : null,
      orders,
    };
  }

  eraseUserPersonalData(uid: string, ip?: string): { erasedProfile: boolean; scrubbedOrders: number } {
    const erasedProfile = this.userPii.delete(uid);
    let scrubbedOrders = 0;
    const redactedEnvelope = encryptPiiRecord(
      { phone: '[ERASED]', address: '[ERASED]', postalCode: '00000' },
      this.config.piiMasterKey,
      `${uid}:erased`
    );

    for (const order of this.orders.values()) {
      if (order.userId === uid) {
        order.customerName = 'Pelanggan Dihapus';
        order.piiEnvelope = redactedEnvelope;
        order.encryptedContact = 'ERASED';
        order.encryptionIv = 'ERASED';
        scrubbedOrders += 1;
      }
    }

    this.audit.record({
      severity: 'INFO',
      eventType: 'PRIVACY_ERASE',
      actorUid: uid,
      actorRole: 'customer',
      ip,
      resource: `users/${uid}/private/pii`,
      outcome: 'SUCCESS',
      metadata: { erasedProfile, scrubbedOrders },
    });

    return { erasedProfile, scrubbedOrders };
  }

  getPaymentLedgerForAdmin(): PaymentLedgerEntry[] {
    return [...this.paymentLedger].reverse();
  }
}

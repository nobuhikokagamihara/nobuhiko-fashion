import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MapPin,
  MessageCircle,
  Package,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildSafeWhatsAppUrl,
  formatRupiah,
  ORDER_STATUS_META,
} from '../utils/cartAndOrder';
import { buildOrderTrackingStages } from '../utils/orderTracking';
import { TrackingStageIllustration } from './OrderTrackingIllustrations';

function formatDateId(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function OrderHistoryView() {
  const { orders, firebaseUser, updateOrderStatus, setActiveView } = useStore();
  const [searchTrack, setSearchTrack] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredOrders = orders.filter((o) => {
    const q = searchTrack.trim().toLowerCase();
    if (!q) return true;
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      o.trackingNumber.toLowerCase().includes(q) ||
      o.courierName.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    if (filteredOrders.length === 0) {
      setSelectedOrderId(null);
      return;
    }
    if (!selectedOrderId || !filteredOrders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(filteredOrders[0].id);
    }
  }, [filteredOrders, selectedOrderId]);

  const activeOrder =
    filteredOrders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || null;

  const handleCopyResi = (resi: string, orderId: string) => {
    navigator.clipboard?.writeText(resi).catch(() => {});
    setCopiedId(orderId);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Page Header & Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#A63F5B]">Pelacakan Paket &amp; Kabar WhatsApp</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#2D2226] tracking-tight">
            Riwayat &amp; Lacak Pesanan
          </h1>
          <p className="text-sm text-[#6E5D63]">
            Pantau setiap tahap perjalanan paket busana Anda lengkap dengan nomor resi dan kabar
            WhatsApp otomatis.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="w-4 h-4 text-[#6E5D63] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTrack}
            onChange={(e) => setSearchTrack(e.target.value)}
            placeholder="Cari nomor pesanan atau resi..."
            aria-label="Cari pesanan atau nomor resi"
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl text-[#2D2226] placeholder:text-[#9A888E] focus:outline-none focus:border-[#D86B86]"
          />
        </div>
      </div>

      {!firebaseUser && (
        <div className="bg-[#FDF2F4]/80 border border-[#EFE0E4] rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-[#6E5D63]">
            Masuk atau daftar akun pelanggan agar riwayat pesanan Anda selalu tersimpan rapi di
            semua perangkat.
          </p>
          <button
            type="button"
            onClick={() => setActiveView('profile')}
            className="px-4 py-2 text-xs font-semibold text-[#A63F5B] bg-white border border-[#E9C9D2] hover:bg-[#FDF2F4] rounded-xl transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            Masuk / Daftar
          </button>
        </div>
      )}

      {filteredOrders.length === 0 || !activeOrder ? (
        <div className="bg-white border border-[#EFE0E4] rounded-3xl p-12 text-center space-y-4">
          <Package className="w-8 h-8 text-[#D86B86] mx-auto" />
          <h2 className="font-display text-xl font-semibold text-[#2D2226]">
            Belum ada pesanan yang ditemukan
          </h2>
          <p className="text-sm text-[#6E5D63] max-w-md mx-auto">
            Pesanan yang Anda buat akan langsung tampil di sini lengkap dengan pelacakan kurir dan
            notifikasi WhatsApp.
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
          >
            Mulai Belanja
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Order Selector Strip when customer has multiple orders */}
          {filteredOrders.length > 1 && (
            <div
              role="tablist"
              aria-label="Pilih pesanan untuk dilacak"
              className="flex items-center gap-3 overflow-x-auto pb-1 scrollbar-thin-subtle"
            >
              {filteredOrders.map((order) => {
                const isSelected = order.id === activeOrder.id;
                const statusMeta = ORDER_STATUS_META[order.orderStatus];
                return (
                  <button
                    key={order.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`shrink-0 text-left px-4 py-3 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white border-[#F49EB8] shadow-sm'
                        : 'bg-white/70 border-[#EFE0E4] hover:border-[#E5C5CF] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isSelected ? 'bg-[#F49EB8]' : 'bg-[#D8CDD1]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-xs font-semibold text-[#2D2226]">
                        {order.orderNumber}
                      </span>
                      <span className="text-[11px] font-medium text-[#A63F5B]">
                        {statusMeta.shortLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8E7F84] mt-1 pl-4 tabular-nums">
                      {formatDateId(order.createdAt)} · {formatRupiah(order.totalAmount)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Order Tracking Showcase Card */}
          {(() => {
            const meta = ORDER_STATUS_META[activeOrder.orderStatus];
            const stages = buildOrderTrackingStages(activeOrder);

            return (
              <motion.article
                key={activeOrder.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="bg-white border border-[#EFE0E4] rounded-3xl overflow-hidden shadow-[0_8px_30px_rgba(45,34,38,0.03)]"
              >
                {/* Clean Top Order Meta Bar */}
                <div className="px-6 sm:px-8 py-4 sm:py-5 bg-[#FFFBF9] border-b border-[#F2E6EA] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[#6E5D63]">
                    <span className="font-mono font-semibold text-sm text-[#2D2226]">
                      {activeOrder.orderNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateId(activeOrder.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#D86B86]" aria-hidden="true" />
                      <span>{activeOrder.destinationCity}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-[#A63F5B]">{meta.label}</span>
                    {activeOrder.orderStatus === 'shipped' && (
                      <button
                        type="button"
                        onClick={() => void updateOrderStatus(activeOrder.id, 'delivered')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3E6B53] hover:bg-[#315743] rounded-xl transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Konfirmasi Diterima</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Main Split: Left Pure White Illustrated Vertical Timeline + Right Details & WhatsApp */}
                <div className="grid grid-cols-1 lg:grid-cols-12">
                  {/* Left 7 Columns: Signature Vertical Pastel Pink Illustrated Tracking Timeline */}
                  <div className="lg:col-span-7 bg-white px-5 sm:px-10 py-8 sm:py-10 flex items-center">
                    {activeOrder.orderStatus === 'cancelled' ? (
                      <div className="w-full py-10 text-center space-y-3">
                        <div className="w-12 h-12 rounded-full bg-[#FDF2F4] text-[#A63F5B] mx-auto flex items-center justify-center">
                          <XCircle className="w-6 h-6" aria-hidden="true" />
                        </div>
                        <h2 className="text-sm font-bold tracking-[0.06em] uppercase text-[#2D2226]">
                          PESANAN DIBATALKAN
                        </h2>
                        <p className="text-xs sm:text-sm text-[#9A8E92] max-w-sm mx-auto leading-relaxed">
                          Pesanan ini telah dibatalkan. Silakan hubungi tim Koharu Atelier lewat
                          Chat Penjual jika Anda membutuhkan bantuan lebih lanjut.
                        </p>
                      </div>
                    ) : (
                      <ol
                        aria-label="Tahapan pelacakan pesanan"
                        className="w-full max-w-[560px] mx-auto"
                      >
                        {stages.map((stage, index) => {
                          const isLast = index === stages.length - 1;
                          return (
                            <li
                              key={stage.id}
                              data-testid={`tracking-stage-${stage.id}`}
                              data-completed={stage.completed ? 'true' : 'false'}
                              className="relative flex items-start gap-3.5 sm:gap-6 pb-9 sm:pb-10 last:pb-0"
                            >
                              {/* Vertical Dashed Connector Segment (exact center-to-center math) */}
                              {!isLast && (
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute left-[17px] top-[56px] bottom-[-20px] border-l-2 border-dashed transition-colors duration-300 ${
                                    stage.connectorActive
                                      ? 'border-[#F49EB8]'
                                      : 'border-[#E6DCE0]'
                                  }`}
                                />
                              )}

                              {/* Step Circle Node */}
                              <div className="relative z-10 mt-5 shrink-0">
                                {stage.completed ? (
                                  <span
                                    aria-label={`Tahap ${stage.stepNumber} selesai`}
                                    className="w-9 h-9 rounded-full bg-[#F49EB8] text-white inline-flex items-center justify-center shadow-[0_4px_12px_rgba(244,158,184,0.45)]"
                                  >
                                    <Check className="w-4 h-4 stroke-[2.75]" aria-hidden="true" />
                                  </span>
                                ) : (
                                  <span
                                    aria-label={`Tahap ${stage.stepNumber}`}
                                    className="w-9 h-9 rounded-full bg-white border border-[#E4DADF] text-[#B8ACB1] text-sm font-medium inline-flex items-center justify-center tabular-nums"
                                  >
                                    {stage.stepNumber}
                                  </span>
                                )}
                              </div>

                              {/* Cute Pastel-Pink Outline Illustration */}
                              <div className="w-[84px] sm:w-[116px] h-20 shrink-0 flex items-center justify-center">
                                <TrackingStageIllustration
                                  stageId={stage.id}
                                  className="w-full h-full object-contain"
                                />
                              </div>

                              {/* Stage Typography Block */}
                              <div className="flex-1 min-w-0 pt-1">
                                <h2 className="font-sans text-[13px] sm:text-[15px] font-bold tracking-[0.05em] uppercase text-[#2D2226]">
                                  {stage.title}
                                </h2>
                                <p className="text-xs sm:text-[13px] text-[#9A8E92] leading-relaxed mt-1.5">
                                  {stage.description}
                                </p>
                                <p className="text-xs sm:text-[13px] font-semibold text-[#2D2226] mt-2">
                                  {stage.estimateLabel}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>

                  {/* Right 5 Columns: Tracking Resi, Items Summary, & Real-Time WhatsApp Log */}
                  <div className="lg:col-span-5 bg-[#FFFDFC] border-t lg:border-t-0 lg:border-l border-[#F2E6EA] p-6 sm:p-8 space-y-6">
                    {/* Courier Resi Box */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#2D2226] flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-[#A63F5B]" aria-hidden="true" />
                        <span>Nomor Resi · {activeOrder.courierName}</span>
                      </p>
                      {activeOrder.trackingNumber ? (
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white border border-[#EFE0E4] rounded-xl">
                          <div className="min-w-0">
                            <span className="font-mono text-sm font-semibold text-[#2D2226] block truncate">
                              {activeOrder.trackingNumber}
                            </span>
                            <span className="text-[11px] text-[#8E7F84]">
                              {activeOrder.courierService}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyResi(activeOrder.trackingNumber, activeOrder.id)
                            }
                            aria-label={`Salin nomor resi ${activeOrder.trackingNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#A63F5B] bg-[#FDF2F4] hover:bg-[#F8E5EA] rounded-lg transition-colors shrink-0 cursor-pointer"
                          >
                            {copiedId === activeOrder.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-[#8E7F84] bg-white border border-[#EFE0E4] rounded-xl px-3.5 py-3 leading-relaxed">
                          Resi otomatis tampil di sini saat paket diserahkan ke{' '}
                          {activeOrder.courierName}.
                        </p>
                      )}
                    </div>

                    {/* Purchased Items Summary */}
                    <div className="space-y-3 pt-4 border-t border-[#F2E6EA]">
                      <p className="text-xs font-semibold text-[#2D2226]">
                        Rincian Busana ({activeOrder.items.length})
                      </p>
                      <div className="space-y-3">
                        {activeOrder.items.map((item, i) => (
                          <div key={`${item.productId}-${i}`} className="flex items-center gap-3">
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-xl object-cover bg-[#FDF2F4] border border-[#EFE0E4] shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-xs sm:text-sm text-[#2D2226] truncate">
                                {item.name}
                              </p>
                              <p className="text-[11px] text-[#8E7F84] mt-0.5">
                                Ukuran {item.size} · {item.quantity} ×{' '}
                                {formatRupiah(item.unitPrice)}
                              </p>
                            </div>
                            <span className="font-mono text-xs sm:text-sm font-semibold text-[#2D2226] tabular-nums shrink-0">
                              {formatRupiah(item.unitPrice * item.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="pt-3 border-t border-[#F2E6EA] space-y-1.5 text-xs">
                        <div className="flex items-center justify-between text-[#6E5D63]">
                          <span>Pembayaran</span>
                          <span>
                            {activeOrder.paymentMethod === 'Kartu Kredit Terenkripsi'
                              ? 'Kartu Kredit / Debit'
                              : activeOrder.paymentMethod}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[#6E5D63]">
                          <span>Ongkir ({activeOrder.courierName})</span>
                          <span className="font-mono tabular-nums text-[#2D2226]">
                            {activeOrder.shippingCost === 0
                              ? 'GRATIS'
                              : formatRupiah(activeOrder.shippingCost)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1.5 text-sm font-semibold text-[#2D2226]">
                          <span>Total Transaksi</span>
                          <span className="font-mono text-[#A63F5B] tabular-nums">
                            {formatRupiah(activeOrder.totalAmount)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Real-Time WhatsApp Notifications Log */}
                    <div className="space-y-2.5 pt-4 border-t border-[#F2E6EA]">
                      <p className="text-xs font-semibold text-[#3E6B53] flex items-center gap-1.5">
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          Kabar WhatsApp Otomatis ({activeOrder.whatsappLogs.length})
                        </span>
                      </p>
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1 scrollbar-thin-subtle">
                        {activeOrder.whatsappLogs.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-xl bg-[#E9F0EB]/55 border border-[#D4E4D7] space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-[#3E6B53]">
                              <span className="font-medium">{log.recipientMasked}</span>
                              <span>{formatDateId(log.sentAt)}</span>
                            </div>
                            <p className="text-xs text-[#2D2226] leading-relaxed">{log.message}</p>
                            <a
                              href={buildSafeWhatsAppUrl(
                                activeOrder.decryptedPreview?.phone || '',
                                log.message
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3E6B53] hover:underline"
                            >
                              <span>Buka di WhatsApp</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.article>
            );
          })()}
        </div>
      )}
    </div>
  );
}

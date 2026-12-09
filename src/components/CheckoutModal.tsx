import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { INDONESIAN_CITIES } from '../data/seedCatalog';
import type { Order, PaymentMethod } from '../types/store';
import {
  buildSafeWhatsAppUrl,
  calculateCartSummary,
  formatRupiah,
} from '../utils/cartAndOrder';
import { calculateShippingRates } from '../utils/shipping';

const PAYMENT_OPTIONS: {
  id: PaymentMethod;
  label: string;
  subtitle: string;
  icon: 'qris' | 'bank' | 'card';
}[] = [
  {
    id: 'QRIS',
    label: 'QRIS',
    subtitle: 'Bayar instan via GoPay, OVO, Dana, ShopeePay, BCA Mobile',
    icon: 'qris',
  },
  {
    id: 'Virtual Account BCA',
    label: 'Virtual Account BCA',
    subtitle: 'Verifikasi otomatis 24 jam tanpa unggah bukti transfer',
    icon: 'bank',
  },
  {
    id: 'Virtual Account Mandiri',
    label: 'Virtual Account Mandiri',
    subtitle: 'Transfer aman melalui Livin’ by Mandiri',
    icon: 'bank',
  },
  {
    id: 'Kartu Kredit Terenkripsi',
    label: 'Kartu Kredit / Debit',
    subtitle: 'Pembayaran aman menggunakan kartu Visa atau Mastercard',
    icon: 'card',
  },
];

function getPaymentDisplayLabel(method: PaymentMethod): string {
  return PAYMENT_OPTIONS.find((opt) => opt.id === method)?.label || method;
}

export function CheckoutModal() {
  const {
    cart,
    claimedVouchers,
    activeVoucherCode,
    setActiveVoucherCode,
    firebaseUser,
    profile,
    isCheckoutOpen,
    setIsCheckoutOpen,
    selectedCourierFromCalc,
    placeOrder,
    setActiveView,
  } = useStore();

  const [customerName, setCustomerName] = useState(firebaseUser ? profile.displayName : '');
  const [phone, setPhone] = useState(profile.pii.whatsapp);
  const [cityId, setCityId] = useState(selectedCourierFromCalc?.cityId || profile.pii.cityId || 'jakarta-selatan');
  const [address, setAddress] = useState(profile.pii.address);
  const [postalCode, setPostalCode] = useState(profile.pii.postalCode);
  const [voucherInput, setVoucherInput] = useState(activeVoucherCode);
  const [appliedVoucher, setAppliedVoucher] = useState(activeVoucherCode);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('QRIS');
  const [selectedRateId, setSelectedRateId] = useState<string>('');
  const [cardLastFour, setCardLastFour] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  const summary = useMemo(() => calculateCartSummary(cart, appliedVoucher), [cart, appliedVoucher]);
  const rates = useMemo(
    () => calculateShippingRates(cityId, Math.max(200, summary.totalWeightGrams), summary.subtotal),
    [cityId, summary.totalWeightGrams, summary.subtotal]
  );

  useEffect(() => {
    if (isCheckoutOpen && !completedOrder) {
      setCustomerName(firebaseUser ? profile.displayName : '');
      setPhone(profile.pii.whatsapp);
      setAddress(profile.pii.address);
      setPostalCode(profile.pii.postalCode);
      if (selectedCourierFromCalc?.cityId) {
        setCityId(selectedCourierFromCalc.cityId);
      }
      if (activeVoucherCode) {
        setVoucherInput(activeVoucherCode);
        setAppliedVoucher(activeVoucherCode);
      }
    }
  }, [
    isCheckoutOpen,
    completedOrder,
    firebaseUser,
    profile,
    selectedCourierFromCalc,
    activeVoucherCode,
  ]);

  useEffect(() => {
    if (rates.length === 0) return;
    const preselected = selectedCourierFromCalc?.rateId;
    if (preselected && rates.some((r) => r.id === preselected)) {
      setSelectedRateId(preselected);
    } else if (!rates.some((r) => r.id === selectedRateId)) {
      setSelectedRateId(rates[0].id);
    }
  }, [rates, selectedCourierFromCalc, selectedRateId]);

  const activeRate = rates.find((r) => r.id === selectedRateId) || rates[0];
  const grandTotal = summary.netSubtotal + (activeRate?.cost || 0);

  const handleApplyVoucher = (explicitCode?: string) => {
    const code = (explicitCode ?? voucherInput).trim().toUpperCase();
    setVoucherInput(code);
    const testSummary = calculateCartSummary(cart, code);
    if (testSummary.appliedVoucherLabel) {
      setAppliedVoucher(code);
      setActiveVoucherCode(code);
      setErrorMsg(null);
    } else {
      setAppliedVoucher('');
      setErrorMsg(
        'Kode promo tidak valid atau belum mencapai minimum belanja (coba: SAKURA10, KOHARU15, HANAMI20).'
      );
    }
  };

  const handleClose = () => {
    setIsCheckoutOpen(false);
    setCompletedOrder(null);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (cart.length === 0) {
      setErrorMsg('Keranjang belanja Anda kosong.');
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Mohon masukkan nama penerima lengkap.');
      return;
    }
    const cleanDigits = phone.replace(/\D/g, '');
    if (cleanDigits.length < 9 || cleanDigits.length > 15) {
      setErrorMsg('Mohon masukkan nomor WhatsApp Indonesia yang valid (contoh: 081234567890).');
      return;
    }
    if (address.trim().length < 8) {
      setErrorMsg('Mohon lengkapi alamat pengiriman Anda.');
      return;
    }
    const cleanPostal = (postalCode.trim() || '40135').replace(/\D/g, '');
    if (!/^\d{5}$/.test(cleanPostal)) {
      setErrorMsg('Kode pos harus terdiri dari 5 digit angka.');
      return;
    }
    if (paymentMethod === 'Kartu Kredit Terenkripsi' && cardLastFour.replace(/\D/g, '').length < 4) {
      setErrorMsg('Mohon masukkan 4 digit terakhir kartu Anda untuk konfirmasi.');
      return;
    }

    setSubmitting(true);
    try {
      const order = await placeOrder({
        customerName: customerName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        postalCode: cleanPostal,
        cityId,
        shippingRate: activeRate,
        paymentMethod,
        voucherCode: appliedVoucher,
      });
      setCompletedOrder(order);
    } catch (err) {
      const msg =
        err instanceof Error && err.message && !err.message.includes('{')
          ? err.message
          : 'Gagal memproses pesanan. Mohon periksa koneksi dan coba kembali.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isCheckoutOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-heading"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="absolute inset-0 bg-[#2D2226]/50 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#FFFBF9] border border-[#EFE0E4] rounded-2xl shadow-2xl"
          >
            <div className="sticky top-0 z-10 px-6 py-4 bg-[#FFFBF9]/95 backdrop-blur-md border-b border-[#EFE0E4] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-[#3E6B53]" aria-hidden="true" />
                <h2 id="checkout-heading" className="font-display text-xl font-semibold text-[#2D2226]">
                  {completedOrder ? 'Pesanan Berhasil Dikonfirmasi' : 'Pembayaran Aman'}
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Tutup jendela checkout"
                className="p-2 rounded-xl text-[#6E5D63] hover:bg-[#FDF2F4] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {completedOrder ? (
              <div className="p-6 sm:p-10 space-y-8">
                <div className="text-center max-w-lg mx-auto space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-[#E9F0EB] text-[#3E6B53] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <p className="font-mono text-xs text-[#A63F5B] font-medium">
                    Nomor Pesanan: {completedOrder.orderNumber}
                  </p>
                  <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#2D2226]">
                    Terima kasih, {completedOrder.customerName}
                  </h3>
                  <p className="text-sm text-[#6E5D63] leading-relaxed">
                    Pembayaran via{' '}
                    <strong>{getPaymentDisplayLabel(completedOrder.paymentMethod)}</strong> telah
                    diterima. Data pengiriman Anda tersimpan aman dan pesan konfirmasi telah dikirim
                    ke WhatsApp Anda.
                  </p>
                </div>

                {/* WhatsApp notification preview */}
                {completedOrder.whatsappLogs[0] && (
                  <div className="bg-[#E9F0EB]/60 border border-[#C6DBC9] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#3E6B53] font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        Pesan WhatsApp Otomatis Terkirim ke{' '}
                        {completedOrder.whatsappLogs[0].recipientMasked}
                      </span>
                      <span className="font-medium">Terkirim</span>
                    </div>
                    <p className="text-sm text-[#2D2226] leading-relaxed bg-white/80 rounded-xl p-3.5 border border-[#D8E7DA]">
                      {completedOrder.whatsappLogs[0].message}
                    </p>
                    <a
                      href={buildSafeWhatsAppUrl(
                        completedOrder.decryptedPreview?.phone || '',
                        completedOrder.whatsappLogs[0].message
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3E6B53] hover:underline"
                    >
                      <span>Buka pesan di WhatsApp</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-b border-[#EFE0E4] py-5 text-sm">
                  <div>
                    <p className="text-xs text-[#6E5D63]">Ekspedisi</p>
                    <p className="font-medium text-[#2D2226] mt-0.5">{completedOrder.courierService}</p>
                    <p className="text-xs text-[#6E5D63]">{completedOrder.destinationCity}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[#6E5D63]">Total Dibayar</p>
                    <p className="font-mono font-semibold text-[#A63F5B] mt-0.5 tabular-nums">
                      {formatRupiah(completedOrder.totalAmount)}
                    </p>
                    <p className="text-xs text-[#3E6B53]">Pembayaran diterima</p>
                  </div>
                  <div>
                    <p className="text-xs text-[#6E5D63]">Status Pesanan</p>
                    <p className="font-medium text-[#2D2226] mt-0.5">Sedang Disiapkan</p>
                    <p className="text-xs text-[#6E5D63]">Privasi data terlindungi</p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      setActiveView('orders');
                    }}
                    className="px-6 py-3 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                  >
                    Lacak di Riwayat Pesanan
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-6 py-3 text-sm font-medium text-[#2D2226] bg-white border border-[#EFE0E4] hover:bg-[#FDF2F4] rounded-xl transition-colors cursor-pointer"
                  >
                    Kembali ke Etalase
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Left Column: Customer Address, Auto Shipping & Payment */}
                <div className="lg:col-span-7 space-y-6">
                  {errorMsg && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-[#FDF2F4] border border-[#D86B86] text-xs font-medium text-[#A63F5B]"
                    >
                      {errorMsg}
                    </div>
                  )}

                  {/* Step 1: Recipient Info */}
                  <section className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-[#2D2226]">
                        1. Data Penerima &amp; Pengiriman
                      </h3>
                      <p className="text-xs text-[#6E5D63] mt-0.5">
                        Status pesanan dan nomor resi dikirim otomatis ke WhatsApp Anda.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="co-name" className="block text-xs font-semibold text-[#2D2226]">
                          Nama Penerima
                        </label>
                        <input
                          id="co-name"
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Nama lengkap"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="co-phone" className="block text-xs font-semibold text-[#2D2226]">
                          Nomor WhatsApp
                        </label>
                        <input
                          id="co-phone"
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="081234567890"
                          className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2 space-y-1.5">
                        <label htmlFor="co-city" className="block text-xs font-semibold text-[#2D2226]">
                          Kota / Kabupaten Tujuan
                        </label>
                        <select
                          id="co-city"
                          value={cityId}
                          onChange={(e) => setCityId(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        >
                          {INDONESIAN_CITIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}, {c.province}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="co-postal" className="block text-xs font-semibold text-[#2D2226]">
                          Kode Pos
                        </label>
                        <input
                          id="co-postal"
                          type="text"
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                          placeholder="12730"
                          className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="co-address" className="block text-xs font-semibold text-[#2D2226]">
                        Alamat Lengkap
                      </label>
                      <textarea
                        id="co-address"
                        rows={2}
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Nama jalan, nomor rumah, RT/RW, patokan"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                      />
                    </div>
                  </section>

                  {/* Step 2: Automatic Courier Selection */}
                  <section className="space-y-3 pt-2 border-t border-[#EFE0E4]">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-semibold text-[#2D2226]">
                        2. Pilih Ekspedisi (Ongkir Otomatis)
                      </h3>
                      <span className="text-xs text-[#6E5D63] font-mono tabular-nums">
                        {summary.totalWeightGrams}g ({activeRate?.chargeableKg || 1} kg)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {rates.slice(0, 6).map((rate) => {
                        const selected = activeRate?.id === rate.id;
                        return (
                          <button
                            key={rate.id}
                            type="button"
                            onClick={() => setSelectedRateId(rate.id)}
                            className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#FDF2F4] border-[#A63F5B]'
                                : 'bg-white border-[#EFE0E4] hover:border-[#D86B86]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[#2D2226]">
                                {rate.courierName}
                              </span>
                              <span className="font-mono text-xs font-semibold tabular-nums text-[#A63F5B]">
                                {rate.cost === 0 ? 'GRATIS' : formatRupiah(rate.cost)}
                              </span>
                            </div>
                            <p className="text-xs text-[#6E5D63] mt-0.5 truncate">
                              {rate.service} · {rate.etd}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Step 3: Secure Payment Method */}
                  <section className="space-y-3 pt-2 border-t border-[#EFE0E4]">
                    <h3 className="font-display text-lg font-semibold text-[#2D2226]">
                      3. Metode Pembayaran Online Aman
                    </h3>

                    <div className="space-y-2">
                      {PAYMENT_OPTIONS.map((opt) => {
                        const selected = paymentMethod === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPaymentMethod(opt.id)}
                            className={`w-full text-left p-3.5 rounded-xl border flex items-center gap-3.5 transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#FDF2F4] border-[#A63F5B]'
                                : 'bg-white border-[#EFE0E4] hover:border-[#D86B86]'
                            }`}
                          >
                            <div className="w-9 h-9 rounded-lg bg-white border border-[#EFE0E4] flex items-center justify-center text-[#A63F5B] shrink-0">
                              {opt.icon === 'qris' ? (
                                <QrCode className="w-4 h-4" />
                              ) : opt.icon === 'card' ? (
                                <CreditCard className="w-4 h-4" />
                              ) : (
                                <ShieldCheck className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#2D2226]">{opt.label}</p>
                              <p className="text-xs text-[#6E5D63]">{opt.subtitle}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {paymentMethod === 'Kartu Kredit Terenkripsi' && (
                      <div className="p-4 rounded-xl bg-white border border-[#EFE0E4] space-y-2">
                        <label htmlFor="card-last4" className="block text-xs font-semibold text-[#2D2226]">
                          4 Digit Terakhir Kartu (Nomor lengkap tidak disimpan)
                        </label>
                        <input
                          id="card-last4"
                          type="text"
                          maxLength={4}
                          value={cardLastFour}
                          onChange={(e) => setCardLastFour(e.target.value.replace(/\D/g, ''))}
                          placeholder="4242"
                          className="w-36 px-3.5 py-2 text-sm font-mono bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        />
                      </div>
                    )}
                  </section>
                </div>

                {/* Right Column: Order Summary & Submit */}
                <div className="lg:col-span-5">
                  <div className="bg-white border border-[#EFE0E4] rounded-2xl p-6 space-y-5 sticky top-20">
                    <h3 className="font-display text-lg font-semibold text-[#2D2226]">
                      Ringkasan Pesanan
                    </h3>

                    <div className="space-y-3 max-h-52 overflow-y-auto pr-1">
                      {cart.map((item) => (
                        <div key={`${item.productId}-${item.size}`} className="flex items-center gap-3 text-sm">
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-cover bg-[#FDF2F4] shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="font-medium text-[#2D2226] truncate">{item.name}</p>
                            <p className="text-xs text-[#6E5D63]">
                              Ukuran {item.size} × {item.quantity}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#2D2226] tabular-nums">
                            {formatRupiah(item.price * item.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Promo voucher */}
                    <div className="pt-3 border-t border-[#F4E6EA] space-y-2.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={voucherInput}
                          onChange={(e) => setVoucherInput(e.target.value)}
                          placeholder="Kode promo (SAKURA10)"
                          aria-label="Masukkan kode promo"
                          className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyVoucher()}
                          className="px-3.5 py-2 text-xs font-medium text-[#A63F5B] bg-[#FDF2F4] hover:bg-[#F8E5EA] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Pakai
                        </button>
                      </div>

                      {claimedVouchers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#6E5D63]">Voucher diklaim:</span>
                          {claimedVouchers.map((code) => {
                            const isCurrent = appliedVoucher === code;
                            return (
                              <button
                                key={code}
                                type="button"
                                onClick={() => handleApplyVoucher(code)}
                                className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                                  isCurrent
                                    ? 'bg-[#A63F5B] text-white border-[#A63F5B]'
                                    : 'bg-[#FFFBF9] text-[#A63F5B] border-[#E9C9D2] hover:bg-[#FDF2F4]'
                                }`}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#F4E6EA] space-y-2 text-sm">
                      <div className="flex justify-between text-[#6E5D63]">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatRupiah(summary.subtotal)}</span>
                      </div>
                      {summary.discountAmount > 0 && (
                        <div className="flex justify-between text-[#3E6B53]">
                          <span>{summary.appliedVoucherLabel}</span>
                          <span className="font-mono tabular-nums">
                            -{formatRupiah(summary.discountAmount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-[#6E5D63]">
                        <span className="inline-flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{activeRate?.courierName || 'Ongkir'}</span>
                        </span>
                        <span className="font-mono tabular-nums">
                          {activeRate?.cost === 0 ? 'GRATIS' : formatRupiah(activeRate?.cost || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-3 border-t border-[#EFE0E4] text-base font-semibold text-[#2D2226]">
                        <span>Total Bayar</span>
                        <span className="font-mono text-[#A63F5B] tabular-nums">
                          {formatRupiah(grandTotal)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || cart.length === 0}
                      className="w-full py-3.5 px-5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                    >
                      {submitting ? 'Memproses Pesanan...' : `Bayar Aman · ${formatRupiah(grandTotal)}`}
                    </button>

                    <p className="text-[11px] text-[#6E5D63] leading-relaxed flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#3E6B53] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Alamat, nomor WhatsApp, dan pembayaran Anda terjaga keamanannya. Kabar
                        pengiriman langsung dikirim ke WhatsApp Anda.
                      </span>
                    </p>
                  </div>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

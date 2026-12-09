import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { calculateCartSummary, formatRupiah } from '../utils/cartAndOrder';
import { calculateChargeableKg, FREE_SHIPPING_THRESHOLD } from '../utils/shipping';
import { getSakuraVoucherByCode } from '../utils/vouchers';

export function CartDrawer() {
  const {
    cart,
    activeVoucherCode,
    isCartOpen,
    setIsCartOpen,
    setIsCheckoutOpen,
    updateCartQuantity,
    removeFromCart,
    setActiveView,
  } = useStore();

  const summary = calculateCartSummary(cart, activeVoucherCode);
  const activeOffer = activeVoucherCode ? getSakuraVoucherByCode(activeVoucherCode) : undefined;
  const chargeableKg = calculateChargeableKg(summary.totalWeightGrams);
  const remainingForFreeShip = Math.max(0, FREE_SHIPPING_THRESHOLD - summary.subtotal);
  const freeShipProgress = Math.min(100, Math.round((summary.subtotal / FREE_SHIPPING_THRESHOLD) * 100));

  return (
    <AnimatePresence>
      {isCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keranjang Belanja"
          className="fixed inset-0 z-50 flex justify-end"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setIsCartOpen(false)}
            className="absolute inset-0 bg-[#2D2226]/40 backdrop-blur-xs"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-md bg-[#FFFBF9] h-full shadow-2xl border-l border-[#EFE0E4] flex flex-col"
          >
            <div className="px-6 py-5 border-b border-[#EFE0E4] flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2D2226]">
                  Keranjang Belanja
                </h2>
                <p className="text-xs text-[#6E5D63] mt-0.5 tabular-nums">
                  {summary.totalItems} item · Estimasi berat {summary.totalWeightGrams}g ({chargeableKg} kg)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                aria-label="Tutup keranjang belanja"
                className="p-2 rounded-xl text-[#6E5D63] hover:text-[#2D2226] hover:bg-[#FDF2F4] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length > 0 && (
              <div className="px-6 py-3.5 bg-[#FDF2F4] border-b border-[#EFE0E4] space-y-2">
                <p className="text-xs text-[#2D2226]">
                  {remainingForFreeShip === 0 ? (
                    <span className="font-medium text-[#3E6B53]">
                      Selamat! Pesanan Anda berhak gratis ongkir Reguler Pulau Jawa.
                    </span>
                  ) : (
                    <span>
                      Tambah <strong className="font-mono tabular-nums">{formatRupiah(remainingForFreeShip)}</strong> lagi
                      untuk gratis ongkir Reguler Pulau Jawa.
                    </span>
                  )}
                </p>
                <div className="h-1.5 w-full bg-white rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#D86B86] transition-transform duration-300 origin-left"
                    style={{ transform: `scaleX(${freeShipProgress / 100})` }}
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {cart.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <div className="w-14 h-14 rounded-2xl bg-[#FDF2F4] flex items-center justify-center text-[#D86B86] mb-4">
                    <ShoppingBag className="w-6 h-6" />
                  </div>
                  <p className="font-display text-lg font-medium text-[#2D2226]">
                    Keranjang masih kosong
                  </p>
                  <p className="text-sm text-[#6E5D63] mt-1 mb-6 max-w-xs">
                    Pilih busana pastel favorit Anda dari koleksi musim semi Koharu Atelier.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCartOpen(false);
                      setActiveView('catalog');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                  >
                    Lihat Koleksi
                  </button>
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={`${item.productId}-${item.size}`}
                    className="flex gap-4 pb-4 border-b border-[#F4E6EA] last:border-0"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="w-20 h-20 rounded-xl object-cover bg-[#FDF2F4] border border-[#EFE0E4] shrink-0"
                    />
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-medium text-sm text-[#2D2226] truncate">
                            {item.name}
                          </h3>
                          <p className="text-xs text-[#6E5D63] mt-0.5">
                            Ukuran {item.size} · {item.colorName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.productId, item.size)}
                          aria-label={`Hapus ${item.name} ukuran ${item.size}`}
                          className="p-1.5 text-[#9A888E] hover:text-[#A63F5B] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between mt-3">
                        <div className="inline-flex items-center border border-[#EFE0E4] rounded-lg bg-white">
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.productId, item.size, -1)}
                            aria-label={`Kurangi jumlah ${item.name}`}
                            className="p-1.5 text-[#2D2226] hover:bg-[#FDF2F4] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.productId, item.size, 1)}
                            aria-label={`Tambah jumlah ${item.name}`}
                            className="p-1.5 text-[#2D2226] hover:bg-[#FDF2F4] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="font-mono text-sm font-semibold text-[#2D2226] tabular-nums">
                          {formatRupiah(item.price * item.quantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-6 border-t border-[#EFE0E4] bg-white space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#6E5D63]">Subtotal Produk</span>
                    <span className="font-mono font-semibold text-[#2D2226] tabular-nums">
                      {formatRupiah(summary.subtotal)}
                    </span>
                  </div>
                  {summary.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-xs font-medium text-[#3E6B53]">
                      <span>
                        Voucher {activeVoucherCode} · {summary.appliedVoucherLabel}
                      </span>
                      <span className="font-mono tabular-nums">
                        -{formatRupiah(summary.discountAmount)}
                      </span>
                    </div>
                  )}
                  {activeOffer && summary.discountAmount === 0 && (
                    <p className="text-xs text-[#A63F5B]">
                      Voucher <span className="font-mono font-semibold">{activeOffer.code}</span>{' '}
                      tersimpan — tambah{' '}
                      <span className="font-mono tabular-nums">
                        {formatRupiah(Math.max(0, activeOffer.minSubtotal - summary.subtotal))}
                      </span>{' '}
                      lagi untuk potongan {activeOffer.percent}%.
                    </p>
                  )}
                  {summary.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-sm pt-1.5 border-t border-[#F4E6EA]">
                      <span className="font-medium text-[#2D2226]">Estimasi Setelah Voucher</span>
                      <span className="font-mono font-semibold text-[#A63F5B] tabular-nums">
                        {formatRupiah(summary.netSubtotal)}
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-[#6E5D63]">
                    Ongkos kirim dihitung otomatis berdasarkan ekspedisi &amp; kota tujuan saat checkout.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsCartOpen(false);
                    setIsCheckoutOpen(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                >
                  <span>Lanjut ke Pembayaran</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

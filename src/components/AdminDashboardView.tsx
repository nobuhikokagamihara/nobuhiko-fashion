import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  MessageCircle,
  Package,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { SEED_PRODUCTS } from '../data/seedCatalog';
import type { OrderStatus, Product, ProductCategory, SeasonalCollection } from '../types/store';
import {
  formatRupiah,
  NEXT_ORDER_STATUS,
  ORDER_STATUS_META,
} from '../utils/cartAndOrder';
import { SEASONAL_COLLECTIONS } from '../utils/catalogFilter';

type AdminTab = 'orders' | 'products' | 'chat';

const CATEGORIES: ProductCategory[] = ['Outerwear', 'Atasan', 'Bawahan', 'Dress', 'Setelan'];

const IMAGE_PRESETS = SEED_PRODUCTS.map((p) => ({ label: p.name, url: p.imageUrl }));

const EMPTY_PRODUCT_FORM = {
  name: '',
  slug: '',
  category: 'Atasan' as ProductCategory,
  seasonalCollection: 'Sakura Spring' as SeasonalCollection,
  price: 295000,
  stock: 12,
  weightGrams: 320,
  fabric: 'Katun Linen Organik',
  description:
    'Busana lokal minimalis bergaya Jepang pastel dengan jahitan halus dan bahan bernapas nyaman dipakai seharian.',
  imageUrl: IMAGE_PRESETS[0].url,
  sizesText: 'S, M, L',
  colorName: 'Sakura Blush',
  colorHex: '#F2C6D0',
  featured: true,
};

export function AdminDashboardView() {
  const {
    products,
    orders,
    chatThreads,
    saveProduct,
    deleteProduct,
    updateOrderStatus,
    refundOrder,
    sendChatMessage,
  } = useStore();

  const [tab, setTab] = useState<AdminTab>('orders');
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [isProductFormOpen, setIsProductFormOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [formState, setFormState] = useState(EMPTY_PRODUCT_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [activeThreadId, setActiveThreadId] = useState<string>(chatThreads[0]?.id || '');
  const [sellerReply, setSellerReply] = useState('');

  const kpis = useMemo(() => {
    const validOrders = orders.filter((o) => o.orderStatus !== 'cancelled');
    const revenue = validOrders.reduce((acc, o) => acc + o.totalAmount, 0);
    const pendingShip = orders.filter(
      (o) => o.orderStatus === 'paid' || o.orderStatus === 'processing'
    ).length;
    const unreadChats = chatThreads.filter((t) => t.unreadByAdmin).length;
    return {
      revenue,
      orderCount: orders.length,
      productCount: products.length,
      pendingShip,
      unreadChats,
    };
  }, [orders, products.length, chatThreads]);

  const activeThread = chatThreads.find((t) => t.id === activeThreadId) || chatThreads[0];

  const openNewProduct = () => {
    setEditingProductId(null);
    setFormState(EMPTY_PRODUCT_FORM);
    setFormError(null);
    setIsProductFormOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setFormState({
      name: p.name,
      slug: p.slug,
      category: p.category,
      seasonalCollection: p.seasonalCollection || 'Sakura Spring',
      price: p.price,
      stock: p.stock,
      weightGrams: p.weightGrams,
      fabric: p.fabric,
      description: p.description,
      imageUrl: p.imageUrl,
      sizesText: p.sizes.join(', '),
      colorName: p.colorName,
      colorHex: p.colorHex,
      featured: p.featured,
    });
    setFormError(null);
    setIsProductFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (formState.name.trim().length < 2) {
      setFormError('Nama produk minimal 2 karakter.');
      return;
    }
    if (formState.price < 1000) {
      setFormError('Harga produk minimal Rp 1.000.');
      return;
    }
    const sizes = formState.sizesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    await saveProduct(
      {
        name: formState.name,
        slug:
          formState.slug.trim() ||
          formState.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, ''),
        category: formState.category,
        seasonalCollection: formState.seasonalCollection,
        price: Number(formState.price),
        stock: Number(formState.stock),
        weightGrams: Number(formState.weightGrams),
        fabric: formState.fabric,
        description: formState.description,
        imageUrl: formState.imageUrl,
        sizes: sizes.length ? sizes : ['S', 'M', 'L'],
        colorName: formState.colorName,
        colorHex: /^#[0-9A-Fa-f]{6}$/.test(formState.colorHex) ? formState.colorHex : '#F2C6D0',
        featured: formState.featured,
      },
      editingProductId || undefined
    );
    setIsProductFormOpen(false);
  };

  const handleSellerSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellerReply.trim() || !activeThread) return;
    await sendChatMessage(sellerReply, true, activeThread.id);
    setSellerReply('');
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#A63F5B]">Ruang Pemilik Toko</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#2D2226] tracking-tight">
            Pengelola Toko Koharu
          </h1>
          <p className="text-sm text-[#6E5D63]">
            Kelola katalog produk, proses pesanan dengan kabar WhatsApp otomatis, serta balas pesan
            pelanggan.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewProduct}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors whitespace-nowrap self-start md:self-auto cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Tambah Produk Baru</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EFE0E4] rounded-2xl p-5">
          <p className="text-xs text-[#6E5D63]">Total Pendapatan</p>
          <p className="font-mono text-xl sm:text-2xl font-semibold text-[#2D2226] mt-1.5 tabular-nums">
            {formatRupiah(kpis.revenue)}
          </p>
        </div>
        <div className="bg-white border border-[#EFE0E4] rounded-2xl p-5">
          <p className="text-xs text-[#6E5D63]">Total Pesanan</p>
          <p className="font-mono text-xl sm:text-2xl font-semibold text-[#2D2226] mt-1.5 tabular-nums">
            {kpis.orderCount}{' '}
            <span className="text-xs font-sans font-normal text-[#A63F5B]">
              ({kpis.pendingShip} perlu dikemas)
            </span>
          </p>
        </div>
        <div className="bg-white border border-[#EFE0E4] rounded-2xl p-5">
          <p className="text-xs text-[#6E5D63]">Katalog Produk Aktif</p>
          <p className="font-mono text-xl sm:text-2xl font-semibold text-[#2D2226] mt-1.5 tabular-nums">
            {kpis.productCount}
          </p>
        </div>
        <div className="bg-white border border-[#EFE0E4] rounded-2xl p-5">
          <p className="text-xs text-[#6E5D63]">Pesan Pelanggan Baru</p>
          <p className="font-mono text-xl sm:text-2xl font-semibold text-[#2D2226] mt-1.5 tabular-nums">
            {kpis.unreadChats}
          </p>
        </div>
      </div>

      {/* Workspace Tabs */}
      <div role="tablist" aria-label="Menu pengelola toko" className="flex items-center gap-2 border-b border-[#EFE0E4]">
        {[
          { id: 'orders' as AdminTab, label: `Kelola Pesanan (${orders.length})`, icon: Truck },
          { id: 'products' as AdminTab, label: `Kelola Produk (${products.length})`, icon: ShoppingBag },
          { id: 'chat' as AdminTab, label: `Pesan Pelanggan (${chatThreads.length})`, icon: MessageCircle },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#A63F5B] text-[#A63F5B]'
                  : 'border-transparent text-[#6E5D63] hover:text-[#2D2226]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Orders Management */}
      {tab === 'orders' && (
        <div className="bg-white border border-[#EFE0E4] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FDF2F4]/70 border-b border-[#EFE0E4] text-xs font-semibold text-[#6E5D63]">
                  <th className="py-3.5 px-5">Pesanan &amp; Pelanggan</th>
                  <th className="py-3.5 px-4">Kurir &amp; Resi</th>
                  <th className="py-3.5 px-4 text-right">Total</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Perbarui &amp; Kirim WA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4E6EA] text-sm">
                {orders.map((order) => {
                  const nextStatus = NEXT_ORDER_STATUS[order.orderStatus];
                  const draftTracking = trackingDrafts[order.id] ?? order.trackingNumber;
                  return (
                    <tr key={order.id} className="hover:bg-[#FFFBF9]">
                      <td className="py-4 px-5">
                        <p className="font-mono font-semibold text-[#2D2226]">{order.orderNumber}</p>
                        <p className="text-xs text-[#6E5D63] mt-0.5">
                          {order.customerName} · {order.items.length} produk
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <p className="text-xs font-medium text-[#2D2226]">{order.courierService}</p>
                        <input
                          type="text"
                          value={draftTracking}
                          onChange={(e) =>
                            setTrackingDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          placeholder="Isi resi atau otomatis"
                          aria-label={`Nomor resi untuk ${order.orderNumber}`}
                          className="mt-1.5 w-52 px-2.5 py-1 text-xs font-mono bg-[#FFFBF9] border border-[#EFE0E4] rounded-lg focus:outline-none focus:border-[#A63F5B]"
                        />
                      </td>
                      <td className="py-4 px-4 text-right font-mono font-semibold text-[#2D2226] tabular-nums whitespace-nowrap">
                        {formatRupiah(order.totalAmount)}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p className="text-xs font-semibold text-[#A63F5B]">
                          {ORDER_STATUS_META[order.orderStatus].shortLabel}
                        </p>
                        <p className="text-[11px] text-[#3E6B53]">
                          {order.whatsappLogs.length} notif WA terkirim
                        </p>
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {nextStatus ? (
                            <button
                              type="button"
                              onClick={() =>
                                void updateOrderStatus(order.id, nextStatus, draftTracking)
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                Ke {ORDER_STATUS_META[nextStatus as OrderStatus].shortLabel} + WA
                              </span>
                            </button>
                          ) : (
                            <span className="text-xs font-medium text-[#3E6B53]">Selesai</span>
                          )}
                          {order.paymentStatus === 'terverifikasi' &&
                            (order.orderStatus === 'paid' || order.orderStatus === 'processing') && (
                              <button
                                type="button"
                                onClick={() =>
                                  void refundOrder(order.id, 'Refund disetujui pemilik toko')
                                }
                                className="px-2.5 py-2 text-xs font-medium text-[#A63F5B] bg-[#FDF2F4] hover:bg-[#F8E5EA] rounded-xl transition-colors cursor-pointer"
                              >
                                Refund
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Products Management */}
      {tab === 'products' && (
        <div className="bg-white border border-[#EFE0E4] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FDF2F4]/70 border-b border-[#EFE0E4] text-xs font-semibold text-[#6E5D63]">
                  <th className="py-3.5 px-5">Produk</th>
                  <th className="py-3.5 px-4">Kategori</th>
                  <th className="py-3.5 px-4 text-right">Harga</th>
                  <th className="py-3.5 px-4 text-right">Stok</th>
                  <th className="py-3.5 px-4 text-right">Berat</th>
                  <th className="py-3.5 px-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4E6EA] text-sm">
                {products.map((product) => (
                  <tr key={product.id} className="hover:bg-[#FFFBF9]">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-lg object-cover bg-[#FDF2F4] border border-[#EFE0E4] shrink-0"
                        />
                        <div>
                          <p className="font-semibold text-[#2D2226]">{product.name}</p>
                          <p className="text-xs text-[#6E5D63]">{product.colorName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#6E5D63]">
                      <p className="font-medium text-[#2D2226]">{product.category}</p>
                      <p className="text-[11px] text-[#A63F5B] mt-0.5">
                        {product.seasonalCollection}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatRupiah(product.price)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                      {product.stock}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#6E5D63] tabular-nums">
                      {product.weightGrams}g
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditProduct(product)}
                          aria-label={`Edit ${product.name}`}
                          className="p-2 text-[#6E5D63] hover:text-[#A63F5B] hover:bg-[#FDF2F4] rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteProduct(product.id)}
                          aria-label={`Hapus ${product.name}`}
                          className="p-2 text-[#6E5D63] hover:text-[#A63F5B] hover:bg-[#FDF2F4] rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Live Chat Seller Inbox */}
      {tab === 'chat' && (
        <div className="bg-white border border-[#EFE0E4] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[420px]">
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#EFE0E4] divide-y divide-[#F4E6EA]">
            {chatThreads.map((thread) => {
              const selected = activeThread?.id === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => setActiveThreadId(thread.id)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    selected ? 'bg-[#FDF2F4]' : 'hover:bg-[#FFFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-[#2D2226] truncate">
                      {thread.customerName}
                    </p>
                    {thread.unreadByAdmin && (
                      <span className="text-[11px] font-semibold text-[#A63F5B]">Baru</span>
                    )}
                  </div>
                  <p className="text-xs text-[#6E5D63] truncate mt-1">{thread.lastMessage}</p>
                </button>
              );
            })}
          </div>

          <div className="md:col-span-8 flex flex-col justify-between bg-[#FFFBF9]">
            {activeThread ? (
              <>
                <div className="px-5 py-3.5 bg-white border-b border-[#EFE0E4] flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-sm text-[#2D2226]">
                      {activeThread.customerName}
                    </p>
                    <p className="text-xs text-[#6E5D63]">Membalas sebagai Hana · Koharu Atelier</p>
                  </div>
                  <Package className="w-4 h-4 text-[#D86B86]" aria-hidden="true" />
                </div>

                <div className="flex-1 p-5 space-y-3 max-h-80 overflow-y-auto">
                  {activeThread.messages.map((msg) => {
                    const isSeller = msg.senderRole === 'seller';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isSeller ? 'items-end' : 'items-start'}`}
                      >
                        <span className="text-[11px] text-[#9A888E] mb-1">{msg.senderName}</span>
                        <div
                          className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                            isSeller
                              ? 'bg-[#A63F5B] text-white'
                              : 'bg-white border border-[#EFE0E4] text-[#2D2226]'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={handleSellerSend}
                  className="p-4 bg-white border-t border-[#EFE0E4] flex items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={sellerReply}
                    onChange={(e) => setSellerReply(e.target.value)}
                    placeholder="Tulis balasan untuk pelanggan..."
                    aria-label="Balas pesan pelanggan"
                    className="flex-1 px-4 py-2.5 text-sm bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                  <button
                    type="submit"
                    aria-label="Kirim balasan penjual"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Kirim</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="p-10 text-center text-sm text-[#6E5D63]">
                Belum ada pesan masuk dari pelanggan.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Product Add/Edit Modal */}
      {isProductFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-prod-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setIsProductFormOpen(false)}
            className="absolute inset-0 bg-[#2D2226]/45 backdrop-blur-xs"
          />
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#FFFBF9] border border-[#EFE0E4] rounded-2xl shadow-2xl p-6 sm:p-8">
            <div className="flex items-center justify-between pb-4 border-b border-[#EFE0E4]">
              <h2 id="admin-prod-modal-title" className="font-display text-xl font-semibold text-[#2D2226]">
                {editingProductId ? 'Edit Produk Katalog' : 'Tambah Produk Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setIsProductFormOpen(false)}
                aria-label="Tutup form produk"
                className="p-2 text-[#6E5D63] hover:bg-[#FDF2F4] rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="pt-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-[#FDF2F4] border border-[#D86B86] text-xs font-medium text-[#A63F5B]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prod-name" className="block text-xs font-semibold text-[#2D2226]">
                    Nama Produk
                  </label>
                  <input
                    id="prod-name"
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                    placeholder="Contoh: Yuki Pastel Knit Vest"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prod-cat" className="block text-xs font-semibold text-[#2D2226]">
                    Kategori
                  </label>
                  <select
                    id="prod-cat"
                    value={formState.category}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, category: e.target.value as ProductCategory }))
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-season" className="block text-xs font-semibold text-[#2D2226]">
                  Koleksi Musiman Spesial
                </label>
                <select
                  id="prod-season"
                  value={formState.seasonalCollection}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      seasonalCollection: e.target.value as SeasonalCollection,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                >
                  {SEASONAL_COLLECTIONS.map((season) => (
                    <option key={season.id} value={season.id}>
                      {season.title} ({season.seasonLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prod-price" className="block text-xs font-semibold text-[#2D2226]">
                    Harga (IDR)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    min={1000}
                    required
                    value={formState.price}
                    onChange={(e) => setFormState((s) => ({ ...s, price: Number(e.target.value) }))}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="prod-stock" className="block text-xs font-semibold text-[#2D2226]">
                    Stok
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    min={0}
                    required
                    value={formState.stock}
                    onChange={(e) => setFormState((s) => ({ ...s, stock: Number(e.target.value) }))}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="prod-weight" className="block text-xs font-semibold text-[#2D2226]">
                    Berat (gram)
                  </label>
                  <input
                    id="prod-weight"
                    type="number"
                    min={50}
                    required
                    value={formState.weightGrams}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, weightGrams: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prod-fabric" className="block text-xs font-semibold text-[#2D2226]">
                    Bahan Kain
                  </label>
                  <input
                    id="prod-fabric"
                    type="text"
                    required
                    value={formState.fabric}
                    onChange={(e) => setFormState((s) => ({ ...s, fabric: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="prod-sizes" className="block text-xs font-semibold text-[#2D2226]">
                    Ukuran (pisahkan koma)
                  </label>
                  <input
                    id="prod-sizes"
                    type="text"
                    value={formState.sizesText}
                    onChange={(e) => setFormState((s) => ({ ...s, sizesText: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prod-color" className="block text-xs font-semibold text-[#2D2226]">
                    Nama Warna Pastel
                  </label>
                  <input
                    id="prod-color"
                    type="text"
                    value={formState.colorName}
                    onChange={(e) => setFormState((s) => ({ ...s, colorName: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="prod-img" className="block text-xs font-semibold text-[#2D2226]">
                    Foto Studio Katalog
                  </label>
                  <select
                    id="prod-img"
                    value={formState.imageUrl}
                    onChange={(e) => setFormState((s) => ({ ...s, imageUrl: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                  >
                    {IMAGE_PRESETS.map((img) => (
                      <option key={img.url} value={img.url}>
                        Foto Studio: {img.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-desc" className="block text-xs font-semibold text-[#2D2226]">
                  Deskripsi Produk
                </label>
                <textarea
                  id="prod-desc"
                  rows={3}
                  required
                  value={formState.description}
                  onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                />
              </div>

              <div className="pt-3 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsProductFormOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-[#6E5D63] hover:text-[#2D2226] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                >
                  {editingProductId ? 'Simpan Perubahan' : 'Publikasikan Produk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

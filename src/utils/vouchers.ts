export interface SakuraVoucherOffer {
  code: string;
  percent: number;
  title: string;
  description: string;
  minSubtotal: number;
  validUntilLabel: string;
  expiresAt: string;
  seasonTag: string;
}

export const SAKURA_VOUCHERS: SakuraVoucherOffer[] = [
  {
    code: 'SAKURA10',
    percent: 10,
    title: 'Diskon Musim Sakura',
    description: 'Potongan langsung 10% untuk semua koleksi pastel dan busana harian.',
    minSubtotal: 250000,
    validUntilLabel: 'Berlaku hingga 31 Des 2026',
    expiresAt: '2026-12-31T23:59:59.000Z',
    seasonTag: '春 · Semua Koleksi',
  },
  {
    code: 'KOHARU15',
    percent: 15,
    title: 'Hadiah Pelanggan Baru',
    description: 'Hemat 15% untuk pesanan pertama Anda dari Atelier Bandung.',
    minSubtotal: 450000,
    validUntilLabel: 'Berlaku hingga 31 Des 2026',
    expiresAt: '2026-12-31T23:59:59.000Z',
    seasonTag: '桜 · Member Baru',
  },
  {
    code: 'HANAMI20',
    percent: 20,
    title: 'Spesial Paket Hanami',
    description: 'Potongan ekstra 20% khusus pembelian gaun, kimono, atau setelan pilihan.',
    minSubtotal: 600000,
    validUntilLabel: 'Kuota Terbatas Musim Ini',
    expiresAt: '2026-12-31T23:59:59.000Z',
    seasonTag: '花見 · Edisi Terbatas',
  },
];

export function normalizeVoucherCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isVoucherActive(offer: SakuraVoucherOffer, nowMs = Date.now()): boolean {
  const expiresMs = Date.parse(offer.expiresAt);
  return Number.isFinite(expiresMs) && nowMs <= expiresMs;
}

export function getSakuraVoucherByCode(code: string): SakuraVoucherOffer | undefined {
  const normalized = normalizeVoucherCode(code);
  return SAKURA_VOUCHERS.find((v) => v.code === normalized);
}

export function claimSakuraVoucher(
  claimedCodes: string[],
  rawCode: string
): { nextClaimed: string[]; added: boolean; normalized: string } {
  const normalized = normalizeVoucherCode(rawCode);
  const offer = getSakuraVoucherByCode(normalized);
  if (!offer || !isVoucherActive(offer)) {
    return { nextClaimed: claimedCodes, added: false, normalized };
  }
  if (claimedCodes.includes(normalized)) {
    return { nextClaimed: claimedCodes, added: false, normalized };
  }
  return {
    nextClaimed: [...claimedCodes, normalized],
    added: true,
    normalized,
  };
}

export function pickBestEligibleVoucher(
  claimedCodes: string[],
  subtotal: number,
  nowMs = Date.now()
): SakuraVoucherOffer | null {
  let best: SakuraVoucherOffer | null = null;
  for (const code of claimedCodes) {
    const voucher = getSakuraVoucherByCode(code);
    if (!voucher || !isVoucherActive(voucher, nowMs)) continue;
    if (subtotal >= voucher.minSubtotal) {
      if (!best || voucher.percent > best.percent) {
        best = voucher;
      }
    }
  }
  return best;
}

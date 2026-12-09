import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  LogOut,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { HERO_EDITORIAL_IMAGE, INDONESIAN_CITIES } from '../data/seedCatalog';
import { formatRupiah } from '../utils/cartAndOrder';
import { SakuraBlossomIcon } from './SakuraOrnaments';

type AuthTab = 'login' | 'signup';
type LegalModalType = 'privacy' | 'terms' | null;

function GoogleGlyph({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M21.35 11.1H12v2.98h5.35c-.23 1.48-1.69 4.35-5.35 4.35-3.22 0-5.85-2.67-5.85-5.93S8.78 6.57 12 6.57c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 4.02 14.55 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.2 0 8.64-3.65 8.64-8.8 0-.59-.07-1.04-.14-1.1z" />
    </svg>
  );
}

export function ProfileView() {
  const {
    authReady,
    profile,
    firebaseUser,
    orders,
    signInCustomerWithGoogle,
    registerCustomerWithGoogle,
    signOutUser,
    updateUserProfile,
    exportPersonalData,
    erasePersonalData,
    setActiveView,
  } = useStore();

  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [legalModal, setLegalModal] = useState<LegalModalType>(null);

  // Customer Sign Up fields (before Google verification)
  const [signupName, setSignupName] = useState('');
  const [signupWhatsapp, setSignupWhatsapp] = useState('');
  const [signupCityId, setSignupCityId] = useState('jakarta-selatan');
  const [signupError, setSignupError] = useState<string | null>(null);

  // Signed-in Customer Profile form fields
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [whatsapp, setWhatsapp] = useState(profile.pii.whatsapp);
  const [cityId, setCityId] = useState(profile.pii.cityId);
  const [address, setAddress] = useState(profile.pii.address);
  const [postalCode, setPostalCode] = useState(profile.pii.postalCode);
  const [notes, setNotes] = useState(profile.pii.notes);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);

  useEffect(() => {
    if (firebaseUser) {
      setDisplayName(profile.displayName);
      setWhatsapp(profile.pii.whatsapp);
      setCityId(profile.pii.cityId || 'jakarta-selatan');
      setAddress(profile.pii.address);
      setPostalCode(profile.pii.postalCode);
      setNotes(profile.pii.notes);
    }
  }, [firebaseUser, profile]);

  const totalSpent = orders
    .filter((o) => o.orderStatus !== 'cancelled')
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const handleCustomerLogin = async () => {
    setAuthBusy(true);
    try {
      await signInCustomerWithGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleQuickStartSignup = (e: React.FormEvent) => {
    e.preventDefault();
    if (quickName.trim()) {
      setSignupName(quickName.trim());
    }
    setSignupError(null);
    setAuthTab('signup');
  };

  const handleCustomerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);

    if (signupName.trim().length < 2) {
      setSignupError('Mohon masukkan nama lengkap minimal 2 karakter.');
      return;
    }
    if (signupWhatsapp.replace(/\D/g, '').length < 9) {
      setSignupError('Mohon masukkan nomor WhatsApp aktif minimal 9 digit.');
      return;
    }

    setAuthBusy(true);
    try {
      const ok = await registerCustomerWithGoogle({
        displayName: signupName.trim(),
        whatsapp: signupWhatsapp.trim(),
        cityId: signupCityId,
      });
      if (ok) {
        setSignupName('');
        setSignupWhatsapp('');
        setQuickName('');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (displayName.trim().length < 2) {
      setValidationError('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (whatsapp.replace(/\D/g, '').length < 9) {
      setValidationError('Nomor WhatsApp minimal 9 digit angka.');
      return;
    }
    if (address.trim().length < 8) {
      setValidationError('Alamat pengiriman minimal 8 karakter.');
      return;
    }
    const cleanPostal = postalCode.trim().replace(/\D/g, '');
    if (cleanPostal && !/^\d{5}$/.test(cleanPostal)) {
      setValidationError('Kode pos harus terdiri dari 5 digit angka.');
      return;
    }

    setSaving(true);
    try {
      await updateUserProfile(displayName, {
        whatsapp: whatsapp.trim(),
        cityId,
        address: address.trim(),
        postalCode: cleanPostal,
        notes: notes.trim(),
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    setPrivacyBusy(true);
    try {
      const exported = await exportPersonalData();
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `koharu-data-pribadi-${profile.uid.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleErasePii = async () => {
    setPrivacyBusy(true);
    try {
      await erasePersonalData();
      setWhatsapp('');
      setAddress('');
      setPostalCode('');
      setNotes('');
      setConfirmErase(false);
    } finally {
      setPrivacyBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-24 text-center space-y-3">
        <SakuraBlossomIcon className="w-7 h-7 text-[#D86B86] mx-auto" />
        <p className="text-sm text-[#6E5D63]">Memuat akun pelanggan...</p>
      </div>
    );
  }

  // Unauthenticated Customer View: Responsive Editorial Login & Sign Up Showcase
  if (!firebaseUser) {
    return (
      <div className="max-w-[1080px] mx-auto px-3 pt-3 pb-8 sm:px-5 sm:py-8 md:px-6 md:py-10 lg:py-12">
        <div className="bg-[#121012] rounded-[26px] md:rounded-[28px] p-2.5 sm:p-3 md:p-3.5 lg:p-4 shadow-2xl border border-[#2B2226] grid grid-cols-1 md:grid-cols-12 items-stretch md:min-h-[580px] lg:min-h-[600px]">
          {/* Editorial Artwork Frame: Top welcome hero on Mobile, Right split panel on Tablet & Desktop */}
          <div
            className={`order-1 md:order-2 md:col-span-6 lg:col-span-7 relative rounded-[18px] md:rounded-2xl overflow-hidden bg-[#FDF2F4] ${
              authTab === 'login' ? 'h-48 sm:h-56' : 'h-32 sm:h-40'
            } md:h-auto md:min-h-full`}
          >
            <img
              src={HERO_EDITORIAL_IMAGE}
              alt="Koleksi busana lokal Koharu Atelier bernuansa pastel sakura"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-[50%_18%] md:object-center"
            />
            {/* Soft mobile-only seam dissolve behind the floating sakura emblem */}
            <div
              aria-hidden="true"
              className="md:hidden pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#121012]/65 via-[#121012]/20 to-transparent"
            />
          </div>

          {/* Dark Authentication Panel: Bottom sheet on Mobile, Left split column on Tablet & Desktop */}
          <div className="order-2 md:order-1 md:col-span-6 lg:col-span-5 flex flex-col justify-between px-4 sm:px-6 md:px-6 lg:px-8 pt-0 pb-4 sm:pb-5 md:py-7 lg:py-8 text-white">
            <div className="my-auto w-full max-w-[360px] md:max-w-[330px] mx-auto space-y-4 sm:space-y-5 lg:space-y-6">
              {/* Centered Brand Mark: Floats across the photo seam on mobile, seated cleanly on tablet/desktop */}
              <div className="-mt-6 md:mt-0 relative z-10 w-12 h-12 md:w-10 md:h-10 mx-auto rounded-2xl md:rounded-xl bg-white ring-4 ring-[#121012] md:ring-0 flex items-center justify-center shadow-lg md:shadow-sm">
                <SakuraBlossomIcon className="w-6 h-6 md:w-5 md:h-5 text-[#A63F5B]" />
              </div>

              {authTab === 'login' ? (
                <>
                  <div className="text-center space-y-2">
                    <h1 className="font-display text-[26px] sm:text-3xl font-semibold text-white tracking-tight text-balance">
                      Selamat Datang!
                    </h1>
                    <p className="text-[13px] sm:text-sm md:text-xs lg:text-[13px] text-[#B8ADB1] leading-relaxed text-balance max-w-[310px] mx-auto">
                      Masuk ke Koharu Atelier untuk belanja lebih praktis dan pantau pengiriman
                      pesanan Anda dengan mudah.
                    </p>
                  </div>

                  {/* Inline Quick Start Bar */}
                  <form
                    onSubmit={handleQuickStartSignup}
                    className="bg-[#1B181A] border border-white/10 rounded-xl p-1.5 flex items-center gap-2 focus-within:border-[#D86B86] transition-colors"
                  >
                    <input
                      type="text"
                      value={quickName}
                      onChange={(e) => setQuickName(e.target.value)}
                      placeholder="Nama Anda"
                      aria-label="Masukkan nama Anda untuk daftar cepat"
                      className="flex-1 min-w-0 min-h-[44px] md:min-h-[38px] bg-transparent px-3 py-2 text-base md:text-xs lg:text-sm text-white placeholder:text-white/40 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] md:min-h-[38px] px-4 sm:px-5 md:px-4 py-2 text-sm md:text-xs font-semibold text-white bg-[#B84566] hover:bg-[#A63F5B] active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Daftar
                    </button>
                  </form>

                  {/* Divider */}
                  <div className="flex items-center gap-3">
                    <span className="flex-1 h-px bg-white/10" aria-hidden="true" />
                    <span className="text-[10px] font-medium tracking-widest text-white/45">
                      ATAU
                    </span>
                    <span className="flex-1 h-px bg-white/10" aria-hidden="true" />
                  </div>

                  {/* Thumb-Friendly Stacked Action Buttons */}
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleCustomerLogin()}
                      className="w-full min-h-[48px] md:min-h-[44px] inline-flex items-center justify-center gap-2.5 py-3 px-4 text-sm md:text-xs lg:text-sm font-medium text-white bg-[#221D20] md:bg-[#1D191C] hover:bg-[#2B2529] active:scale-[0.98] border border-white/15 md:border-white/10 disabled:opacity-50 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      <GoogleGlyph className="w-4 h-4 text-white/95 shrink-0" />
                      <span>{authBusy ? 'Sedang Masuk...' : 'Masuk dengan Google'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSignupError(null);
                        setAuthTab('signup');
                      }}
                      className="w-full min-h-[48px] md:min-h-[44px] inline-flex items-center justify-center gap-2.5 py-3 px-4 text-sm md:text-xs lg:text-sm font-medium text-white/90 bg-[#1D191C] hover:bg-[#272226] active:scale-[0.98] border border-white/10 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 text-white/75 shrink-0" aria-hidden="true" />
                      <span>Daftar Akun Baru</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveView('store')}
                      className="w-full min-h-[48px] md:min-h-[44px] inline-flex items-center justify-center gap-2.5 py-3 px-4 text-sm md:text-xs lg:text-sm font-medium text-white/85 bg-[#1D191C] hover:bg-[#272226] active:scale-[0.98] border border-white/10 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      <ShoppingBag className="w-4 h-4 text-white/75 shrink-0" aria-hidden="true" />
                      <span>Lanjut Belanja sebagai Tamu</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center space-y-2">
                    <h1 className="font-display text-[26px] sm:text-3xl font-semibold text-white tracking-tight text-balance">
                      Buat Akun Baru
                    </h1>
                    <p className="text-[13px] sm:text-sm md:text-xs lg:text-[13px] text-[#B8ADB1] leading-relaxed max-w-[300px] mx-auto">
                      Lengkapi data singkat di bawah ini, lalu lanjutkan dengan akun Google Anda.
                    </p>
                  </div>

                  <form onSubmit={handleCustomerSignup} className="space-y-3.5">
                    {signupError && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-[#A63F5B]/20 border border-[#D86B86]/50 text-xs text-[#FAD7E0]"
                      >
                        {signupError}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label htmlFor="signup-name" className="block text-xs md:text-[11px] font-medium text-white/75">
                        Nama Lengkap
                      </label>
                      <input
                        id="signup-name"
                        type="text"
                        required
                        value={signupName}
                        onChange={(e) => setSignupName(e.target.value)}
                        placeholder="Contoh: Nadia Kusuma"
                        className="w-full min-h-[46px] md:min-h-[42px] px-3.5 py-2.5 text-base md:text-sm text-white placeholder:text-white/35 bg-[#1B181A] border border-white/10 rounded-xl focus:outline-none focus:border-[#D86B86]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="signup-wa" className="block text-xs md:text-[11px] font-medium text-white/75">
                        Nomor WhatsApp
                      </label>
                      <input
                        id="signup-wa"
                        type="tel"
                        required
                        value={signupWhatsapp}
                        onChange={(e) => setSignupWhatsapp(e.target.value)}
                        placeholder="081234567890"
                        className="w-full min-h-[46px] md:min-h-[42px] px-3.5 py-2.5 text-base md:text-sm font-mono text-white placeholder:text-white/35 bg-[#1B181A] border border-white/10 rounded-xl focus:outline-none focus:border-[#D86B86]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="signup-city" className="block text-xs md:text-[11px] font-medium text-white/75">
                        Kota / Kabupaten
                      </label>
                      <select
                        id="signup-city"
                        value={signupCityId}
                        onChange={(e) => setSignupCityId(e.target.value)}
                        className="w-full min-h-[46px] md:min-h-[42px] px-3.5 py-2.5 text-base md:text-sm text-white bg-[#1B181A] border border-white/10 rounded-xl focus:outline-none focus:border-[#D86B86]"
                      >
                        {INDONESIAN_CITIES.map((c) => (
                          <option key={c.id} value={c.id} className="bg-[#1B181A] text-white">
                            {c.name}, {c.province}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={authBusy}
                      className="w-full min-h-[48px] md:min-h-[44px] inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-[#B84566] hover:bg-[#A63F5B] active:scale-[0.98] disabled:opacity-50 rounded-xl transition-all whitespace-nowrap cursor-pointer mt-1"
                    >
                      <GoogleGlyph className="w-4 h-4 shrink-0" />
                      <span>{authBusy ? 'Menyiapkan Akun...' : 'Daftar dengan Google'}</span>
                    </button>

                    <p className="text-xs text-center text-[#9E9297]">
                      Sudah punya akun?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setSignupError(null);
                          setAuthTab('login');
                        }}
                        className="min-h-[44px] inline-flex items-center px-1.5 font-semibold text-[#F2B6C6] hover:underline cursor-pointer"
                      >
                        Masuk di sini
                      </button>
                    </p>
                  </form>
                </>
              )}
            </div>

            {/* Bottom Legal Links with 44px touch targets */}
            <div className="pt-5 md:pt-7 lg:pt-8 mt-4 md:mt-0 border-t border-white/10 md:border-t-0 flex items-center justify-between gap-4 text-xs md:text-[11px] text-[#9E9297]">
              <button
                type="button"
                onClick={() => setLegalModal('privacy')}
                className="min-h-[44px] inline-flex items-center px-1 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                Kebijakan Privasi
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('terms')}
                className="min-h-[44px] inline-flex items-center px-1 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                Syarat &amp; Ketentuan
              </button>
            </div>
          </div>
        </div>

        {/* Legal Info Dialog: Bottom Sheet on Mobile, Centered Card on Tablet & Desktop */}
        {legalModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="legal-modal-title"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={() => setLegalModal(null)}
              className="absolute inset-0 bg-[#2D2226]/55 backdrop-blur-xs"
            />
            <div className="relative w-full sm:max-w-md bg-[#FFFBF9] border-t sm:border border-[#EFE0E4] rounded-t-3xl sm:rounded-2xl p-6 pb-8 sm:pb-6 shadow-2xl space-y-4">
              <div
                className="w-10 h-1 rounded-full bg-[#E5CFD6] mx-auto -mt-1 mb-2 sm:hidden"
                aria-hidden="true"
              />
              <div className="flex items-center justify-between border-b border-[#EFE0E4] pb-3">
                <h2 id="legal-modal-title" className="font-display text-lg font-semibold text-[#2D2226]">
                  {legalModal === 'privacy' ? 'Kebijakan Privasi' : 'Syarat & Ketentuan'}
                </h2>
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  aria-label="Tutup informasi"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center -mr-2 text-[#6E5D63] hover:bg-[#FDF2F4] rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {legalModal === 'privacy' ? (
                <div className="space-y-2.5 text-sm text-[#6E5D63] leading-relaxed">
                  <p>
                    Koharu Atelier menjaga kerahasiaan nama, alamat pengiriman, serta nomor WhatsApp
                    Anda sesuai prinsip minimisasi data dan UU No. 27 Tahun 2022 tentang Pelindungan
                    Data Pribadi (UU PDP).
                  </p>
                  <p className="text-xs">
                    Data pribadi hanya digunakan untuk pemrosesan pesanan, pengiriman resi, dan
                    layanan pelanggan. Anda berhak mengunduh atau menghapus data alamat/WhatsApp
                    terenkripsi kapan saja melalui halaman Profil Saya.
                  </p>
                </div>
              ) : (
                <p className="text-sm text-[#6E5D63] leading-relaxed">
                  Setiap pesanan yang telah terbayar akan dikemas di Atelier Bandung dan dikirim
                  sesuai layanan ekspedisi pilihan Anda. Jika membutuhkan bantuan ukuran atau
                  penukaran, silakan hubungi kami lewat menu Chat Penjual.
                </p>
              )}
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm sm:text-xs font-semibold text-white bg-[#A63F5B] hover:bg-[#8E334C] active:scale-[0.98] rounded-xl transition-all cursor-pointer"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Signed-in Customer Profile View
  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#A63F5B]">Akun Pelanggan</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#2D2226] tracking-tight">
            Profil Saya
          </h1>
          <p className="text-sm text-[#6E5D63]">
            Atur nama penerima, nomor WhatsApp, dan alamat utama agar belanja semakin praktis.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void signOutUser()}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#2D2226] bg-white border border-[#EFE0E4] hover:bg-[#FDF2F4] rounded-xl transition-colors self-start md:self-auto cursor-pointer"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>Keluar Akun</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Aesthetic Member Identity Card */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-gradient-to-br from-[#FDF2F4] via-white to-[#FFFBF9] border border-[#EFE0E4] rounded-2xl p-6 space-y-6">
            <div className="flex items-center gap-4">
              {profile.photoUrl ? (
                <img
                  src={profile.photoUrl}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-[#EFE0E4]"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-[#F8E5EA] text-[#A63F5B] flex items-center justify-center font-display text-2xl font-semibold">
                  {(profile.displayName || 'P').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#A63F5B] flex items-center gap-1.5">
                  <SakuraBlossomIcon className="w-3.5 h-3.5" />
                  <span>Pelanggan Koharu</span>
                </p>
                <h2 className="font-display text-xl font-semibold text-[#2D2226] truncate mt-0.5">
                  {profile.displayName}
                </h2>
                <p className="text-xs text-[#6E5D63] truncate">{profile.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-5 border-t border-[#EFE0E4]">
              <div>
                <p className="text-xs text-[#6E5D63]">Total Pesanan</p>
                <p className="font-mono text-xl font-semibold text-[#2D2226] mt-1 tabular-nums">
                  {orders.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6E5D63]">Total Belanja</p>
                <p className="font-mono text-base font-semibold text-[#A63F5B] mt-1.5 tabular-nums">
                  {formatRupiah(totalSpent)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className="w-full py-2.5 px-4 text-xs font-medium text-[#A63F5B] bg-white border border-[#E9C9D2] hover:bg-[#FDF2F4] rounded-xl transition-colors cursor-pointer"
            >
              Lihat Riwayat Pesanan Saya
            </button>
          </div>

          {/* Warm Customer Privacy Assurance Card */}
          <div className="bg-white border border-[#EFE0E4] rounded-2xl p-6 space-y-3.5">
            <div className="flex items-center gap-2.5 text-[#3E6B53]">
              <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-[#2D2226]">
                Keamanan &amp; Privasi Akun
              </h3>
            </div>
            <p className="text-xs text-[#6E5D63] leading-relaxed">
              Alamat rumah, nomor WhatsApp, serta catatan pengiriman Anda dilindungi secara
              otomatis agar hanya dapat diakses oleh akun Anda sendiri saat berbelanja.
            </p>
            <div className="pt-2 border-t border-[#F4E6EA] space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#3E6B53]">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Perlindungan privasi &amp; hak UU PDP aktif</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={privacyBusy}
                  onClick={() => void handleExportData()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#2D2226] bg-[#FFFBF9] border border-[#EFE0E4] hover:bg-[#FDF2F4] rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unduh Data (JSON)</span>
                </button>
                {!confirmErase ? (
                  <button
                    type="button"
                    disabled={privacyBusy}
                    onClick={() => setConfirmErase(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#A63F5B] bg-[#FDF2F4] hover:bg-[#F8E5EA] rounded-xl transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hapus Data Alamat</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={privacyBusy}
                    onClick={() => void handleErasePii()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors cursor-pointer"
                  >
                    <span>Konfirmasi Hapus PII</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Editable Customer Address Form */}
        <section className="lg:col-span-8 bg-white border border-[#EFE0E4] rounded-2xl p-6 sm:p-8">
          <form onSubmit={handleSaveProfile} className="space-y-6">
            <div className="flex items-center justify-between border-b border-[#F4E6EA] pb-4">
              <div className="flex items-center gap-2.5">
                <UserIcon className="w-4 h-4 text-[#A63F5B]" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold text-[#2D2226]">
                  Data Penerima &amp; Alamat Pengiriman
                </h2>
              </div>
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#3E6B53]">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Perubahan tersimpan
                </span>
              )}
            </div>

            {validationError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-[#FDF2F4] border border-[#D86B86] text-xs font-medium text-[#A63F5B]"
              >
                {validationError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label htmlFor="prof-name" className="block text-xs font-semibold text-[#2D2226]">
                  Nama Lengkap
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nama penerima paket"
                  className="w-full px-4 py-2.5 text-sm bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prof-wa" className="block text-xs font-semibold text-[#2D2226]">
                  Nomor WhatsApp
                </label>
                <input
                  id="prof-wa"
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="081234567890"
                  className="w-full px-4 py-2.5 text-sm font-mono bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="prof-city" className="block text-xs font-semibold text-[#2D2226]">
                  Kota / Kabupaten Utama
                </label>
                <select
                  id="prof-city"
                  value={cityId}
                  onChange={(e) => setCityId(e.target.value)}
                  className="w-full px-4 py-2.5 text-sm bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                >
                  {INDONESIAN_CITIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}, {c.province}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prof-postal" className="block text-xs font-semibold text-[#2D2226]">
                  Kode Pos
                </label>
                <input
                  id="prof-postal"
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="12730"
                  className="w-full px-4 py-2.5 text-sm font-mono bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prof-address" className="block text-xs font-semibold text-[#2D2226]">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#A63F5B]" aria-hidden="true" />
                  Alamat Pengiriman Lengkap
                </span>
              </label>
              <textarea
                id="prof-address"
                rows={3}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Nama jalan, nomor rumah, RT/RW, dan patokan lokasi"
                className="w-full px-4 py-2.5 text-sm bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prof-notes" className="block text-xs font-semibold text-[#2D2226]">
                Catatan Kurir (Opsional)
              </label>
              <input
                id="prof-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Pagar putih dekat taman, hubungi WhatsApp saat tiba"
                className="w-full px-4 py-2.5 text-sm bg-[#FFFBF9] border border-[#EFE0E4] rounded-xl focus:outline-none focus:border-[#A63F5B]"
              />
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-[#6E5D63]">
                Alamat ini otomatis dipakai saat Anda melakukan pembayaran nanti.
              </p>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-3 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

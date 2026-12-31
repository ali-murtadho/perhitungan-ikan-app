import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, ImageUp, Loader2, Plus, RotateCcw, ScanLine } from 'lucide-react';
import { LIMITS } from '../../shared/calc.js';
import { formatKg } from '../lib/format.js';
import { PhotoError, readScalePhoto } from '../lib/readScalePhoto.js';
import { useDialog } from './DialogProvider.jsx';
import { Sheet } from './Sheet.jsx';

const ERRORS = {
  not_image: { title: 'File Bukan Gambar', message: 'Pilih file foto (JPG atau PNG).' },
  decode_failed: {
    title: 'Foto Tidak Bisa Dibuka',
    message: 'Format foto tidak didukung oleh browser ini. Coba ambil foto langsung atau gunakan JPG/PNG.',
  },
  no_display: {
    title: 'Layar Timbangan Tidak Ditemukan',
    message: 'Tidak ditemukan layar angka timbangan di foto.\nFoto dari depan dan pastikan seluruh angka terlihat.',
  },
  unreadable: {
    title: 'Angka Tidak Terbaca',
    message:
      'Pastikan layar timbangan terlihat jelas, tidak silau, dan tidak buram.\nCoba foto ulang atau ketik angkanya manual.',
  },
  wrong_unit: {
    title: 'Satuan Bukan Kg',
    message: 'Timbangan tidak menampilkan satuan Kg.\nUbah satuan dengan tombol UNIT di timbangan, lalu foto ulang.',
  },
};

// Alasan AI tidak dipakai, ditampilkan kecil di panel hasil.
const AI_FALLBACK_REASON = {
  ai_unavailable: 'AI belum diaktifkan',
  ai_quota: 'kuota AI habis',
  ai_timeout: 'AI terlalu lama merespons',
  offline: 'tidak ada koneksi',
  no_display: 'AI tidak menemukan layar timbangan',
  unreadable: 'AI tidak yakin dengan angkanya',
};

/**
 * Tombol kamera untuk membaca angka timbangan dari foto.
 * Urutan baca: AI (Gemini lewat server) → jika gagal, pembaca 7-segmen di perangkat.
 * Foto tidak disimpan oleh aplikasi (tidak di database, localStorage, atau disk server).
 * Hasil tidak langsung ditambahkan: pengguna memeriksa (dan bisa mengedit) dulu.
 */
export function PhotoReader({ checkWeight, isSuspicious, onAdd }) {
  const dialog = useDialog();
  const cameraRef = useRef(null);
  const galleryRef = useRef(null);
  const menuRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // { thumbUrl, value (string), confidence, warnings }
  const [reading, setReading] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e) => !menuRef.current?.contains(e.target) && setMenuOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  function pick(ref) {
    setMenuOpen(false);
    ref.current?.click();
  }

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // agar file yang sama bisa dipilih lagi
    if (!file) return;
    setBusy(true);
    try {
      const { result, thumbUrl, aiError } = await readScalePhoto(file);
      if (!result.ok) {
        dialog.error(ERRORS[result.reason] ?? ERRORS.unreadable);
        return;
      }
      if (result.value <= 0 || result.value > LIMITS.maxGrossWeight) {
        dialog.error({
          title: 'Angka di Luar Batas',
          message: `Angka terbaca ${result.text} Kg, di luar batas wajar (maksimal ${LIMITS.maxGrossWeight} Kg).\nFoto ulang atau ketik manual.`,
        });
        return;
      }
      setError('');
      setReading({
        thumbUrl,
        value: result.text.replace('.', ','),
        confidence: result.confidence,
        warnings: result.warnings,
        source: result.source,
        aiError,
      });
    } catch (err) {
      if (!(err instanceof PhotoError)) console.error(err);
      dialog.error(ERRORS[err.code] ?? ERRORS.unreadable);
    } finally {
      setBusy(false);
    }
  }

  function handleConfirm() {
    const res = checkWeight(reading.value);
    if (res.error) return setError(res.error);
    onAdd(res.value);
    setReading(null);
  }

  function retake() {
    setReading(null);
    // Tunggu sheet tertutup lalu buka kamera lagi.
    setTimeout(() => cameraRef.current?.click(), 50);
  }

  const parsed = reading ? checkWeight(reading.value) : null;
  const notes = [];
  if (reading) {
    const lowConfidence =
      reading.confidence < 0.7 ||
      reading.warnings.includes('ambiguous') ||
      reading.warnings.includes('segment_guessed');
    if (lowConfidence) notes.push('Keyakinan rendah. Cocokkan dengan angka di foto.');
    if (reading.warnings.includes('decimal_guessed')) notes.push('Posisi koma ditebak. Periksa letak komanya.');
    if (parsed?.value !== undefined && isSuspicious(parsed.value))
      notes.push('Angka jauh berbeda dari timbangan lain. Pastikan sudah benar.');
    const raw = Number(reading.value.replace(',', '.'));
    if (parsed?.value !== undefined && raw !== parsed.value)
      notes.push(`Akan dibulatkan menjadi ${formatKg(parsed.value)}.`);
  }

  return (
    <>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          disabled={busy}
          className="flex h-full min-h-12 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          aria-label="Baca angka dari foto"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Baca angka dari foto"
        >
          {busy ? <Loader2 className="size-6 animate-spin" /> : <Camera className="size-6" />}
        </button>
        {menuOpen && (
          <div
            role="menu"
            className="absolute top-full right-0 z-20 mt-1 w-48 animate-fade-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => pick(cameraRef)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50"
            >
              <Camera className="size-5 text-blue-600" /> Ambil Foto
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => pick(galleryRef)}
              className="flex w-full items-center gap-3 border-t border-slate-100 px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50"
            >
              <ImageUp className="size-5 text-blue-600" /> Pilih Gambar
            </button>
          </div>
        )}
      </div>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={handleFile} />
      <input ref={galleryRef} type="file" accept="image/*" hidden onChange={handleFile} />

      <Sheet open={!!reading} onClose={() => setReading(null)} title="Hasil Baca Foto" icon={ScanLine} z="z-50">
        {reading && (
          // Bukan <form>: komponen ini berada di dalam form input timbangan.
          <div className="space-y-4">
            <div className="flex gap-4">
              <img
                src={reading.thumbUrl}
                alt="Foto timbangan"
                className="h-36 w-auto max-w-[45%] shrink-0 rounded-lg border border-slate-200 object-contain"
              />
              <div className="flex-1">
                <label htmlFor="photo-value" className="mb-1 block text-sm font-medium text-slate-600">
                  Angka terbaca
                </label>
                <div className="relative">
                  <input
                    id="photo-value"
                    value={reading.value}
                    onChange={(e) => {
                      setReading((r) => ({ ...r, value: e.target.value }));
                      setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirm();
                      }
                    }}
                    inputMode="decimal"
                    autoComplete="off"
                    className="input pr-10 text-3xl font-black tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-medium text-slate-400">
                    Kg
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">Periksa dan ubah jika tidak sesuai foto.</p>
              </div>
            </div>

            {notes.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                {notes.map((n) => (
                  <li key={n} className="flex gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {n}
                  </li>
                ))}
              </ul>
            )}

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={retake}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-3 font-bold text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="size-5" /> Foto Ulang
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-bold text-white hover:bg-blue-700"
              >
                <Plus className="size-5" /> Tambah
              </button>
            </div>
            <p className="text-center text-xs text-slate-400">
              {reading.source === 'ai'
                ? 'Dibaca oleh AI (Google Gemini). Foto tidak disimpan oleh aplikasi ini.'
                : `Dibaca di perangkat${
                    reading.aiError ? ` (${AI_FALLBACK_REASON[reading.aiError] ?? 'AI gagal membaca'})` : ''
                  }. Foto tidak disimpan.`}
            </p>
          </div>
        )}
      </Sheet>
    </>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleHelp, Eraser, Fish, History, ImageDown, Loader2, Printer, Save, Send, Trash2, Truck } from 'lucide-react';
import { calculateSummary, LIMITS, parseDecimal } from '../shared/calc.js';
import { api } from './lib/api.js';
import { formatKg, formatRupiah } from './lib/format.js';
import { useLocalStorage } from './lib/useLocalStorage.js';
import { buildReceiptMessage, buildWhatsAppUrl } from './lib/whatsapp.js';
import { saveReceiptImage } from './lib/receiptImage.js';
import { SupplierPicker } from './components/SupplierPicker.jsx';
import { WeighingPanel } from './components/WeighingPanel.jsx';
import { SummaryCard } from './components/SummaryCard.jsx';
import { HistorySheet } from './components/HistorySheet.jsx';
import { Receipt } from './components/Receipt.jsx';
import { Sheet } from './components/Sheet.jsx';
import { AiChat } from './components/AiChat.jsx';
import { GuideSheet } from './components/GuideSheet.jsx';
import { useDialog } from './components/DialogProvider.jsx';

// Draf disimpan di localStorage agar data timbangan tidak hilang
// jika halaman ter-refresh atau HP terkunci di tengah penimbangan.
const EMPTY_DRAFT = { supplierId: '', bucketWeight: '', pricePerKg: '', weights: [] };

// Nomor tujuan nota WhatsApp, diatur lewat VITE_WHATSAPP_NUMBER di .env.
const WHATSAPP_NUMBER = import.meta.env.VITE_WHATSAPP_NUMBER || '';

export default function App() {
  const dialog = useDialog();
  const [draft, setDraft] = useLocalStorage('kalkulator-ikan:draft', EMPTY_DRAFT);
  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const [suppliers, setSuppliers] = useState([]);
  const [suppliersLoading, setSuppliersLoading] = useState(true);
  const [suppliersError, setSuppliersError] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [historyOpen, setHistoryOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  // receipt = { trx, fromHistory }
  const [receipt, setReceipt] = useState(null);
  const receiptRef = useRef(null);
  const [savingImage, setSavingImage] = useState(false);

  const loadSuppliers = useCallback(() => {
    setSuppliersLoading(true);
    setSuppliersError('');
    api
      .getSuppliers()
      .then(setSuppliers)
      .catch((err) => setSuppliersError(err.message))
      .finally(() => setSuppliersLoading(false));
  }, []);

  useEffect(loadSuppliers, [loadSuppliers]);

  const bucketWeight = parseDecimal(draft.bucketWeight);
  const pricePerKg = parseDecimal(draft.pricePerKg);
  const summary = useMemo(
    () => calculateSummary(draft.weights, bucketWeight || 0, pricePerKg || 0),
    [draft.weights, bucketWeight, pricePerKg],
  );

  function validate() {
    if (!draft.supplierId) return 'Pilih pemasok terlebih dahulu.';
    if (!Number.isFinite(bucketWeight) || bucketWeight < 0 || bucketWeight > LIMITS.maxBucketWeight)
      return 'Isi berat ember kosong dengan benar.';
    if (!Number.isFinite(pricePerKg) || pricePerKg <= 0 || pricePerKg > LIMITS.maxPricePerKg)
      return 'Isi harga per Kg dengan benar.';
    if (draft.weights.length === 0) return 'Belum ada data timbangan.';
    if (summary.totalNet <= 0) return 'Netto bernilai nol atau negatif. Periksa berat ember kosong.';
    return '';
  }

  async function handleSave() {
    const error = validate();
    setSaveError(error);
    if (error) return;

    setSaving(true);
    try {
      const trx = await api.createTransaction({
        supplier_id: draft.supplierId,
        bucket_weight: bucketWeight,
        price_per_kg: pricePerKg,
        weights: draft.weights,
      });
      // Bersihkan layar untuk transaksi berikutnya; berat ember & harga tetap diingat.
      update({ supplierId: '', weights: [] });
      setReceipt({ trx, fromHistory: false });
      setHistoryKey((k) => k + 1);
      dialog.success({ title: 'Transaksi Tersimpan', message: `Nota ${trx.supplier_name} sebesar ${formatRupiah(trx.total_amount)} berhasil disimpan.` });
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (
      draft.weights.length > 0 &&
      !(await dialog.confirm({
        title: 'Batalkan Perhitungan?',
        message: `Semua data timbangan (${draft.weights.length} ember) akan dihapus.`,
        confirmText: 'Ya, Batalkan',
        cancelText: 'Kembali',
        danger: true,
      }))
    )
      return;
    update({ supplierId: '', weights: [] });
    setSaveError('');
  }

  async function openTransaction(id) {
    try {
      setReceipt({ trx: await api.getTransaction(id), fromHistory: true });
    } catch (err) {
      dialog.error({ title: 'Gagal Membuka Transaksi', message: err.message });
    }
  }

  /** Mengembalikan true jika transaksi benar-benar terhapus. */
  async function deleteTransaction(trx) {
    const ok = await dialog.confirm({
      title: 'Hapus Transaksi?',
      message: `Transaksi ${trx.supplier_name} sebesar ${formatRupiah(trx.total_amount)} akan dihapus permanen dan tidak bisa dikembalikan.`,
      confirmText: 'Ya, Hapus',
      danger: true,
    });
    if (!ok) return false;
    try {
      await api.deleteTransaction(trx.id);
      setReceipt((r) => (r?.trx.id === trx.id ? null : r));
      setHistoryKey((k) => k + 1);
      dialog.success({ title: 'Transaksi Dihapus', message: `Transaksi ${trx.supplier_name} sudah dihapus.` });
      return true;
    } catch (err) {
      dialog.error({ title: 'Gagal Menghapus', message: err.message });
      return false;
    }
  }

  async function handleSaveImage() {
    if (!receiptRef.current || !receipt) return;
    setSavingImage(true);
    try {
      await saveReceiptImage(receiptRef.current, receipt.trx);
      dialog.success({ title: 'Gambar Tersimpan', message: 'Gambar nota sudah diunduh ke folder Downloads.' });
    } catch (err) {
      console.error(err);
      dialog.error({ title: 'Gagal Membuat Gambar', message: 'Gambar nota tidak bisa dibuat. Coba lagi atau gunakan Cetak / PDF.' });
    } finally {
      setSavingImage(false);
    }
  }

  return (
    <>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col print:hidden">
        <header className="sticky top-0 z-10 bg-blue-600 px-4 py-3 text-white shadow-md">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 text-xl font-bold">
              <Fish className="size-6" /> Kalkulator Ikan
            </h1>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setGuideOpen(true)}
                className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-medium hover:bg-blue-800"
                aria-label="Panduan penggunaan"
              >
                <CircleHelp className="size-4" />
                {/* Layar sempit: ikon saja agar judul + 2 tombol tetap muat satu baris. */}
                <span className="hidden min-[400px]:inline">Panduan</span>
              </button>
              <button
                onClick={() => setHistoryOpen(true)}
                className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-medium hover:bg-blue-800"
              >
                <History className="size-4" /> Riwayat
              </button>
            </div>
          </div>
          {summary.count > 0 && (
            <div className="mt-1 flex justify-between text-sm text-blue-100 tabular-nums">
              <span>
                {summary.count} ember · Netto <b className="text-white">{formatKg(summary.totalNet)}</b>
              </span>
              <b className="text-white">{formatRupiah(Math.max(0, summary.totalAmount))}</b>
            </div>
          )}
        </header>

        {/* pb-24: ruang untuk tombol "Tanya AI" yang mengambang. */}
        <main className="flex-1 space-y-4 p-4 pb-24">
          <section className="card">
            <h2 className="card-title">
              <Truck className="size-4" /> Data Pemasok & Harga
            </h2>
            <div className="space-y-3">
              <SupplierPicker
                suppliers={suppliers}
                loading={suppliersLoading}
                error={suppliersError}
                onRetry={loadSuppliers}
                value={draft.supplierId}
                onChange={(supplierId) => update({ supplierId })}
                onCreated={(s) => {
                  setSuppliers((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name)));
                  update({ supplierId: s.id });
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bucketWeight" className="mb-1 block text-sm font-medium text-slate-700">
                    Berat 1 Ember (Kg)
                  </label>
                  <input
                    id="bucketWeight"
                    value={draft.bucketWeight}
                    onChange={(e) => update({ bucketWeight: e.target.value })}
                    inputMode="decimal"
                    placeholder="Misal: 1,5"
                    className="input"
                  />
                </div>
                <div>
                  <label htmlFor="pricePerKg" className="mb-1 block text-sm font-medium text-slate-700">
                    Harga /Kg (Rp)
                  </label>
                  <input
                    id="pricePerKg"
                    value={draft.pricePerKg}
                    // Hanya angka bulat: "25.000" (format Indonesia) tidak boleh terbaca sebagai 25.
                    onChange={(e) => update({ pricePerKg: e.target.value.replace(/\D/g, '') })}
                    inputMode="numeric"
                    placeholder="Misal: 25000"
                    className="input"
                  />
                  {pricePerKg > 0 && <p className="mt-1 text-xs text-slate-500">{formatRupiah(pricePerKg)}</p>}
                </div>
              </div>
            </div>
          </section>

          <WeighingPanel
            weights={draft.weights}
            onAdd={(w) => setDraft((d) => ({ ...d, weights: [...d.weights, w] }))}
            onRemove={(i) => setDraft((d) => ({ ...d, weights: d.weights.filter((_, j) => j !== i) }))}
          />

          <SummaryCard summary={summary} />

          {saveError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-600">
              {saveError}
            </p>
          )}

          <div className="flex gap-3">
            <button
              onClick={handleReset}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-4 font-bold text-slate-600 hover:bg-slate-50"
            >
              <Eraser className="size-5" /> Batal
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-emerald-500 py-4 text-lg font-bold text-white shadow-md hover:bg-emerald-600 active:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="size-5 animate-spin" /> : <Save className="size-5" />}
              Simpan Transaksi
            </button>
          </div>
        </main>
      </div>

      <AiChat />
      <GuideSheet open={guideOpen} onClose={() => setGuideOpen(false)} />

      <HistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onSelect={openTransaction}
        onDelete={deleteTransaction}
        refreshKey={historyKey}
      />

      <Sheet
        open={!!receipt}
        onClose={() => setReceipt(null)}
        title={receipt?.fromHistory ? 'Detail Transaksi' : 'Transaksi Tersimpan'}
        icon={CheckCircle2}
        printable
        z="z-50"
        footer={
          <div className="space-y-3">
            {receipt && (
              <a
                href={buildWhatsAppUrl(WHATSAPP_NUMBER, buildReceiptMessage(receipt.trx))}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] py-3 font-bold text-white hover:bg-[#1ebe5b]"
              >
                <Send className="size-5" /> Kirim ke WhatsApp
              </a>
            )}
            <div className="flex gap-3">
              <button
                onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 font-bold text-slate-600 hover:bg-slate-50"
              >
                <Printer className="size-5" /> Cetak / PDF
              </button>
              <button
                onClick={handleSaveImage}
                disabled={savingImage}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                {savingImage ? <Loader2 className="size-5 animate-spin" /> : <ImageDown className="size-5" />} Gambar
              </button>
            </div>
            <div className="flex gap-3">
              {receipt?.fromHistory ? (
                <button
                  onClick={() => deleteTransaction(receipt.trx)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-bold text-red-600 hover:bg-red-100"
                  aria-label="Hapus transaksi"
                >
                  <Trash2 className="size-5" />
                </button>
              ) : null}
              <button
                onClick={() => setReceipt(null)}
                className="flex flex-[2] items-center justify-center rounded-xl bg-blue-600 py-3 font-bold text-white hover:bg-blue-700"
              >
                {receipt?.fromHistory ? 'Tutup' : 'Transaksi Baru'}
              </button>
            </div>
          </div>
        }
      >
        {receipt && <Receipt ref={receiptRef} trx={receipt.trx} />}
      </Sheet>
    </>
  );
}

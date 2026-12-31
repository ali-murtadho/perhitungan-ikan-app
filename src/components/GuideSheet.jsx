import {
  BookOpen,
  Camera,
  ChevronDown,
  Calculator,
  History,
  Lightbulb,
  Receipt,
  Scale,
  Sparkles,
  Truck,
} from 'lucide-react';
import { Sheet } from './Sheet.jsx';

/** Panduan penggunaan untuk petugas timbang, ditulis sesederhana mungkin. */
const SECTIONS = [
  {
    icon: Truck,
    title: '1. Isi data pemasok & harga',
    steps: [
      'Pilih **pemasok** dari daftar. Pemasok belum ada? Tekan tombol **+** di sebelahnya, isi nama (No. HP boleh dikosongkan), lalu **Simpan Pemasok**.',
      'Isi **Berat 1 Ember** (berat ember kosong), misalnya **1,5**. Pakai koma untuk desimal.',
      'Isi **Harga /Kg** tanpa titik, misalnya **25000**.',
      'Berat ember dan harga **tetap diingat** untuk transaksi berikutnya.',
    ],
  },
  {
    icon: Scale,
    title: '2. Masukkan angka timbangan',
    steps: [
      'Ketik berat kotor (ikan + ember) di kolom **Berat kotor**, lalu tekan **Tambah** atau Enter.',
      'Ulangi untuk setiap ember. Daftar timbangan muncul di bawahnya, yang terbaru di atas.',
      'Salah ketik? Tekan **✕** di baris tersebut untuk menghapusnya.',
      'Baris berwarna kuning bertanda **"Cek lagi?"** artinya angkanya jauh berbeda dari timbangan lain, kemungkinan salah ketik.',
    ],
  },
  {
    icon: Camera,
    title: '3. Baca angka dari foto (opsional)',
    steps: [
      'Tekan tombol **kamera** di sebelah kolom Berat kotor, lalu pilih **Ambil Foto** atau **Pilih Gambar**.',
      'Tunggu beberapa detik. Angka yang terbaca akan muncul di samping fotonya.',
      '**Cocokkan angka dengan foto.** Ubah jika berbeda, lalu tekan **Tambah**. Angka tidak pernah masuk otomatis.',
      'Gagal terbaca? Tekan **Foto Ulang** atau ketik angkanya manual.',
    ],
    tips: [
      'Foto dari depan, layar timbangan memenuhi sebagian besar foto.',
      'Hindari silau lampu/matahari di layar. Miringkan HP sedikit jika perlu.',
      'Tunggu angka di timbangan berhenti berubah (tulisan **LOCK** menyala) sebelum memotret.',
      'Foto tidak disimpan oleh aplikasi.',
    ],
  },
  {
    icon: Calculator,
    title: '4. Cek ringkasan & simpan',
    steps: [
      'Kotak **Ringkasan Akhir** menghitung otomatis: total kotor − potongan ember = **Netto**, lalu Netto × harga = **Total Bayar**.',
      'Jika sudah benar, tekan **Simpan Transaksi**.',
      'Tekan **Batal** untuk mengosongkan timbangan tanpa menyimpan.',
      'Halaman tidak sengaja tertutup atau ter-refresh? Data timbangan yang belum disimpan **tidak hilang**.',
    ],
  },
  {
    icon: Receipt,
    title: '5. Nota: kirim, cetak, simpan',
    steps: [
      'Setelah disimpan, nota langsung muncul.',
      '**Kirim ke WhatsApp**: mengirim nota lengkap beserta rincian perhitungannya.',
      '**Cetak / PDF**: mencetak nota atau menyimpannya sebagai PDF.',
      '**Gambar**: mengunduh nota sebagai foto (PNG).',
      'Tekan **Transaksi Baru** untuk mulai menimbang pemasok berikutnya.',
    ],
  },
  {
    icon: History,
    title: '6. Riwayat transaksi',
    steps: [
      'Tekan **Riwayat** di pojok kanan atas untuk melihat transaksi yang sudah disimpan.',
      'Tekan salah satu transaksi untuk membuka notanya lagi (bisa dikirim/cetak ulang).',
      'Tekan ikon **tempat sampah** untuk menghapus transaksi. Data yang dihapus **tidak bisa dikembalikan**.',
    ],
  },
  {
    icon: Sparkles,
    title: '7. Tanya Juragan (asisten AI)',
    steps: [
      'Tekan tombol **Tanya Juragan** di pojok kanan bawah.',
      'Ketik pertanyaan dengan bahasa sehari-hari, atau pilih contoh pertanyaan yang tersedia.',
      'Contoh: *"Total pembayaran minggu ini berapa?"*, *"Pemasok mana yang paling banyak kirim bulan November?"*',
      'Juragan hanya bisa **membaca** data, tidak bisa mengubah atau menghapus. Periksa kembali angka penting.',
    ],
  },
];

export function GuideSheet({ open, onClose }) {
  return (
    <Sheet open={open} onClose={onClose} title="Panduan Penggunaan" icon={BookOpen}>
      <p className="mb-4 text-sm text-slate-600">
        Alur singkat: <b>pilih pemasok → isi berat ember & harga → masukkan timbangan → simpan → kirim nota</b>.
        Tekan setiap bagian untuk melihat langkahnya.
      </p>

      <div className="space-y-2">
        {SECTIONS.map(({ icon: Icon, title, steps, tips }, i) => (
          <details
            key={title}
            open={i === 0}
            className="group overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 font-semibold text-slate-800 select-none hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Icon className="size-4" />
              </span>
              <span className="flex-1">{title}</span>
              <ChevronDown className="size-5 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-100 px-4 py-3">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
                {steps.map((s) => (
                  <li key={s}>
                    <Formatted text={s} />
                  </li>
                ))}
              </ol>
              {tips && (
                <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="mb-1 flex items-center gap-1.5 font-semibold">
                    <Lightbulb className="size-4" /> Tips foto
                  </p>
                  <ul className="list-disc space-y-1 pl-5">
                    {tips.map((t) => (
                      <li key={t}>
                        <Formatted text={t} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </Sheet>
  );
}

/** **tebal** dan *miring* sederhana untuk teks panduan (teks statis milik aplikasi). */
function Formatted({ text }) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, i) => {
    if (part.startsWith('**')) return <b key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</b>;
    if (part.startsWith('*') && part.length > 1) return <i key={i}>{part.slice(1, -1)}</i>;
    return part;
  });
}

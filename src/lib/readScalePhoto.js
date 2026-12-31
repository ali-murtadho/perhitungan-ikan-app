import { readScale } from './scaleReader.js';

// Ukuran maksimum yang diproses; cukup untuk membaca angka dan tetap cepat di HP.
const MAX_SIDE = 1000;
const THUMB_SIDE = 320;

export class PhotoError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Batas waktu menunggu AI sebelum beralih ke pembaca di perangkat.
const AI_TIMEOUT_MS = 20_000;

/**
 * Membaca angka timbangan dari foto:
 *   1. AI (Gemini lewat server kita) — foto dikirim, tidak disimpan.
 *   2. Jika AI error / tidak tersedia / tidak bisa membaca → pembaca 7-segmen di perangkat.
 *
 * Hasil: { result, thumbUrl, aiError }
 *   result.source = 'ai' | 'device'
 *   aiError = kode alasan AI tidak dipakai (null jika AI berhasil).
 */
export async function readScalePhoto(file) {
  if (!file || !file.type?.startsWith('image/')) throw new PhotoError('not_image');

  const { pixels, jpeg, thumbUrl } = await preparePhoto(file);

  let aiError = null;
  let aiResult = null;
  try {
    aiResult = await readWithAi(jpeg);
    if (aiResult.ok) {
      // `locked` dari AI tidak dipakai: pada foto uji, 2 dari 4 salah deteksi LOCK.
      return { result: { ...aiResult, confidence: 1, warnings: [], source: 'ai' }, thumbUrl, aiError };
    }
    aiError = aiResult.reason;
  } catch (err) {
    aiError = err.code ?? 'ai_error';
  }

  // Cadangan: baca di perangkat.
  await new Promise((r) => setTimeout(r, 30));
  const local = readScale(pixels);
  if (local.ok) return { result: { ...local, source: 'device' }, thumbUrl, aiError };

  // Keduanya gagal: pakai alasan yang paling informatif.
  const reason = aiResult?.reason === 'wrong_unit' ? 'wrong_unit' : local.reason;
  return { result: { ...local, reason, unit: aiResult?.unit, source: 'device' }, thumbUrl, aiError };
}

async function readWithAi(jpeg) {
  let res;
  try {
    res = await fetch('/api/scale/read', {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: jpeg,
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (err) {
    throw Object.assign(new Error('AI fetch failed'), { code: err.name === 'TimeoutError' ? 'ai_timeout' : 'offline' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error('AI error'), { code: data?.code ?? 'ai_error' });
  return data;
}

/**
 * Menyiapkan foto sekali: piksel untuk pembaca di perangkat, JPEG kecil untuk AI,
 * dan thumbnail. Kanvas & gambar asli langsung dilepas setelahnya.
 */
async function preparePhoto(file) {
  const source = await loadImage(file);
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source.image, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!jpeg) throw new PhotoError('decode_failed');

    const thumbScale = Math.min(1, THUMB_SIDE / Math.max(canvas.width, canvas.height));
    const thumb = document.createElement('canvas');
    thumb.width = Math.round(canvas.width * thumbScale);
    thumb.height = Math.round(canvas.height * thumbScale);
    thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
    const thumbUrl = thumb.toDataURL('image/jpeg', 0.7);
    thumb.width = thumb.height = 0;

    return { pixels, jpeg, thumbUrl };
  } finally {
    canvas.width = canvas.height = 0;
    source.release();
  }
}

async function loadImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Lanjut ke cara <img> (mis. browser lama).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoError('decode_failed');
  }
}

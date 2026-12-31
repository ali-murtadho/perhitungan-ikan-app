/**
 * Pemanggil Google Gemini API (generateContent) yang dipakai bersama oleh
 * fitur baca foto timbangan dan chat AI.
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 15_000;

export class GeminiError extends Error {
  /** code: ai_unavailable | ai_quota | ai_error */
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

/**
 * Mengirim satu permintaan generateContent dan mengembalikan `candidates[0].content`.
 * Coba ulang sekali bila Gemini sedang ramai (503).
 */
export async function generateContent(body) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError('ai_unavailable', 'GEMINI_API_KEY belum diatur.');
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;

  let res = await call(apiKey, model, body);
  if (res.status === 503) {
    await new Promise((r) => setTimeout(r, 1000));
    res = await call(apiKey, model, body);
  }

  if (res.status === 429) throw new GeminiError('ai_quota', 'Kuota Gemini habis.');
  if (!res.ok) {
    // Hanya status + pesan singkat dari Google; isi permintaan tidak pernah dicatat.
    const err = await res.json().catch(() => null);
    throw new GeminiError('ai_error', `Gemini ${res.status}: ${err?.error?.message ?? 'unknown'}`);
  }

  const data = await res.json();
  const content = data?.candidates?.[0]?.content;
  if (!content?.parts?.length) {
    const reason = data?.promptFeedback?.blockReason ?? data?.candidates?.[0]?.finishReason ?? 'kosong';
    throw new GeminiError('ai_error', `Jawaban Gemini kosong (${reason}).`);
  }
  return content;
}

async function call(apiKey, model, body) {
  try {
    return await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new GeminiError('ai_error', `Gagal menghubungi Gemini: ${err.name}`);
  }
}

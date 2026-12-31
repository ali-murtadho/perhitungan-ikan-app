/**
 * Membaca angka timbangan dari foto memakai Google Gemini API.
 *
 * Foto hanya diteruskan ke Gemini lalu dilepas dari memori: tidak ditulis ke
 * disk, database, maupun log. Catatan: pada paket gratis, Google dapat memakai
 * data yang dikirim untuk meningkatkan produknya.
 */
import { GeminiError, generateContent } from './gemini.js';

// Nama lama tetap diekspor agar pemanggil yang ada tidak berubah.
export { GeminiError as ScaleAiError };

const PROMPT = `This photo should show the LCD screen of a digital hanging scale (seven-segment digits).
Read the number on the screen exactly as displayed, including the decimal point and leading zeros (for example "18.60" or "0.840").
Rules:
- If there is no scale display in the photo, use status "no_display".
- If there is a display but any digit or the decimal point is not clearly legible (blurry, glare, cut off), use status "unreadable". Never guess.
- unit: the unit shown next to the number ("kg", "lb", "oz", "g"), or null if none is visible.
- locked: true only if a "LOCK" indicator is visibly lit on the display.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    status: { type: 'STRING', enum: ['ok', 'no_display', 'unreadable'] },
    reading: { type: 'STRING', nullable: true, description: 'Number exactly as displayed, e.g. "18.60"' },
    unit: { type: 'STRING', nullable: true },
    locked: { type: 'BOOLEAN' },
  },
  required: ['status', 'reading', 'unit', 'locked'],
};

/**
 * @param {Buffer} image  JPEG/PNG/WebP
 * @param {string} mimeType
 * @returns {Promise<{ok: true, value: number, text: string, unit: string|null, locked: boolean}
 *                  | {ok: false, reason: 'no_display'|'unreadable'|'wrong_unit', unit?: string}>}
 */
export async function readScaleWithAi(image, mimeType) {
  const content = await generateContent({
    contents: [
      { role: 'user', parts: [{ inlineData: { mimeType, data: image.toString('base64') } }, { text: PROMPT }] },
    ],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
  });

  const text = content.parts.find((p) => typeof p.text === 'string')?.text;
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new GeminiError('ai_error', 'Jawaban Gemini tidak berformat JSON.');
  }

  if (answer.status === 'no_display') return { ok: false, reason: 'no_display' };
  if (answer.status !== 'ok') return { ok: false, reason: 'unreadable' };

  const unit = typeof answer.unit === 'string' ? answer.unit.trim().toLowerCase() : null;
  if (unit && unit !== 'kg') return { ok: false, reason: 'wrong_unit', unit };

  // Jawaban model tidak dipercaya mentah-mentah: harus berupa angka desimal biasa.
  const reading = String(answer.reading ?? '').trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(reading)) return { ok: false, reason: 'unreadable' };

  return { ok: true, value: Number(reading), text: reading, unit, locked: answer.locked === true };
}

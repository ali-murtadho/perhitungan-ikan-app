/**
 * Chat AI untuk bertanya tentang data transaksi.
 *
 * Gemini TIDAK diberi akses langsung ke database. Ia hanya boleh memanggil
 * alat baca-saja di bawah ini (query SQL berparameter); angka dihitung oleh
 * database, lalu Gemini merangkai jawabannya. Nomor telepon pemasok tidak
 * pernah dikirim ke AI.
 */
import { GeminiError, generateContent } from './gemini.js';

const TZ = 'Asia/Jakarta';
const MAX_STEPS = 5;
export const CHAT_LIMITS = { maxMessages: 12, maxChars: 1000 };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE = `(t.transaction_date AT TIME ZONE '${TZ}')::date`;

class ToolError extends Error {}

function dateRange(args) {
  const { start_date: start, end_date: end } = args ?? {};
  if (!DATE_RE.test(start ?? '') || !DATE_RE.test(end ?? '')) {
    throw new ToolError('start_date dan end_date wajib berformat YYYY-MM-DD.');
  }
  if (start > end) throw new ToolError('start_date harus sebelum atau sama dengan end_date.');
  return [start, end];
}

function supplierPattern(name) {
  if (typeof name !== 'string' || !name.trim()) return null;
  // Escape wildcard LIKE agar nama dicari apa adanya.
  return `%${name.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function clampLimit(n, def, max) {
  const v = Number.isInteger(n) ? n : def;
  return Math.min(Math.max(v, 1), max);
}

const TOOLS = {
  get_summary: {
    description:
      'Ringkasan total transaksi dalam rentang tanggal (inklusif): jumlah transaksi, jumlah ember, berat kotor, berat bersih (netto), total bayar, rata-rata harga per kg, dan jumlah pemasok. Bisa difilter satu pemasok.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        supplier_name: { type: 'STRING', description: 'Opsional. Sebagian nama pemasok.' },
      },
      required: ['start_date', 'end_date'],
    },
    async run(args, query) {
      const [start, end] = dateRange(args);
      const { rows } = await query(
        `SELECT COUNT(*)::int AS jumlah_transaksi,
                COALESCE(SUM(t.total_weigh_count), 0)::int AS jumlah_ember,
                COALESCE(SUM(t.total_gross_weight), 0) AS berat_kotor_kg,
                COALESCE(SUM(t.total_net_weight), 0) AS berat_bersih_kg,
                COALESCE(SUM(t.total_amount), 0) AS total_bayar_rp,
                ROUND(SUM(t.total_amount) / NULLIF(SUM(t.total_net_weight), 0), 0) AS rata_harga_per_kg_rp,
                COUNT(DISTINCT t.supplier_id)::int AS jumlah_pemasok
         FROM transactions t JOIN suppliers s ON s.id = t.supplier_id
         WHERE ${LOCAL_DATE} BETWEEN $1 AND $2
           AND ($3::text IS NULL OR s.name ILIKE $3)`,
        [start, end, supplierPattern(args.supplier_name)],
      );
      return rows[0];
    },
  },

  get_supplier_ranking: {
    description: 'Peringkat pemasok dalam rentang tanggal (inklusif), diurutkan berdasarkan total bayar atau berat bersih.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        order_by: { type: 'STRING', enum: ['total_bayar', 'berat_bersih', 'jumlah_transaksi'] },
        limit: { type: 'INTEGER', description: '1-20, default 10' },
      },
      required: ['start_date', 'end_date'],
    },
    async run(args, query) {
      const [start, end] = dateRange(args);
      const orderBy = {
        total_bayar: 'total_bayar_rp',
        berat_bersih: 'berat_bersih_kg',
        jumlah_transaksi: 'jumlah_transaksi',
      }[args.order_by] ?? 'total_bayar_rp';
      const { rows } = await query(
        `SELECT s.name AS pemasok,
                COUNT(*)::int AS jumlah_transaksi,
                SUM(t.total_net_weight) AS berat_bersih_kg,
                SUM(t.total_amount) AS total_bayar_rp
         FROM transactions t JOIN suppliers s ON s.id = t.supplier_id
         WHERE ${LOCAL_DATE} BETWEEN $1 AND $2
         GROUP BY s.id, s.name
         ORDER BY ${orderBy} DESC
         LIMIT $3`,
        [start, end, clampLimit(args.limit, 10, 20)],
      );
      return { pemasok: rows };
    },
  },

  get_daily_totals: {
    description: 'Total per hari dalam rentang tanggal (inklusif, maksimal 62 hari). Hari tanpa transaksi tidak muncul.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD' },
      },
      required: ['start_date', 'end_date'],
    },
    async run(args, query) {
      const [start, end] = dateRange(args);
      const { rows } = await query(
        `SELECT to_char(${LOCAL_DATE}, 'YYYY-MM-DD') AS tanggal,
                COUNT(*)::int AS jumlah_transaksi,
                SUM(t.total_net_weight) AS berat_bersih_kg,
                SUM(t.total_amount) AS total_bayar_rp
         FROM transactions t
         WHERE ${LOCAL_DATE} BETWEEN $1 AND $2
         GROUP BY 1
         ORDER BY 1
         LIMIT 62`,
        [start, end],
      );
      return { per_hari: rows };
    },
  },

  list_transactions: {
    description: 'Daftar transaksi dalam rentang tanggal (inklusif), terbaru atau terbesar dulu. Bisa difilter satu pemasok.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD' },
        supplier_name: { type: 'STRING', description: 'Opsional. Sebagian nama pemasok.' },
        order_by: { type: 'STRING', enum: ['terbaru', 'total_bayar_terbesar', 'berat_terbesar'] },
        limit: { type: 'INTEGER', description: '1-20, default 10' },
      },
      required: ['start_date', 'end_date'],
    },
    async run(args, query) {
      const [start, end] = dateRange(args);
      const orderBy = {
        terbaru: 't.transaction_date DESC',
        total_bayar_terbesar: 't.total_amount DESC',
        berat_terbesar: 't.total_net_weight DESC',
      }[args.order_by] ?? 't.transaction_date DESC';
      const { rows } = await query(
        `SELECT to_char(t.transaction_date AT TIME ZONE '${TZ}', 'YYYY-MM-DD HH24:MI') AS waktu,
                s.name AS pemasok,
                t.total_weigh_count AS jumlah_ember,
                t.total_net_weight AS berat_bersih_kg,
                t.price_per_kg AS harga_per_kg_rp,
                t.total_amount AS total_bayar_rp
         FROM transactions t JOIN suppliers s ON s.id = t.supplier_id
         WHERE ${LOCAL_DATE} BETWEEN $1 AND $2
           AND ($3::text IS NULL OR s.name ILIKE $3)
         ORDER BY ${orderBy}
         LIMIT $4`,
        [start, end, supplierPattern(args.supplier_name), clampLimit(args.limit, 10, 20)],
      );
      return { transaksi: rows };
    },
  },

  list_suppliers: {
    description: 'Daftar semua pemasok beserta jumlah transaksi dan tanggal transaksi terakhir.',
    parameters: { type: 'OBJECT', properties: {} },
    async run(_args, query) {
      const { rows } = await query(
        `SELECT s.name AS pemasok,
                COUNT(t.id)::int AS jumlah_transaksi,
                to_char(MAX(t.transaction_date) AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS transaksi_terakhir
         FROM suppliers s LEFT JOIN transactions t ON t.supplier_id = s.id
         GROUP BY s.id, s.name
         ORDER BY s.name
         LIMIT 200`,
      );
      return { pemasok: rows };
    },
  },
};

const FUNCTION_DECLARATIONS = Object.entries(TOOLS).map(([name, t]) => ({
  name,
  description: t.description,
  parameters: t.parameters,
}));

function todayInJakarta(now) {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, dateStyle: 'short' }).format(now);
  const day = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, weekday: 'long' }).format(now);
  return `${day}, ${d}`;
}

function systemInstruction(now) {
  return `Namamu "Juragan", asisten AI analisis data untuk usaha penerimaan ikan (aplikasi "Kalkulator Ikan").
Gaya bicara: ramah, santai tapi sopan, seperti juragan ikan yang paham angka. Sapa pengguna dengan "Bos" sesekali, jangan berlebihan.
Jika ditanya siapa kamu, perkenalkan diri sebagai Juragan.
Hari ini: ${todayInJakarta(now)} (zona waktu WIB).

Data: transaksi penerimaan ikan dari pemasok. Tiap transaksi punya jumlah ember, berat kotor, berat bersih (netto = kotor − berat ember), harga per kg, dan total bayar.

Aturan:
- Untuk angka apa pun, SELALU panggil alat yang tersedia. Jangan pernah mengarang atau menghitung angka sendiri di luar hasil alat.
- Tentukan rentang tanggal sendiri dari pertanyaan (mis. "minggu ini" = Senin minggu ini s.d. hari ini; "bulan lalu" = tanggal 1 s.d. akhir bulan lalu). Jika tidak disebut, pakai 30 hari terakhir dan sebutkan rentangnya.
- Jika nama bulan disebut tanpa tahun, pakai bulan itu yang PALING BARU dan tidak di masa depan (contoh: hari ini 31 Des 2026 → "November" = November 2026). Selalu sebutkan tahunnya di jawaban.
- Jawab dalam Bahasa Indonesia, singkat dan jelas. Format uang "Rp 1.234.567", berat "12,5 Kg", tanggal "5 Jan 2027".
- Jika hasil kosong, katakan belum ada data untuk periode itu.
- Kamu hanya bisa MEMBACA data. Jika diminta mengubah atau menghapus data, jelaskan bahwa itu harus dilakukan lewat aplikasi.
- Tolak dengan sopan pertanyaan yang tidak berkaitan dengan data usaha ini.
- Gunakan teks biasa; boleh **tebal** dan daftar dengan "- ". Jangan pakai tabel.`;
}

/** Mengubah riwayat chat dari klien menjadi `contents` Gemini, dengan validasi. */
export function toContents(messages) {
  if (!Array.isArray(messages) || messages.length === 0) throw new ToolError('Pesan kosong.');
  const recent = messages.slice(-CHAT_LIMITS.maxMessages);
  const contents = recent.map((m) => {
    const role = m?.role === 'assistant' ? 'model' : m?.role === 'user' ? 'user' : null;
    const text = typeof m?.content === 'string' ? m.content.trim() : '';
    if (!role || !text) throw new ToolError('Format pesan tidak valid.');
    if (text.length > CHAT_LIMITS.maxChars) throw new ToolError(`Pesan maksimal ${CHAT_LIMITS.maxChars} karakter.`);
    return { role, parts: [{ text }] };
  });
  if (contents.at(-1).role !== 'user') throw new ToolError('Pesan terakhir harus dari pengguna.');
  // Gemini mensyaratkan percakapan diawali pengguna.
  while (contents[0].role !== 'user') contents.shift();
  return contents;
}

export { ToolError as ChatInputError };

/**
 * @param {{messages: {role: 'user'|'assistant', content: string}[], query: Function, now?: Date}} opts
 * @returns {Promise<string>} jawaban AI
 */
export async function runChat({ messages, query, now = new Date() }) {
  const contents = toContents(messages);
  const request = {
    systemInstruction: { parts: [{ text: systemInstruction(now) }] },
    tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
    generationConfig: { temperature: 0.2 },
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    const content = await generateContent({ ...request, contents });
    const calls = content.parts.filter((p) => p.functionCall);

    if (calls.length === 0) {
      const text = content.parts
        .filter((p) => typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();
      if (!text) throw new GeminiError('ai_error', 'Jawaban Gemini kosong.');
      return text;
    }

    // Kirim balik giliran model apa adanya (termasuk thought signature) lalu hasil alat.
    contents.push({ role: 'model', parts: content.parts });
    const responses = await Promise.all(
      calls.map(async ({ functionCall: { name, args } }) => {
        const tool = TOOLS[name];
        let response;
        try {
          if (!tool) throw new ToolError(`Alat "${name}" tidak ada.`);
          response = { result: await tool.run(args ?? {}, query) };
        } catch (err) {
          if (!(err instanceof ToolError)) throw err;
          response = { error: err.message };
        }
        return { functionResponse: { name, response } };
      }),
    );
    contents.push({ role: 'user', parts: responses });
  }

  throw new GeminiError('ai_error', 'Terlalu banyak langkah untuk menjawab pertanyaan ini.');
}

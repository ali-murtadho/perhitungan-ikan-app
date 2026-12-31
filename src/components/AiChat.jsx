import { Fragment, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, RotateCcw, SendHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { Sheet } from './Sheet.jsx';

const MAX_CHARS = 1000;

const SUGGESTIONS = [
  'Berapa total pembayaran bulan ini?',
  'Pemasok mana yang paling banyak kirim ikan bulan ini?',
  'Bandingkan total minggu ini dengan minggu lalu',
  'Transaksi terbesar 30 hari terakhir apa saja?',
];

const ERROR_TEXT = {
  rate_limited: 'Terlalu banyak pertanyaan. Tunggu sekitar 1 menit lalu coba lagi.',
  ai_quota: 'Kuota AI untuk hari ini habis. Coba lagi nanti.',
  ai_unavailable: 'Fitur AI belum diaktifkan di server.',
  offline: 'Tidak dapat terhubung ke server. Periksa koneksi internet.',
};

/**
 * Tombol mengambang + panel chat untuk bertanya tentang data transaksi.
 * Riwayat chat hanya ada selama aplikasi terbuka (tidak disimpan).
 */
export function AiChat() {
  const [open, setOpen] = useState(false);
  // { role: 'user' | 'assistant', content }
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null); // { text, retry: messages }
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: 'end' });
  }, [open, messages, loading, error]);

  async function send(history) {
    setLoading(true);
    setError(null);
    try {
      const { reply } = await api.chat(history);
      setMessages([...history, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError({ text: ERROR_TEXT[err.code] ?? 'AI sedang tidak bisa menjawab. Coba lagi.', retry: history });
    } finally {
      setLoading(false);
    }
  }

  function ask(text) {
    const q = text.trim();
    if (!q || loading) return;
    const history = [...messages, { role: 'user', content: q }];
    setMessages(history);
    setInput('');
    send(history);
  }

  function reset() {
    setMessages([]);
    setError(null);
    inputRef.current?.focus();
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 py-3 pr-5 pl-4 font-semibold text-white shadow-lg shadow-blue-900/20 transition-transform hover:scale-105 active:scale-95 print:hidden"
        aria-label="Tanya Juragan, asisten AI untuk data transaksi"
      >
        <Sparkles className="size-5" /> Tanya Juragan
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Juragan · Asisten AI"
        icon={Sparkles}
        footer={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="flex items-end gap-2"
          >
            {messages.length > 0 && (
              <button
                type="button"
                onClick={reset}
                disabled={loading}
                className="rounded-lg p-3 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="Mulai percakapan baru"
                title="Mulai percakapan baru"
              >
                <Trash2 className="size-5" />
              </button>
            )}
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              rows={1}
              placeholder="Tanya tentang transaksi, pemasok…"
              aria-label="Pertanyaan untuk AI"
              className="input max-h-32 min-h-12 flex-1 resize-none py-2.5"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              aria-label="Kirim"
            >
              <SendHorizontal className="size-5" />
            </button>
          </form>
        }
      >
        <div className="flex min-h-[40dvh] flex-col gap-3">
          {messages.length === 0 && !loading && (
            <div className="py-2 text-center">
              <Bot className="mx-auto mb-2 size-10 text-blue-500" />
              <p className="font-semibold text-slate-700">Halo, saya Juragan!</p>
              <p className="text-sm text-slate-600">Tanya apa saja tentang transaksi dan pemasok Anda.</p>
              <p className="mb-4 text-sm text-slate-500">AI hanya bisa membaca data, tidak bisa mengubah atau menghapus.</p>
              <div className="flex flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => ask(s)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-sm text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="ml-10 self-end rounded-2xl rounded-br-sm bg-blue-600 px-4 py-2.5 text-white">
                <p className="whitespace-pre-wrap">{m.content}</p>
              </div>
            ) : (
              <div key={i} className="mr-6 flex gap-2 self-start">
                <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-600">
                  <Sparkles className="size-4" />
                </span>
                <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-slate-700">
                  <RichText text={m.content} />
                </div>
              </div>
            ),
          )}

          {loading && (
            <div className="flex items-center gap-2 self-start text-sm text-slate-500">
              <Loader2 className="size-4 animate-spin" /> Sedang menganalisis data…
            </div>
          )}

          {error && (
            <div className="self-start rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <p>{error.text}</p>
              <button
                onClick={() => send(error.retry)}
                className="mt-2 flex items-center gap-1 font-semibold text-red-700 hover:underline"
              >
                <RotateCcw className="size-4" /> Coba lagi
              </button>
            </div>
          )}

          <p className="mt-auto pt-2 text-center text-[11px] text-slate-400">
            Juragan adalah AI (Google Gemini) yang membaca data aplikasi. Periksa kembali angka penting.
          </p>
          <div ref={endRef} />
        </div>
      </Sheet>
    </>
  );
}

/** Format ringan: **tebal**, daftar "- ", dan baris baru. Tanpa HTML mentah. */
function RichText({ text }) {
  const lines = text.split('\n');
  const blocks = [];
  let list = null;
  lines.forEach((line, i) => {
    const item = line.match(/^\s*[-*•]\s+(.*)$/);
    if (item) {
      if (!list) blocks.push((list = { type: 'ul', items: [] }));
      list.items.push(item[1]);
    } else {
      list = null;
      if (line.trim()) blocks.push({ type: 'p', text: line, key: i });
    }
  });
  return (
    <div className="space-y-1.5 text-[15px] leading-relaxed">
      {blocks.map((b, i) =>
        b.type === 'ul' ? (
          <ul key={i} className="list-disc space-y-0.5 pl-5">
            {b.items.map((it, j) => (
              <li key={j}>
                <Bold text={it} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            <Bold text={b.text} />
          </p>
        ),
      )}
    </div>
  );
}

function Bold({ text }) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-semibold text-slate-900">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

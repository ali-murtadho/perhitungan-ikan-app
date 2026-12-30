import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';

/**
 * Modal pengganti confirm()/alert() bawaan browser.
 *
 *   const dialog = useDialog();
 *   if (await dialog.confirm({ title, message, confirmText: 'Hapus', danger: true })) { ... }
 *   dialog.success('Transaksi dihapus.');
 *   dialog.error(err.message);
 */
const DialogContext = createContext(null);

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialog harus dipakai di dalam <DialogProvider>.');
  return ctx;
}

const VARIANTS = {
  success: { icon: CheckCircle2, ring: 'bg-emerald-100 text-emerald-600', button: 'bg-emerald-500 hover:bg-emerald-600', title: 'Berhasil' },
  error: { icon: XCircle, ring: 'bg-red-100 text-red-600', button: 'bg-red-600 hover:bg-red-700', title: 'Terjadi Kesalahan' },
  info: { icon: Info, ring: 'bg-blue-100 text-blue-600', button: 'bg-blue-600 hover:bg-blue-700', title: 'Informasi' },
  confirm: { icon: AlertTriangle, ring: 'bg-amber-100 text-amber-600', button: 'bg-blue-600 hover:bg-blue-700', title: 'Konfirmasi' },
  danger: { icon: AlertTriangle, ring: 'bg-red-100 text-red-600', button: 'bg-red-600 hover:bg-red-700', title: 'Konfirmasi' },
};

// Modal sukses menutup sendiri agar alur kerja tidak terhambat.
const SUCCESS_AUTO_CLOSE_MS = 1800;

export function DialogProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const resolveRef = useRef(null);

  const close = useCallback((result) => {
    resolveRef.current?.(result);
    resolveRef.current = null;
    setDialog(null);
  }, []);

  const open = useCallback((options) => {
    // Dialog lama yang masih terbuka dianggap dibatalkan.
    resolveRef.current?.(false);
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      setDialog({ ...options, key: Date.now() });
    });
  }, []);

  const api = useMemo(() => {
    const notify = (variant) => (messageOrOptions) =>
      open({
        variant,
        ...(typeof messageOrOptions === 'string' ? { message: messageOrOptions } : messageOrOptions),
      });
    return {
      confirm: ({ danger, ...options }) => open({ variant: danger ? 'danger' : 'confirm', isConfirm: true, ...options }),
      success: notify('success'),
      error: notify('error'),
      info: notify('info'),
    };
  }, [open]);

  return (
    <DialogContext.Provider value={api}>
      {children}
      {dialog && <DialogModal key={dialog.key} dialog={dialog} onClose={close} />}
    </DialogContext.Provider>
  );
}

function DialogModal({ dialog, onClose }) {
  const variant = VARIANTS[dialog.variant] ?? VARIANTS.info;
  const Icon = variant.icon;
  const primaryRef = useRef(null);
  const autoClose = dialog.variant === 'success' && dialog.autoClose !== false;

  useEffect(() => {
    primaryRef.current?.focus();
    // Fase capture + stopPropagation: Escape hanya menutup dialog,
    // bukan juga sheet yang ada di belakangnya.
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => {
    if (!autoClose) return;
    const t = setTimeout(() => onClose(true), SUCCESS_AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [autoClose, onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex animate-fade-in items-center justify-center bg-slate-900/60 p-4 print:hidden"
      onClick={() => onClose(false)}
    >
      <div
        role={dialog.isConfirm ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="dialog-title"
        aria-describedby="dialog-message"
        className="w-full max-w-sm animate-pop-in overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center px-6 pt-6 pb-5 text-center">
          <div className={`mb-4 flex size-14 items-center justify-center rounded-full ${variant.ring}`}>
            <Icon className="size-7" />
          </div>
          <h2 id="dialog-title" className="text-lg font-bold text-slate-800">
            {dialog.title ?? variant.title}
          </h2>
          {dialog.message && (
            <p id="dialog-message" className="mt-1.5 text-sm whitespace-pre-line text-slate-600">
              {dialog.message}
            </p>
          )}
        </div>

        <div className="flex gap-3 border-t border-slate-100 bg-slate-50 p-4">
          {dialog.isConfirm && (
            <button
              onClick={() => onClose(false)}
              className="flex-1 rounded-xl border border-slate-300 bg-white py-3 font-bold text-slate-600 hover:bg-slate-100"
            >
              {dialog.cancelText ?? 'Batal'}
            </button>
          )}
          <button
            ref={primaryRef}
            onClick={() => onClose(true)}
            className={`flex-1 rounded-xl py-3 font-bold text-white focus:ring-2 focus:ring-offset-2 focus:outline-none ${variant.button}`}
          >
            {dialog.confirmText ?? (dialog.isConfirm ? 'Ya, Lanjutkan' : 'OK')}
          </button>
        </div>

        {autoClose && <div className="h-1 origin-left animate-shrink bg-emerald-400" />}
      </div>
    </div>
  );
}

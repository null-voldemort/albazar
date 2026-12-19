import {AlertCircle, CheckCircle2, Info, X} from 'lucide-react';
import {useStore} from '../../context/StoreContext';

export function ToastContainer() {
  const {toasts, removeToast} = useStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none no-print"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-card border shadow-lg text-sm bg-bg text-heading transition-all ${
            t.type === 'error'
              ? 'border-rose-300'
              : t.type === 'info'
              ? 'border-border'
              : 'border-primary/40'
          }`}
        >
          {t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
          ) : t.type === 'info' ? (
            <Info className="w-4 h-4 text-muted mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-primary mt-0.5 shrink-0" />
          )}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => removeToast(t.id)}
            aria-label="Dismiss notification"
            className="text-muted hover:text-heading cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

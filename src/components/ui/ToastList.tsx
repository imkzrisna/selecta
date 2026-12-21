import type { Toast } from "../../lib/types";

type Props = { toasts: Toast[]; onClose: (id: number) => void };

export default function ToastList({ toasts, onClose }: Props) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          className={`toast mono toast-${t.kind}${t.kind === "warn" ? " shake-" + (((t.n ?? 0) % 2) + 1) + (((t.n ?? 0) > 8) ? " shake-strong" : ((t.n ?? 0) > 4) ? " shake-mid" : "") : ""}`}
          key={t.id}
          style={{ ["--ttl" as string]: `${t.ttl ?? 4200}ms` }}
          role={t.kind === "error" ? "alert" : undefined}
        >
          <span className="toast-ico" aria-hidden="true">
            {t.kind === "success" ? "✓" : t.kind === "wait" ? "" : t.kind === "warn" ? "!" : t.kind === "error" ? "×" : "i"}
          </span>
          <div className="toast-body">
            {t.title && <div className="toast-title">{t.title}</div>}
            <div className="toast-msg">{t.message}</div>
            {t.progress !== undefined && (
              <div className="toast-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(t.progress * 100)}%` }} />
              </div>
            )}
          </div>
          <button
            type="button"
            className="toast-close"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Tutup notifikasi"
            onClick={() => onClose(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

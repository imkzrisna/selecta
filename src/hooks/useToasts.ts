import { useCallback, useRef, useState } from "react";
import type { Toast, ToastKind } from "../lib/types";

let toastId = 0;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismissToast = useCallback((key: string) => {
    setToasts((cur) => cur.filter((n) => n.key !== key));
  }, []);
  const dismissWaiting = useCallback(() => {
    setToasts((cur) => {
      const next = cur.filter((n) => n.kind !== "wait" && n.kind !== "warn");
      return next.length === cur.length ? cur : next;
    });
  }, []);
  const shakeToast = useCallback((strength: number) => {
    const el = document.querySelector<HTMLElement>(".toast.toast-warn");
    if (!el) return;
    if (strength >= 5) el.classList.add("is-lockout");
    if (strength > 5) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const px = 4 + strength;
    el.getAnimations().forEach((x) => x.cancel());
    el.animate(
      [
        { transform: "translateX(0)" },
        { transform: `translateX(${-px}px)` },
        { transform: `translateX(${px * 0.8}px)` },
        { transform: `translateX(${-px * 0.5}px)` },
        { transform: `translateX(${px * 0.25}px)` },
        { transform: "translateX(0)" },
      ],
      { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, []);
  const toastTimers = useRef<Map<number, number>>(new Map());
  const pushToast = useCallback(
    (
      message: string,
      kind: ToastKind = "info",
      key?: string,
      ttl = 4200,
      extra?: { title?: string; progress?: number; n?: number },
    ) => {
      const arm = (id: number) => {
        const old = toastTimers.current.get(id);
        if (old) window.clearTimeout(old);
        toastTimers.current.set(
          id,
          window.setTimeout(() => {
            toastTimers.current.delete(id);
            setToasts((x) => x.filter((n) => n.id !== id));
          }, ttl),
        );
      };
      setToasts((cur) => {
        const same = cur.find((n) => (key ? n.key === key : n.message === message));
        if (same) {
          arm(same.id);
          return cur.map((n) => (n.id === same.id ? { ...n, message, kind, ttl, ...extra } : n));
        }
        const id = ++toastId;
        arm(id);
        // Dua slot tetap: proses (wait) di atas, satu notifikasi lain di bawah.
        const wait = kind === "wait";
        const keep = cur.filter((n) => n.kind === "error" || (n.kind === "wait") !== wait);
        return [...keep, { id, message, kind, key, ttl, ...extra }]
          .sort((a, b) => Number(b.kind === "wait") - Number(a.kind === "wait"))
          .slice(0, 3);
      });
    },
    [],
  );

  const closeToast = useCallback((id: number) => {
    setToasts((x) => x.filter((n) => n.id !== id));
  }, []);

  return { toasts, pushToast, dismissToast, dismissWaiting, shakeToast, closeToast };
}

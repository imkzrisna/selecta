import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

// Menahan isi tetap terpasang sebentar setelah show=false supaya animasi keluar
// sempat berjalan. Pembungkusnya `display: contents`, jadi layout tidak berubah;
// kelas `is-leaving` dipakai CSS untuk animasi keluarnya.
export default function Presence({
  show,
  ms = 180,
  children,
}: {
  show: boolean;
  ms?: number;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(show);
  const last = useRef<ReactNode>(null);
  if (show) last.current = children;

  useEffect(() => {
    if (show) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(
      () => {
        setMounted(false);
        last.current = null;
      },
      reduce ? 0 : ms,
    );
    return () => window.clearTimeout(t);
  }, [show, mounted, ms]);

  if (!show && !mounted) return null;
  return (
    <div className={`presence${show ? "" : " is-leaving"}`}>
      {show ? children : last.current}
    </div>
  );
}

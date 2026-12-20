import { useEffect, useRef, useState } from "react";

// Angka yang bergeser halus ke target baru (bukan melompat). Langsung ke target
// kalau pengguna meminta reduce motion.
export function useSmoothNumber(target: number, ms = 450): number {
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cur.current = target;
      setV(target);
      return;
    }
    const from = cur.current;
    if (from === target) return;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const val = from + (target - from) * (1 - Math.pow(1 - k, 3));
      cur.current = val;
      setV(Math.round(val));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

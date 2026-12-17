import { useRef, type PointerEvent, type MouseEvent } from "react";

const START_PX = 6; // di bawah ini masih dianggap klik

export function useCardDrag(enabled: boolean) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    start.current = null;
    const el = e.currentTarget;
    el.style.transition = "translate 0.25s ease-out, rotate 0.25s ease-out";
    el.style.translate = "";
    el.style.rotate = "";
    window.setTimeout(() => (el.style.transition = ""), 260);
  };

  return {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      dragged.current = false;
      if (!enabled || e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (!start.current) return;
      if (e.buttons === 0) return release(e);
      const dx = e.clientX - start.current.x;
      const dy = e.clientY - start.current.y;
      const el = e.currentTarget;
      if (!dragged.current) {
        if (Math.abs(dx) < START_PX || Math.abs(dx) < Math.abs(dy)) return;
        dragged.current = true;
        el.setPointerCapture(e.pointerId);
        el.style.transition = "none";
      }
      // translate/rotate terpisah dari transform, jadi tidak bentrok dengan animasi kartu.
      el.style.translate = `${dx}px 0`;
      el.style.rotate = `${Math.max(-8, Math.min(8, dx / 25))}deg`;
    },
    onPointerUp: release,
    onPointerCancel: release,
    // Setelah menggeser, jangan sampai mode zoom ikut terbuka.
    onClickCapture: (e: MouseEvent<HTMLDivElement>) => {
      if (dragged.current) e.stopPropagation();
      dragged.current = false;
    },
  };
}

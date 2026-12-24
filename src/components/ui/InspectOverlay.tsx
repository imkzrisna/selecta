import { useEffect, useRef, useState } from "react";
import { autoOffset, clampOffset, clampScale, zoomAround } from "../../lib/inspectView";

// Posisi mouse terakhir, dilacak sejak aplikasi dibuka supaya overlay
// langsung mengarah ke area yang sedang ditunjuk kursor.
const last = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
window.addEventListener(
  "mousemove",
  (e) => {
    last.x = e.clientX;
    last.y = e.clientY;
  },
  { passive: true },
);

// Foto asli 1:1 piksel layar. Tahan Z, lalu: scroll atau pinch untuk zoom,
// seret untuk menggeser. Sebelum zoom manual, gerak mouse menggeser area yang dilihat.
export default function InspectOverlay({ src }: { src: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const view = useRef({ s: 1, left: 0, top: 0, manual: false });
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [percent, setPercent] = useState(100);
  const [grabbing, setGrabbing] = useState(false);

  const place = () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth) return;
    const v = view.current;
    const dpr = window.devicePixelRatio || 1;
    const W = (img.naturalWidth / dpr) * v.s;
    const H = (img.naturalHeight / dpr) * v.s;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (v.manual) {
      v.left = clampOffset(v.left, W, vw);
      v.top = clampOffset(v.top, H, vh);
    } else {
      v.left = autoOffset(W, vw, last.x);
      v.top = autoOffset(H, vh, last.y);
    }
    img.style.width = `${W}px`;
    img.style.height = `${H}px`;
    img.style.left = `${v.left}px`;
    img.style.top = `${v.top}px`;
    setPercent(Math.round(v.s * 100));
  };

  useEffect(() => {
    place();
    window.addEventListener("mousemove", place);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("mousemove", place);
      window.removeEventListener("resize", place);
    };
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      // ctrlKey = pinch di touchpad; selain itu scroll biasa.
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const next = clampScale(v.s * factor);
      if (next === v.s) return;
      v.left = zoomAround(v.left, v.s, next, e.clientX);
      v.top = zoomAround(v.top, v.s, next, e.clientY);
      v.s = next;
      v.manual = true;
      place();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    const v = view.current;
    drag.current = { x: e.clientX, y: e.clientY, left: v.left, top: v.top };
    setGrabbing(true);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const v = view.current;
    v.left = d.left + (e.clientX - d.x);
    v.top = d.top + (e.clientY - d.y);
    v.manual = true;
    place();
  };
  const endDrag = (e: React.PointerEvent) => {
    drag.current = null;
    setGrabbing(false);
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
  };

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "#0b0b0c",
        overflow: "hidden",
        cursor: grabbing ? "grabbing" : "crosshair",
        touchAction: "none",
      }}
    >
      <img
        ref={imgRef}
        src={src}
        draggable={false}
        onLoad={place}
        style={{ position: "absolute", maxWidth: "none", userSelect: "none", pointerEvents: "none" }}
      />
      <span
        className="mono"
        style={{
          position: "absolute",
          left: 16,
          bottom: 16,
          padding: "6px 10px",
          borderRadius: 8,
          fontSize: 12,
          color: "#e4e4e7",
          background: "rgba(0,0,0,0.6)",
        }}
      >
        {percent}% · scroll atau pinch untuk zoom · seret untuk geser · lepas Z untuk kembali
      </span>
    </div>
  );
}

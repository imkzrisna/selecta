import { useEffect, useRef } from "react";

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

// Foto asli 1:1 piksel layar. Gerakkan mouse untuk menggeser area yang dilihat.
export default function InspectOverlay({ src }: { src: string }) {
  const imgRef = useRef<HTMLImageElement>(null);

  const place = () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth) return;
    const dpr = window.devicePixelRatio || 1;
    const w = img.naturalWidth / dpr;
    const h = img.naturalHeight / dpr;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    img.style.width = `${w}px`;
    img.style.height = `${h}px`;
    img.style.left = `${w <= vw ? (vw - w) / 2 : (vw - w) * (last.x / vw)}px`;
    img.style.top = `${h <= vh ? (vh - h) / 2 : (vh - h) * (last.y / vh)}px`;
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

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "#0b0b0c",
        overflow: "hidden",
        cursor: "crosshair",
      }}
    >
      <img
        ref={imgRef}
        src={src}
        draggable={false}
        onLoad={place}
        style={{ position: "absolute", maxWidth: "none", userSelect: "none" }}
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
        100% · lepas Z untuk kembali
      </span>
    </div>
  );
}

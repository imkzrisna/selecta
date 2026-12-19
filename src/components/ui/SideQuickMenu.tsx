import { useEffect, useRef, useState } from "react";
import type { SortMode, UndoMode } from "../../lib/types";

type Opt = { value: string; title: string; desc: string };

const SORT_OPTS: Opt[] = [
  { value: "newest", title: "Terbaru", desc: "Tanggal ubah terbaru dulu" },
  { value: "oldest", title: "Terlama", desc: "Tanggal ubah terlama dulu" },
  { value: "name", title: "Nama", desc: "A sampai Z, angka diurutkan alami" },
  { value: "size", title: "Ukuran", desc: "File terbesar dulu" },
];
const UNDO_OPTS: Opt[] = [
  { value: "all", title: "Semua gerakan", desc: "Membatalkan lewati dan pilih" },
  { value: "queue", title: "Antrean saja", desc: "Hanya mengembalikan yang dilewati" },
];
const SORT_SHORT: Record<SortMode, string> = {
  newest: "Terbaru",
  oldest: "Terlama",
  name: "Nama",
  size: "Ukuran",
};
const UNDO_SHORT: Record<UndoMode, string> = { all: "Semua", queue: "Antrean" };

const SortIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M2.5 4h11M2.5 8h7M2.5 12h3" />
  </svg>
);
const UndoIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5.5 3.5 2.5 6.5l3 3" />
    <path d="M2.5 6.5H9a3.5 3.5 0 0 1 0 7H6" />
  </svg>
);

type Props = {
  sortMode: SortMode;
  onSortMode: (m: SortMode) => void;
  undoMode: UndoMode;
  onUndoMode: (m: UndoMode) => void;
};

export default function SideQuickMenu(p: Props) {
  const [open, setOpen] = useState<null | "sort" | "undo">(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    const close = () => setOpen(null);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = (id: "sort" | "undo") => {
    if (open === id) {
      setOpen(null);
      return;
    }
    const r = rootRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(id);
  };

  const options = open === "sort" ? SORT_OPTS : UNDO_OPTS;
  const value = open === "sort" ? p.sortMode : p.undoMode;
  const pick = (v: string) => {
    if (open === "sort") p.onSortMode(v as SortMode);
    else p.onUndoMode(v as UndoMode);
    setOpen(null);
  };

  return (
    <div className="quick-row" ref={rootRef}>
      <div className="quick-item">
        <button
          type="button"
          className={`quick-btn${open === "sort" ? " is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open === "sort"}
          aria-label="Urutan foto"
          title="Urutan foto"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggle("sort")}
        >
          <SortIcon />
        </button>
        <span className="quick-caption">{SORT_SHORT[p.sortMode]}</span>
      </div>

      <div className="quick-item">
        <button
          type="button"
          className={`quick-btn${open === "undo" ? " is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open === "undo"}
          aria-label="Mode batal"
          title="Mode batal (⌘Z)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggle("undo")}
        >
          <UndoIcon />
        </button>
        <span className="quick-caption">Batal: {UNDO_SHORT[p.undoMode]}</span>
      </div>

      {open && (
        <div
          ref={popRef}
          className="quick-pop"
          role="menu"
          style={{ top: pos.top, right: pos.right }}
        >
          <div className="quick-pop-title">
            {open === "sort" ? "Urutan foto" : "Mode batal (⌘Z)"}
          </div>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={value === o.value}
              className={`quick-opt${value === o.value ? " is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o.value)}
            >
              <span className="quick-opt-text">
                <span className="quick-opt-title">{o.title}</span>
                <span className="quick-opt-desc">{o.desc}</span>
              </span>
              <span className="quick-opt-check" aria-hidden="true">
                {value === o.value ? "✓" : ""}
              </span>
            </button>
          ))}
          {open === "sort" && (
            <div className="quick-pop-note">Berlaku untuk foto yang belum diputuskan.</div>
          )}
        </div>
      )}
    </div>
  );
}

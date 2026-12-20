import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SortMode, UndoMode } from "../../lib/types";
import Presence from "./Presence";

type Id = "sort" | "undo";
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
const SORT_LABEL: Record<string, string> = {
  newest: "Terbaru",
  oldest: "Terlama",
  name: "Nama",
  size: "Ukuran",
};
const UNDO_LABEL: Record<string, string> = { all: "Semua gerakan", queue: "Antrean saja" };
const UNDO_BUBBLE: Record<string, string> = { all: "Semua", queue: "Antrean" };

const SortIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 3v11.5M2.5 12 5 14.5 7.5 12" />
    <path d="M9.5 4.5H12M9.5 8h4.5M9.5 11.5H16" />
  </svg>
);
const UndoIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 4H5.5A2.5 2.5 0 0 0 3 6.5v6A2.5 2.5 0 0 0 5.5 15h6a2.5 2.5 0 0 0 2.5-2.5v-1" />
    <path d="M14 9V7.5a2 2 0 0 0-2-2H8.5" />
    <path d="M10.5 3.5 8.5 5.5l2 2" />
  </svg>
);

type Props = {
  sortMode: SortMode;
  onSortMode: (m: SortMode) => void;
  undoMode: UndoMode;
  onUndoMode: (m: UndoMode) => void;
};

export default function SideQuickMenu(p: Props) {
  const [open, setOpen] = useState<Id | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const [ind, setInd] = useState<{ top: number; height: number } | null>(null);
  const [indAnim, setIndAnim] = useState(false);
  const [pulse, setPulse] = useState<Record<Id, number>>({ sort: 0, undo: 0 });
  const [bubble, setBubble] = useState<{ n: number; text: string } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const optRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const applyTimer = useRef<number | null>(null);
  const bubbleTimer = useRef<number | null>(null);
  const bubbleN = useRef(0);
  // Selalu pakai fungsi terbaru, karena perubahan diterapkan setelah jeda animasi.
  const latest = useRef(p);
  latest.current = p;

  const current: Record<Id, string> = { sort: p.sortMode, undo: p.undoMode };
  const value = open ? current[open] : "";
  const shown = pending ?? value;

  useEffect(() => {
    return () => {
      if (applyTimer.current) window.clearTimeout(applyTimer.current);
      if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
    };
  }, []);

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

  // Penanda pilihan: diukur dari opsi aktif, meluncur saat pilihan berganti.
  useLayoutEffect(() => {
    setIndAnim(false);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) {
      setInd(null);
      return;
    }
    const el = optRefs.current[shown];
    if (el) setInd({ top: el.offsetTop, height: el.offsetHeight });
  }, [open, shown]);
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => setIndAnim(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  const toggle = (id: Id) => {
    if (pending) return;
    if (open === id) {
      setOpen(null);
      return;
    }
    const r = rootRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(id);
  };

  const choose = (v: string) => {
    if (!open || pending) return;
    const id = open;
    if (v === current[id]) {
      setOpen(null);
      return;
    }
    setPending(v); // penanda meluncur ke opsi baru
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    applyTimer.current = window.setTimeout(() => {
      applyTimer.current = null;
      if (id === "sort") latest.current.onSortMode(v as SortMode);
      else latest.current.onUndoMode(v as UndoMode);
      setPending(null);
      setOpen(null);
      setPulse((c) => ({ ...c, [id]: c[id] + 1 }));
      const text =
        id === "sort" ? `Urutan: ${SORT_LABEL[v]}` : `Batal: ${UNDO_BUBBLE[v]}`;
      setBubble({ n: ++bubbleN.current, text });
      if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
      bubbleTimer.current = window.setTimeout(() => setBubble(null), 1900);
    }, reduce ? 0 : 240);
  };

  const renderBtn = (id: Id) => {
    const label = id === "sort" ? "Urutan foto" : "Mode batal";
    const cur = id === "sort" ? SORT_LABEL[p.sortMode] : UNDO_LABEL[p.undoMode];
    return (
      <div className="quick-item">
        <button
          type="button"
          className={`quick-btn${open === id ? " is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open === id}
          aria-label={`${label}: ${cur}`}
          title={`${label}: ${cur}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggle(id)}
        >
          {pulse[id] > 0 && <span key={`r${pulse[id]}`} className="quick-ring" aria-hidden="true" />}
          <span
            key={`i${pulse[id]}`}
            className={`quick-ico${pulse[id] > 0 ? ` is-swap-${id}` : ""}`}
          >
            {id === "sort" ? <SortIcon /> : <UndoIcon />}
          </span>
        </button>
      </div>
    );
  };

  const options = open === "sort" ? SORT_OPTS : UNDO_OPTS;

  return (
    <div className="quick-row" ref={rootRef}>
      {bubble && (
        <span key={bubble.n} className="quick-bubble" role="status">
          {bubble.text}
        </span>
      )}
      {renderBtn("sort")}
      {renderBtn("undo")}

      <Presence show={!!open} ms={140}>
      {open && (
        <div
          key={open}
          ref={popRef}
          className="quick-pop"
          role="menu"
          style={{ top: pos.top, right: pos.right }}
        >
          <div className="quick-pop-title">
            {open === "sort" ? "Urutan foto" : "Mode batal (⌘Z)"}
          </div>
          <div className="quick-opts">
            {ind && (
              <span
                className={`quick-ind${indAnim ? " is-anim" : ""}`}
                style={{ top: ind.top, height: ind.height }}
                aria-hidden="true"
              />
            )}
            {options.map((o) => (
              <button
                key={o.value}
                ref={(el) => {
                  optRefs.current[o.value] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={shown === o.value}
                className={`quick-opt${shown === o.value ? " is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o.value)}
              >
                <span className="quick-opt-text">
                  <span className="quick-opt-title">{o.title}</span>
                  <span className="quick-opt-desc">{o.desc}</span>
                </span>
                <span className="quick-opt-check" aria-hidden="true">
                  {shown === o.value ? "✓" : ""}
                </span>
              </button>
            ))}
          </div>
          {open === "sort" && (
            <div className="quick-pop-note">Berlaku untuk foto yang belum diputuskan.</div>
          )}
        </div>
      )}
      </Presence>
    </div>
  );
}

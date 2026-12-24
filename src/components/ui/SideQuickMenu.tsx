import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { UndoMode } from "../../lib/types";
import Presence from "./Presence";

type Opt = { value: string; title: string; desc: string };

const UNDO_OPTS: Opt[] = [
  { value: "all", title: "Semua gerakan", desc: "Membatalkan lewati dan pilih" },
  { value: "queue", title: "Antrean saja", desc: "Hanya mengembalikan yang dilewati" },
];
const UNDO_LABEL: Record<string, string> = { all: "Semua gerakan", queue: "Antrean saja" };
const UNDO_BUBBLE: Record<string, string> = { all: "Semua", queue: "Antrean" };

const UndoIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 4H5.5A2.5 2.5 0 0 0 3 6.5v6A2.5 2.5 0 0 0 5.5 15h6a2.5 2.5 0 0 0 2.5-2.5v-1" />
    <path d="M14 9V7.5a2 2 0 0 0-2-2H8.5" />
    <path d="M10.5 3.5 8.5 5.5l2 2" />
  </svg>
);

type Props = {
  undoMode: UndoMode;
  onUndoMode: (m: UndoMode) => void;
};

export default function SideQuickMenu(p: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const [ind, setInd] = useState<{ top: number; height: number } | null>(null);
  const [indAnim, setIndAnim] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [bubble, setBubble] = useState<{ n: number; text: string } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const optRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const applyTimer = useRef<number | null>(null);
  const bubbleTimer = useRef<number | null>(null);
  const bubbleN = useRef(0);
  const latest = useRef(p);
  latest.current = p;

  const shown = pending ?? p.undoMode;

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
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [open]);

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

  const toggle = () => {
    if (pending) return;
    if (open) {
      setOpen(false);
      return;
    }
    const r = rootRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(true);
  };

  const choose = (v: string) => {
    if (!open || pending) return;
    if (v === p.undoMode) {
      setOpen(false);
      return;
    }
    setPending(v);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    applyTimer.current = window.setTimeout(() => {
      applyTimer.current = null;
      latest.current.onUndoMode(v as UndoMode);
      setPending(null);
      setOpen(false);
      setPulse((c) => c + 1);
      setBubble({ n: ++bubbleN.current, text: `Batal: ${UNDO_BUBBLE[v]}` });
      if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
      bubbleTimer.current = window.setTimeout(() => setBubble(null), 1900);
    }, reduce ? 0 : 240);
  };

  const label = `Mode batal: ${UNDO_LABEL[p.undoMode]}`;

  return (
    <div className="quick-row" ref={rootRef}>
      {bubble && (
        <span key={bubble.n} className="quick-bubble" role="status">
          {bubble.text}
        </span>
      )}
      <div className="quick-item">
        <button
          type="button"
          className={`quick-btn${open ? " is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          title={label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggle}
        >
          {pulse > 0 && <span key={`r${pulse}`} className="quick-ring" aria-hidden="true" />}
          <span key={`i${pulse}`} className={`quick-ico${pulse > 0 ? " is-swap-undo" : ""}`}>
            <UndoIcon />
          </span>
        </button>
      </div>

      <Presence show={open} ms={140}>
        {open && (
          <div ref={popRef} className="quick-pop" role="menu" style={{ top: pos.top, right: pos.right }}>
            <div className="quick-pop-title">Mode batal (⌘Z)</div>
            <div className="quick-opts">
              {ind && (
                <span
                  className={`quick-ind${indAnim ? " is-anim" : ""}`}
                  style={{ top: ind.top, height: ind.height }}
                  aria-hidden="true"
                />
              )}
              {UNDO_OPTS.map((o) => (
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
          </div>
        )}
      </Presence>
    </div>
  );
}

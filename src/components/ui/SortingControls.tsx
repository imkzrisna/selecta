import { useEffect, useRef, useState } from "react";
import type { PhotoEntry } from "../../lib/types";

type Props = {
  current: PhotoEntry | undefined;
  immersive: boolean;
  isExiting: boolean;
  onToggleImmersive: () => void;
  onOpenFull: (p: PhotoEntry) => void;
};

const KEYS: Record<string, string> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  Backspace: "undo",
  f: "full",
  F: "full",
  "?": "help",
};

export default function SortingControls(p: Props) {
  const { current } = p;

  // Tombol yang baru ditekan menyala sebentar di baris petunjuk.
  const [hit, setHit] = useState<{ key: string; n: number } | null>(null);
  const timer = useRef(0);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const key =
        (e.key === "z" || e.key === "Z") && (e.metaKey || e.ctrlKey) ? "undo" : KEYS[e.key];
      if (!key) return;
      setHit((h) => ({ key, n: (h?.n ?? 0) + 1 }));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setHit(null), 280);
    };
    window.addEventListener("keydown", down);
    return () => {
      window.removeEventListener("keydown", down);
      window.clearTimeout(timer.current);
    };
  }, []);
  // Dua nama animasi bergantian supaya animasi bisa diulang tanpa memasang ulang elemen.
  const cls = (id: string) =>
    hit?.key === id ? `is-hit is-hit-${id} p${hit.n % 2}` : undefined;

  return (
    <>
      {p.immersive && (
        <button
          className="immersive-exit"
          onClick={p.onToggleImmersive}
          title="Keluar layar penuh (Esc)"
        >
          Esc — keluar layar penuh
        </button>
      )}

      {current && (current.kind === "pdf" || current.kind === "video") && (
        <div className="controls">
          <button
            type="button"
            className="ghost-btn"
            onClick={() => p.onOpenFull(current)}
            disabled={p.isExiting}
          >
            {current.kind === "pdf" ? "Lihat PDF" : "Putar Video"}
          </button>
        </div>
      )}

      {current && (
        <p className="hint mono sorting-key-hint">
          <kbd className={cls("left")}>←</kbd> lewati ·{" "}
          <kbd className={cls("right")}>→</kbd> pilih ·{" "}
          <kbd className={cls("undo")}>⌫</kbd> batal ·{" "}
          <kbd className={cls("full")}>F</kbd> layar penuh ·{" "}
          <kbd className={cls("help")}>?</kbd> semua tombol
        </p>
      )}
    </>
  );
}

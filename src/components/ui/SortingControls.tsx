import type { PhotoEntry } from "../../lib/types";

type Props = {
  current: PhotoEntry | undefined;
  immersive: boolean;
  isExiting: boolean;
  onToggleImmersive: () => void;
  onOpenFull: (p: PhotoEntry) => void;
};

export default function SortingControls(p: Props) {
  const { current } = p;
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
          <kbd>←</kbd> lewati · <kbd>→</kbd> pilih · <kbd>⌫</kbd> batal · <kbd>F</kbd> layar penuh · <kbd>?</kbd> semua tombol
        </p>
      )}
    </>
  );
}

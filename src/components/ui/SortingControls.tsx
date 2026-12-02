import type { PhotoEntry } from "../../lib/types";

type Props = {
  current: PhotoEntry | undefined;
  immersive: boolean;
  isExiting: boolean;
  isProcessing: boolean;
  onToggleImmersive: () => void;
  onPress: (dir: "left" | "right") => void;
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

      {current && (
        <div className="decision-bar">
          <button
            type="button"
            className="decision-btn is-skip"
            onClick={() => p.onPress("left")}
            disabled={p.isExiting || p.isProcessing}
            title="Lewati (←)"
          >
            <span aria-hidden="true">←</span> Lewati
          </button>
          <button
            type="button"
            className="decision-btn is-pick"
            onClick={() => p.onPress("right")}
            disabled={p.isExiting || p.isProcessing}
            title="Pilih (→)"
          >
            Pilih <span aria-hidden="true">→</span>
          </button>
        </div>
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
    </>
  );
}

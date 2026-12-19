import FilterMenu from "./FilterMenu";
import { ProgressRing } from "./Dials";
import type { PhotoEntry, PhotoKind } from "../../lib/types";

type Props = {
  percentDone: number;
  queue: PhotoEntry[];
  selectedCount: number;
  totalLoaded: number;
  mediaFilter: "all" | PhotoKind;
  setMediaFilter: (v: "all" | PhotoKind) => void;
  isProcessing: boolean;
  isExiting: boolean;
  onOpenShortcuts: () => void;
  onFinish: () => void;
};

export default function SortingTopBar(p: Props) {
  const { queue } = p;
  return (
    <div className="top-bar">
      <div className="top-bar-progress">
        <ProgressRing progress={p.percentDone} size={30} strokeWidth={3} />
        <span>
          <span className="stat-value">{queue.length}</span> tersisa
        </span>
      </div>
      <span className="top-bar-mid">
        <span className="stat-value">{p.selectedCount}</span> / {p.totalLoaded}{" "}
        terpilih
      </span>
      <FilterMenu
        value={p.mediaFilter}
        onChange={p.setMediaFilter}
        disabled={p.isProcessing || p.isExiting}
        counts={{
          all: queue.length,
          image: queue.filter((x) => x.kind === "image").length,
          pdf: queue.filter((x) => x.kind === "pdf").length,
          video: queue.filter((x) => x.kind === "video").length,
        }}
      />
      <div className="top-bar-actions">
        <button
          className="ghost-btn help-btn"
          onClick={p.onOpenShortcuts}
          title="Lihat semua shortcut keyboard (?)"
        >
          ?
        </button>
        <button onClick={p.onFinish}>Selesai</button>
      </div>
    </div>
  );
}

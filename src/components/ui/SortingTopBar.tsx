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
  onAddFolder?: () => void;
};

const ImageIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <circle cx="6" cy="7" r="1.1" />
    <path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5L13 12" />
  </svg>
);
const PlayIcon = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M6 4.5v7l5.5-3.5z" />
  </svg>
);

const KINDS = [
  { value: "image", label: "Foto", icon: <ImageIcon /> },
  { value: "video", label: "Video", icon: <PlayIcon /> },
] as const;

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
      <div className="segmented" role="radiogroup" aria-label="Jenis media">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={p.mediaFilter === k.value}
            className={`segmented-opt${p.mediaFilter === k.value ? " is-active" : ""}`}
            disabled={p.isProcessing || p.isExiting}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => p.setMediaFilter(k.value)}
          >
            <span className="filter-ico" aria-hidden="true">{k.icon}</span>
            <span>{k.label}</span>
            <span className="segmented-count">
              {queue.filter((x) => x.kind === k.value).length}
            </span>
          </button>
        ))}
      </div>
      <div className="top-bar-actions">
        {p.onAddFolder && (
          <button
            type="button"
            className="ghost-btn"
            disabled={p.isProcessing || p.isExiting}
            onClick={p.onAddFolder}
            title="Tambah folder tanpa kehilangan pilihan"
          >
            + Folder
          </button>
        )}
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

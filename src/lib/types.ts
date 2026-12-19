export type PhotoKind = "image" | "pdf" | "video";

export type PhotoEntry = {
  path: string;
  name: string;
  kind: PhotoKind;
};

export type Stage = "setup" | "preparing" | "sorting" | "review" | "export" | "done";

export type ExitDirection = "left" | "right" | null;

export type HistoryEntry = { type: "reject" | "select"; photo: PhotoEntry };

export type ToastKind = "info" | "wait" | "success" | "warn" | "error";

export type Toast = {
  id: number;
  message: string;
  kind: ToastKind;
  key?: string;
  title?: string;
  progress?: number;
  ttl?: number;
  n?: number;
};

// "all": undo membatalkan lewati dan pilih. "queue": undo hanya mengembalikan foto yang dilewati.
export type UndoMode = "all" | "queue";

// Urutan foto saat sortir dimulai. "size": terbesar dulu.
export type SortMode = "newest" | "oldest" | "name" | "size";

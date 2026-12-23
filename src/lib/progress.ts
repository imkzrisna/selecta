import { owningFolder } from "./paths";
import type { PhotoEntry } from "./types";

// Progres untuk folder aktif (null = semua folder).
// frame mengikuti urutan asli foto di dalam folder itu.
export function folderProgress(
  active: string | null,
  folders: string[],
  queue: PhotoEntry[],
  selected: PhotoEntry[],
  idx: Map<string, number>,
  currentPath?: string,
) {
  const own = (p: PhotoEntry) => active === null || owningFolder(p.path, folders) === active;
  const q = queue.filter(own);
  const s = selected.filter(own);
  const total = q.length + s.length;
  const percent = total ? Math.round((s.length / total) * 100) : 0;
  let frame = s.length + 1;
  const at = currentPath ? idx.get(currentPath) : undefined;
  if (at) {
    const rank = [...q, ...s].filter((p) => (idx.get(p.path) ?? Infinity) <= at).length;
    if (rank > 0) frame = rank;
  }
  return { total, done: s.length, percent, frame: Math.min(frame, Math.max(total, 1)) };
}

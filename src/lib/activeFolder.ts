import { owningFolder } from "./paths";
import type { PhotoEntry } from "./types";

// Antrean untuk folder aktif saja. active = null berarti semua folder.
export function queueForFolder(
  queue: PhotoEntry[],
  active: string | null,
  folders: string[],
): PhotoEntry[] {
  if (active === null) return queue;
  return queue.filter((p) => owningFolder(p.path, folders) === active);
}

export type FolderStat = { folder: string; remaining: number; selected: number };

export function folderStats(
  folders: string[],
  queue: PhotoEntry[],
  selected: PhotoEntry[],
): FolderStat[] {
  const stats = folders.map((folder) => ({ folder, remaining: 0, selected: 0 }));
  const at = new Map(stats.map((s) => [s.folder, s]));
  for (const p of queue) {
    const o = owningFolder(p.path, folders);
    if (o) at.get(o)!.remaining++;
  }
  for (const p of selected) {
    const o = owningFolder(p.path, folders);
    if (o) at.get(o)!.selected++;
  }
  return stats;
}

// Folder berikutnya yang masih punya sisa, selain yang aktif; null kalau tidak ada.
export function nextWithRemaining(stats: FolderStat[], active: string | null): string | null {
  return stats.find((s) => s.folder !== active && s.remaining > 0)?.folder ?? null;
}

export const statLabel = (s: FolderStat) => `${s.remaining} sisa · ${s.selected} terpilih`;

// Buang sisa antrean milik satu folder. Jumlah yang dibuang ikut dikembalikan.
export function dropFolderQueue(queue: PhotoEntry[], folder: string, folders: string[]) {
  const kept = queue.filter((p) => owningFolder(p.path, folders) !== folder);
  return { queue: kept, removed: queue.length - kept.length };
}

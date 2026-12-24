import type { PhotoEntry } from "./types";

// Tambah folder ke daftar tanpa duplikat (urutan pemilihan dipertahankan).
export function addFolders(current: string[], picked: string[]): string[] {
  const out = [...current];
  for (const f of picked) if (f && !out.includes(f)) out.push(f);
  return out;
}

export const removeFolder = (current: string[], folder: string) =>
  current.filter((f) => f !== folder);

// Gabungkan hasil scan beberapa folder; file yang sama (path sama) hanya sekali.
export function mergePhotos(lists: PhotoEntry[][]): PhotoEntry[] {
  const seen = new Set<string>();
  const out: PhotoEntry[] = [];
  for (const list of lists)
    for (const p of list)
      if (!seen.has(p.path)) {
        seen.add(p.path);
        out.push(p);
      }
  return out;
}

export const folderLabel = (f: string) => f.split(/[\\/]/).filter(Boolean).pop() ?? f;

// Foto dari folder baru yang belum ada di antrean maupun pilihan.
export function freshPhotos(
  incoming: PhotoEntry[],
  queue: PhotoEntry[],
  selected: PhotoEntry[],
): PhotoEntry[] {
  const taken = new Set([...queue, ...selected].map((p) => p.path));
  return incoming.filter((p) => !taken.has(p.path));
}

// true kalau salah satu item lolos uji (uji dijalankan paralel).
export async function anyMatch<T>(items: T[], test: (x: T) => Promise<boolean>): Promise<boolean> {
  const r = await Promise.all(items.map(test));
  return r.some(Boolean);
}

// Folder mana yang dipindai dengan subfolder. Pilihan sekarang menang untuk folder yang
// dipilih sekarang; folder dari sesi tersimpan memakai status yang tersimpan.
export function resolveSubs(
  current: string[],
  includeSub: boolean,
  savedFolders: string[],
  savedSubs: string[],
): string[] {
  const now = includeSub ? current : [];
  const old = savedSubs.filter((f) => savedFolders.includes(f) && !current.includes(f));
  return addFolders(now, old);
}

// Versi per folder: chosen = folder yang dipilih sekarang dengan subfolder.
// Folder dari sesi tersimpan memakai status tersimpan.
export function resolveSubsFor(
  current: string[],
  chosen: string[],
  savedFolders: string[],
  savedSubs: string[],
): string[] {
  const now = chosen.filter((f) => current.includes(f));
  const old = savedSubs.filter((f) => savedFolders.includes(f) && !current.includes(f));
  return addFolders(now, old);
}

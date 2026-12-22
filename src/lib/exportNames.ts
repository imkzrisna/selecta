import { splitName, cleanBase } from "./utils";
import type { PhotoEntry } from "./types";

// Nama akhir tiap file, dengan aturan yang sama seperti saat export.
export function finalName(p: PhotoEntry, renames: Record<string, string>): string {
  const r = renames[p.path];
  const base = r === undefined ? "" : cleanBase(r);
  return base ? base + splitName(p.name).ext : p.name;
}

// Jumlah file yang akan diberi akhiran karena namanya bentrok (huruf besar/kecil dianggap sama).
export function countDuplicateNames(
  photos: PhotoEntry[],
  renames: Record<string, string>,
): number {
  const seen = new Set<string>();
  let dup = 0;
  for (const p of photos) {
    const key = finalName(p, renames).toLowerCase();
    if (seen.has(key)) dup++;
    else seen.add(key);
  }
  return dup;
}

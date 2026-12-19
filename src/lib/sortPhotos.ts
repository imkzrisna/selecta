import type { PhotoEntry, SortMode } from "./types";

// Urutan foto: terbaru / terlama (tanggal ubah), nama (urut alami), ukuran (terbesar dulu).
// Foto dengan nilai sama diurutkan menurut nama supaya hasilnya selalu konsisten.
export function sortPhotos(
  list: PhotoEntry[],
  mode: SortMode,
  sizes: Map<string, number>,
  mods: Map<string, number>,
): PhotoEntry[] {
  const byName = (a: PhotoEntry, b: PhotoEntry) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return [...list].sort((a, b) => {
    if (mode === "name") return byName(a, b);
    if (mode === "size")
      return (sizes.get(b.path) ?? 0) - (sizes.get(a.path) ?? 0) || byName(a, b);
    const d = (mods.get(b.path) ?? 0) - (mods.get(a.path) ?? 0);
    return (mode === "oldest" ? -d : d) || byName(a, b);
  });
}

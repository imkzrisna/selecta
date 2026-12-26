import type { PhotoEntry } from "./types";

// Foto terpilih (gambar) yang pratinjaunya belum ada di cache.
export const needsWarm = (selected: PhotoEntry[], has: (path: string) => boolean) =>
  selected.filter((p) => p.kind === "image" && !has(p.path));

// Jalankan pekerjaan dengan batas paralel. Satu yang gagal tidak menghentikan yang lain.
export async function runPool<T>(
  items: T[],
  limit: number,
  work: (x: T) => Promise<void>,
  onDone?: (done: number, total: number) => void,
): Promise<void> {
  let next = 0;
  let done = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch {
        /* lanjut ke berikutnya */
      }
      done++;
      onDone?.(done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

// Rencana muat untuk Review: pratinjau yang belum ada, dan foto asli untuk kartu pertama.
// Urutan Review = foto terpilih dari yang terakhir dipilih.
export function reviewWarmPlan(
  selected: PhotoEntry[],
  has: (path: string) => boolean,
  fullCount: number,
): { previews: PhotoEntry[]; fulls: PhotoEntry[] } {
  const order = [...selected].reverse().filter((p) => p.kind === "image");
  return { previews: order.filter((p) => !has(p.path)), fulls: order.slice(0, fullCount) };
}

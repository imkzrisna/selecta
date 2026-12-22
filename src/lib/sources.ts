import type { PhotoEntry } from "./types";

// Satu folder sumber: daftar fotonya dan antrean yang belum diputuskan.
export type SourceState = {
  folder: string;
  photos: PhotoEntry[]; // semua file hasil scan
  queue: PhotoEntry[]; // sisa yang belum diputuskan
};

export type Pool = {
  sources: SourceState[];
  selected: PhotoEntry[]; // pilihan gabungan semua folder, tanpa duplikat
};

export const emptyPool = (): Pool => ({ sources: [], selected: [] });

// Tambah folder. Folder yang sudah ada tidak ditambah dua kali.
export function addSource(pool: Pool, folder: string, photos: PhotoEntry[]): Pool {
  if (pool.sources.some((s) => s.folder === folder)) return pool;
  const taken = new Set(pool.selected.map((p) => p.path));
  const queue = photos.filter((p) => !taken.has(p.path));
  return { ...pool, sources: [...pool.sources, { folder, photos, queue }] };
}

// Pilih satu foto: keluar dari antrean foldernya, masuk ke pilihan gabungan.
export function selectPhoto(pool: Pool, photo: PhotoEntry): Pool {
  if (pool.selected.some((p) => p.path === photo.path)) return pool;
  return {
    sources: pool.sources.map((s) => ({
      ...s,
      queue: s.queue.filter((p) => p.path !== photo.path),
    })),
    selected: [...pool.selected, photo],
  };
}

// Lewati: foto pindah ke belakang antrean foldernya sendiri.
export function skipPhoto(pool: Pool, folder: string, photo: PhotoEntry): Pool {
  return {
    ...pool,
    sources: pool.sources.map((s) =>
      s.folder === folder
        ? { ...s, queue: [...s.queue.filter((p) => p.path !== photo.path), photo] }
        : s,
    ),
  };
}

// Batalkan pilihan: kembali ke depan antrean folder asalnya.
export function unselectPhoto(pool: Pool, photo: PhotoEntry): Pool {
  if (!pool.selected.some((p) => p.path === photo.path)) return pool;
  return {
    selected: pool.selected.filter((p) => p.path !== photo.path),
    sources: pool.sources.map((s) =>
      s.photos.some((p) => p.path === photo.path)
        ? { ...s, queue: [photo, ...s.queue.filter((p) => p.path !== photo.path)] }
        : s,
    ),
  };
}

// Hapus folder dari daftar. Pilihan dari folder itu tetap ada.
export function removeSource(pool: Pool, folder: string): Pool {
  return { ...pool, sources: pool.sources.filter((s) => s.folder !== folder) };
}

export const selectedCount = (pool: Pool) => pool.selected.length;
export const remainingCount = (pool: Pool) =>
  pool.sources.reduce((n, s) => n + s.queue.length, 0);

// Jumlah pilihan per folder (untuk ditampilkan di daftar folder).
export function selectedByFolder(pool: Pool): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of pool.sources) {
    const own = new Set(s.photos.map((p) => p.path));
    out[s.folder] = pool.selected.filter((p) => own.has(p.path)).length;
  }
  return out;
}

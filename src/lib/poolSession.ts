import type { PhotoEntry } from "./types";
import type { Pool } from "./sources";

// Kunci penyimpanan untuk pool gabungan (terpisah dari sesi per folder).
export const POOL_KEY = "__pool__";

export type PoolSnapshot = {
  v: 1;
  folders: { folder: string; queue: string[] }[];
  selected: PhotoEntry[];
  renames: Record<string, string>;
};

export function serializePool(pool: Pool, renames: Record<string, string>): string {
  const snap: PoolSnapshot = {
    v: 1,
    folders: pool.sources.map((s) => ({ folder: s.folder, queue: s.queue.map((p) => p.path) })),
    selected: pool.selected,
    renames,
  };
  return JSON.stringify(snap);
}

export type RestoredPool = { pool: Pool; renames: Record<string, string>; stale: number };

const isEntry = (x: unknown): x is PhotoEntry =>
  !!x && typeof x === "object" &&
  typeof (x as PhotoEntry).path === "string" &&
  typeof (x as PhotoEntry).name === "string" &&
  ["image", "pdf", "video"].includes((x as PhotoEntry).kind);

// scanned: hasil scan ulang tiap folder. alive: apakah file masih ada (untuk pilihan
// dari folder yang sudah dikeluarkan dari daftar). Entri yang hilang dibuang dan dihitung.
export function restorePool(
  raw: unknown,
  scanned: Record<string, PhotoEntry[]>,
  alive: (path: string) => boolean = () => false,
): RestoredPool {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let stale = 0;

  const selected: PhotoEntry[] = [];
  const seen = new Set<string>();
  const known = new Set(Object.values(scanned).flat().map((p) => p.path));
  for (const e of Array.isArray(s.selected) ? s.selected : []) {
    if (!isEntry(e) || seen.has(e.path)) continue;
    if (known.has(e.path) || alive(e.path)) {
      seen.add(e.path);
      selected.push(e);
    } else stale++;
  }

  const sources: Pool["sources"] = [];
  const saved = new Map<string, string[]>();
  for (const f of Array.isArray(s.folders) ? (s.folders as { folder?: unknown; queue?: unknown }[]) : []) {
    if (typeof f?.folder === "string" && Array.isArray(f.queue))
      saved.set(f.folder, f.queue.filter((x): x is string => typeof x === "string"));
  }
  for (const [folder, photos] of Object.entries(scanned)) {
    const byPath = new Map(photos.map((p) => [p.path, p]));
    const order = (saved.get(folder) ?? []).map((p) => byPath.get(p)).filter(Boolean) as PhotoEntry[];
    stale += (saved.get(folder) ?? []).length - order.length;
    const inQueue = new Set(order.map((p) => p.path));
    const rest = photos.filter((p) => !inQueue.has(p.path));
    const queue = [...order, ...rest].filter((p) => !seen.has(p.path));
    sources.push({ folder, photos, queue });
  }

  const renames: Record<string, string> = {};
  if (s.renames && typeof s.renames === "object") {
    for (const [k, v] of Object.entries(s.renames as Record<string, unknown>)) {
      if (typeof v === "string" && seen.has(k)) renames[k] = v;
    }
  }
  return { pool: { sources, selected }, renames, stale };
}

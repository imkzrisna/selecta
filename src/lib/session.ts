import type { HistoryEntry, PhotoEntry } from "./types";

export type RestoredSession = {
  selected: PhotoEntry[];
  queue: PhotoEntry[];
  renames: Record<string, string>;
  history: HistoryEntry[];
  stale: number; // entri tersimpan yang filenya sudah tidak ada
};

// Susun ulang sesi dari data tersimpan. Entri untuk file yang hilang dibuang dan dihitung.
export function restoreSession(raw: unknown, photos: PhotoEntry[]): RestoredSession {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const map = new Map(photos.map((p) => [p.path, p]));
  const strs = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

  let stale = 0;
  const pick = (paths: string[]) => {
    const out: PhotoEntry[] = [];
    for (const x of paths) {
      const p = map.get(x);
      if (p) out.push(p);
      else stale++;
    }
    return out;
  };

  const selected = pick(strs(s.selected));
  const selSet = new Set(selected.map((p) => p.path));
  const queue = pick(strs(s.queue)).filter((p) => !selSet.has(p.path));
  const qSet = new Set(queue.map((p) => p.path));
  const rest = photos.filter((p) => !selSet.has(p.path) && !qSet.has(p.path));

  const renames: Record<string, string> = {};
  if (s.renames && typeof s.renames === "object") {
    for (const [k, v] of Object.entries(s.renames as Record<string, unknown>)) {
      if (typeof v === "string" && map.has(k)) renames[k] = v;
    }
  }

  const history: HistoryEntry[] = [];
  if (Array.isArray(s.history)) {
    for (const h of s.history as { type?: unknown; path?: unknown }[]) {
      const photo = typeof h?.path === "string" ? map.get(h.path) : undefined;
      if (photo && (h.type === "reject" || h.type === "select")) history.push({ type: h.type, photo });
      else stale++;
    }
  }

  return { selected, queue: [...queue, ...rest], renames, history, stale };
}

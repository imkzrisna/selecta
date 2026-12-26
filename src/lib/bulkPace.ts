// Jeda antar foto saat ACC semua: halus untuk sedikit foto, makin rapat untuk banyak foto.
export const BULK_MAX_MS = 240;
export const BULK_MIN_MS = 55;
export const BULK_TARGET_TOTAL_MS = 2500;

export function bulkGap(count: number): number {
  if (count <= 1) return BULK_MAX_MS;
  const gap = Math.round(BULK_TARGET_TOTAL_MS / count);
  return Math.max(BULK_MIN_MS, Math.min(BULK_MAX_MS, gap));
}

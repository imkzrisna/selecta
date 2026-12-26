// Jeda antar foto saat ACC semua: halus untuk sedikit foto, makin rapat untuk banyak foto.
export const BULK_MAX_MS = 240;
export const BULK_MIN_MS = 55;
export const BULK_TARGET_TOTAL_MS = 2500;

export function bulkGap(count: number): number {
  if (count <= 1) return BULK_MAX_MS;
  const gap = Math.round(BULK_TARGET_TOTAL_MS / count);
  return Math.max(BULK_MIN_MS, Math.min(BULK_MAX_MS, gap));
}

// Jeda antar kartu saat semua terbang serentak (animasi saling tumpang tindih).
export const FLY_MAX_CARDS = 40;
export function flyGap(count: number): number {
  const n = Math.max(1, Math.min(count, FLY_MAX_CARDS));
  return Math.max(8, Math.min(45, Math.round(600 / n)));
}

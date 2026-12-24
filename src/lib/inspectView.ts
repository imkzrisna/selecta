export const MIN_SCALE = 0.25;
export const MAX_SCALE = 8;

export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

// Posisi tepi foto: kalau lebih kecil dari layar, di tengah; kalau lebih besar, tidak boleh keluar tepi.
export function clampOffset(pos: number, size: number, viewport: number): number {
  if (size <= viewport) return (viewport - size) / 2;
  return Math.min(0, Math.max(viewport - size, pos));
}

// Posisi otomatis mengikuti kursor (perilaku sebelum zoom manual).
export function autoOffset(size: number, viewport: number, pointer: number): number {
  return size <= viewport ? (viewport - size) / 2 : (viewport - size) * (pointer / viewport);
}

// Posisi baru supaya titik di bawah kursor tetap di tempatnya saat skala berubah.
export function zoomAround(pos: number, scale: number, next: number, cursor: number): number {
  return cursor - (cursor - pos) * (next / scale);
}

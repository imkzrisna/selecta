export function fmtSize(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function megapixels(w: number, h: number): string {
  return `${((w * h) / 1_000_000).toFixed(1)} MP`;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

// Rasio sederhana untuk rasio umum (3:2, 4:3, 16:9, ...); selain itu desimal.
export function aspectLabel(w: number, h: number): string {
  if (!w || !h) return "";
  const g = gcd(w, h);
  const a = w / g, b = h / g;
  if (a <= 21 && b <= 21) return `${a}:${b}`;
  return `${(w / h).toFixed(2)}:1`;
}

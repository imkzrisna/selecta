export type ExportSummary = { ok: number; failed: string[] };

// Satu kalimat ringkasan; null kalau semua berhasil.
export function summaryLine(s: ExportSummary): string | null {
  if (s.failed.length === 0) return null;
  return `${s.ok} berhasil, ${s.failed.length} gagal`;
}

// Daftar gagal untuk layar: nama file dan alasan, dipotong sesuai batas.
export function failedLines(failed: string[], max = 5): { lines: string[]; more: number } {
  const lines = failed.slice(0, max).map((item) => {
    const cut = item.indexOf(": ");
    if (!item.startsWith("/") || cut < 0) return item;
    const name = item.slice(0, cut).split("/").pop();
    return `${name}${item.slice(cut)}`;
  });
  return { lines, more: Math.max(0, failed.length - lines.length) };
}

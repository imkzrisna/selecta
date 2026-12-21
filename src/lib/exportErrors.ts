// Daftar file gagal untuk dialog: nama file saja (tanpa path) + alasan.
export function formatFailed(failed: string[], max = 8): string {
  const lines = failed.slice(0, max).map((item) => {
    const cut = item.indexOf(": ");
    if (!item.startsWith("/") || cut < 0) return "• " + item;
    const name = item.slice(0, cut).split("/").pop();
    return `• ${name}${item.slice(cut)}`;
  });
  const more = failed.length - lines.length;
  if (more > 0) lines.push(`…dan ${more} file lainnya.`);
  return lines.join("\n");
}

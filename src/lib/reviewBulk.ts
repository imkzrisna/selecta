// Pintasan massal di layar Review: apakah tombol ini aksi massal, dan aksinya apa.
export type BulkAction = "accept-all" | "eject-all";

export function bulkAction(e: { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): BulkAction | null {
  if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "ArrowUp") return "accept-all";
  if (e.key === "ArrowDown") return "eject-all";
  return null;
}

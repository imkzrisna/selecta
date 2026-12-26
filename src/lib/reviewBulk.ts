// Pintasan massal di layar Review.
export type BulkAction = "accept-all" | "eject-all" | "undo-all";

export function bulkAction(e: { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): BulkAction | null {
  if (e.altKey) return null;
  if ((e.key === "z" || e.key === "Z") && e.shiftKey && (e.metaKey || e.ctrlKey)) return "undo-all";
  if (!e.shiftKey || e.metaKey || e.ctrlKey) return null;
  if (e.key === "ArrowUp") return "accept-all";
  if (e.key === "ArrowDown") return "eject-all";
  return null;
}

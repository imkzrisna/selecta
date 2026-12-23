import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";

type Props = {
  cacheBytes: number | null;
  confirmClear: boolean;
  clearing: boolean;
  onClearCache: () => void;
};

const fmtSize = (b: number) =>
  b >= 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : Math.round(b / 1048576) + " MB";

export default function EmptyTools(p: Props) {
  const [canRestore, setCanRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    invoke<boolean>("has_export_log").then(setCanRestore).catch(() => {});
  }, []);

  const restore = async () => {
    const yes = await ask("File dari ekspor terakhir akan dikembalikan ke folder sumber.", {
      title: "Kembalikan ekspor",
      kind: "warning",
      okLabel: "Kembalikan",
      cancelLabel: "Batal",
    });
    if (!yes) return;
    setRestoring(true);
    try {
      const r = await invoke<{ restored: number; failed: string[] }>("undo_last_export");
      const lines = [`${r.restored} file dikembalikan.`, ...r.failed.slice(0, 8)];
      await message(lines.join("\n"), {
        title: r.failed.length ? `${r.failed.length} file gagal` : "Selesai",
        kind: r.failed.length ? "error" : "info",
      });
      setCanRestore(r.failed.length > 0);
    } catch (e) {
      await message(String(e), { title: "Gagal mengembalikan", kind: "error" });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="empty-tools">
      {canRestore && (
        <button type="button" className="restore-link" disabled={restoring} onClick={restore}>
          {restoring ? "Mengembalikan…" : "Kembalikan ekspor terakhir"}
        </button>
      )}
      <button
        type="button"
        className={`cache-clear mono${p.confirmClear ? " is-confirm" : ""}`}
        disabled={p.clearing || !p.cacheBytes}
        onClick={p.onClearCache}
      >
        {p.clearing
          ? "Membersihkan…"
          : p.confirmClear
            ? "Yakin? Klik lagi untuk menghapus"
            : `Bersihkan cache${p.cacheBytes !== null ? ` (${fmtSize(p.cacheBytes)})` : ""}`}
      </button>
    </div>
  );
}

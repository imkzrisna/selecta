import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { FolderGlyph } from "../ui/Glyphs";
import { folderLabel } from "../../lib/folders";

type Props = {
  toasts: ReactNode;
  sourceFolder: string;
  folders: string[];
  onRemoveFolder: (f: string) => void;
  onPickSource: () => void;
  includeSub: boolean;
  onIncludeSub: (v: boolean) => void;
  onStart: () => void;
  cacheBytes: number | null;
  confirmClear: boolean;
  clearing: boolean;
  onClearCache: () => void;
};

const fmtSize = (b: number) =>
  b >= 1073741824
    ? (b / 1073741824).toFixed(1) + " GB"
    : Math.round(b / 1048576) + " MB";

export default function SetupScreen(p: Props) {
  const ready = p.folders.length > 0;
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
    <div className="container setup-screen">
      {p.toasts}
      <div className="brand">
        <span className="brand-mark">Selecta</span>
        <h1>Aplikasi yang memudahkan untuk memanage foto seabrek</h1>
      </div>

      <div className="setup-card">
        {p.folders.map((f) => (
          <div className="setup-row is-filled folder-item" key={f}>
            <span className="setup-row-label">
              <span className="setup-icon" aria-hidden="true">
                <FolderGlyph />
              </span>
              <span className="setup-text">
                <span className="setup-title">{folderLabel(f)}</span>
                <span className="path-label" title={f}>{f}</span>
              </span>
            </span>
            <button type="button" className="ghost-btn" aria-label={`Hapus ${folderLabel(f)}`} onClick={() => p.onRemoveFolder(f)}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="setup-row" onClick={p.onPickSource}>
          <span className="setup-row-label">
            <span className="setup-icon" aria-hidden="true">
              <FolderGlyph />
            </span>
            <span className="setup-text">
              <span className="setup-title">{p.folders.length ? "Tambah folder" : "Pilih folder"}</span>
              <span className="path-label">klik untuk memilih…</span>
            </span>
          </span>
          <span className="setup-chevron" aria-hidden="true">+</span>
        </button>
      </div>

      <label className="sub-toggle">
        <input type="checkbox" checked={p.includeSub} onChange={(e) => p.onIncludeSub(e.target.checked)} />
        Sertakan subfolder
      </label>

      <button className="primary" disabled={!ready || restoring} onClick={p.onStart}>
        {ready ? `Mulai Sortir (${p.folders.length} folder)` : "Pilih folder dulu"}
      </button>

      {canRestore && (
        <button type="button" className="restore-link" disabled={restoring} onClick={restore}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
          </svg>
          {restoring ? "Mengembalikan…" : "Kembalikan ekspor terakhir"}
        </button>
      )}

      <div className="setup-keys">
        <span><kbd>←</kbd> lewati</span>
        <span><kbd>→</kbd> pilih</span>
        <span><kbd>⌘Z</kbd> batal</span>
        <span><kbd>F</kbd> layar penuh</span>
      </div>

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

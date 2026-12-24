import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, ask, message } from "@tauri-apps/plugin-dialog";
import { formatFailed } from "../lib/exportErrors";
import { POOL_KEY } from "../lib/poolSession";
import { anyMatch } from "../lib/folders";
import { splitName, cleanBase } from "../lib/utils";
import type { PhotoEntry, ToastKind } from "../lib/types";

type ExportJob = {
  reviewAll: PhotoEntry[];
  renames: Record<string, string>;
  pushToast: (
    message: string,
    kind?: ToastKind,
    key?: string,
    ttl?: number,
    extra?: { title?: string; progress?: number },
  ) => void;
  dismissToast: (key: string) => void;
  setIsProcessing: (v: boolean) => void;
  onDone: () => void;
};

export function useExport() {
  const [destFolder, setDestFolder] = useState<string>("");
  const [exportMode, setExportMode] = useState<"original" | "zip">("original");
  const [exportZipName, setExportZipName] = useState("Selecta-export");
  const [exportOutput, setExportOutput] = useState("");
  const [exportResult, setExportResult] = useState<{ ok: number; failed: string[] } | null>(null);

  const pickDestFolder = async (sources: string[]) => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Pilih folder tujuan untuk foto terpilih",
      canCreateDirectories: true,
    });
    if (selected && typeof selected === "string") {
      if (await anyMatch(sources, (s) => invoke<boolean>("dest_inside_source", { source: s, dest: selected }))) {
        await message("Folder tujuan tidak boleh berada di dalam folder sumber. Pilih folder lain.", {
          title: "Folder tidak valid",
          kind: "warning",
        });
        return;
      }
      setDestFolder(selected);
    }
  };

  const runExport = async ({
    reviewAll, renames, pushToast, dismissToast, setIsProcessing, onDone,
  }: ExportJob) => {
    const n = reviewAll.length;
    const msg =
      exportMode === "zip"
        ? `Kemas ${n} file menjadi ZIP di:\n${destFolder}\n\nSetelah ZIP jadi, file asli dihapus dari folder sumber. Kamu masih bisa mengembalikannya lewat "Kembalikan ekspor".`
        : `Pindahkan ${n} file ke:\n${destFolder}\n\nFile asli dipindah dari folder sumber. Kamu masih bisa mengembalikannya lewat "Kembalikan ekspor".`;
    const yes = await ask(msg, {
      title: "Konfirmasi ekspor",
      kind: "warning",
      okLabel: "Ekspor",
      cancelLabel: "Batal",
    });
    if (!yes) return;
    setIsProcessing(true);
    try {
      const items = reviewAll.map((p) => {
        const r = renames[p.path];
        const base = r === undefined ? "" : cleanBase(r);
        return {
          path: p.path,
          name: base ? base + splitName(p.name).ext : p.name,
        };
      });
      const stopProgress = await listen<[number, number]>("export-progress", ({ payload: [done, total] }) => {
        pushToast(
          done ? `${done} / ${total} file` : "Memeriksa hasil ZIP",
          "wait",
          "export-progress",
          3600000,
          { title: "Mengekspor", progress: done ? (done - 1) / total : 1 },
        );
      });
      const res = await invoke<{
        output: string;
        ok: number;
        failed: string[];
      }>("export_files", {
        items,
        destFolder,
        newFolder: null,
        mode: exportMode,
        zipName: exportMode === "zip" ? cleanBase(exportZipName) || null : null,
      }).finally(() => {
        stopProgress();
        dismissToast("export-progress");
      });
      if (res.failed.length > 0) {
        console.warn("Export gagal sebagian:", res.failed);
        await message(formatFailed(res.failed), {
          title: `Gagal mengekspor ${res.failed.length} file`,
          kind: "error",
        });
      }
      if (res.ok > 0) {
        setExportOutput(res.output);
        setExportResult({ ok: res.ok, failed: res.failed });
        invoke("clear_session", { key: POOL_KEY }).catch(() => {});
        onDone();
      }
    } catch (e) {
      pushToast(String(e), "error");
    } finally {
      setIsProcessing(false);
    }
  };

  return {
    destFolder, setDestFolder, exportMode, setExportMode, exportZipName, setExportZipName,
    exportOutput, setExportOutput, exportResult, setExportResult, pickDestFolder, runExport,
  };
}

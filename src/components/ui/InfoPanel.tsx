import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { sourceLabel } from "../../lib/paths";
import { fmtSize, megapixels } from "../../lib/infoFormat";
import type { PhotoEntry } from "../../lib/types";

type Info = {
  size: number;
  modified: number;
  width: number | null;
  height: number | null;
};

export default function InfoPanel({ photo, folders = [] }: { photo: PhotoEntry; folders?: string[] }) {
  const sub = sourceLabel(photo.path, folders);
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setFailed(false);
    setCopied(false);
    invoke<Info>("get_file_info", { path: photo.path })
      .then((r) => {
        if (!cancelled) setInfo(r);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [photo.path]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(photo.path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* abaikan */
    }
  };

  const hasDims = !!(info && info.width && info.height);
  let n = 0;
  const row = (label: string, value: string) => (
    <div className="info-row" style={{ ["--i" as string]: n++ }} key={label}>
      <span>{label}</span>
      <span title={value}>{value}</span>
    </div>
  );

  return (
    <div className="info-panel mono" role="status">
      <div className="info-head">
        <div className="info-name" title={photo.name}>{photo.name}</div>
        <button type="button" className="info-copy" onClick={copy} title="Salin path" aria-label="Salin path">
          {copied ? "✓" : "⧉"}
        </button>
      </div>
      {hasDims && info && row("Resolusi", `${info.width} × ${info.height} · ${megapixels(info.width!, info.height!)}`)}
      {info && row("Ukuran", fmtSize(info.size))}
      {info &&
        row(
          "Diubah",
          new Date(info.modified * 1000).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }),
        )}
      {sub && row("Folder", sub)}
      {failed && <div className="info-row">Info tidak tersedia</div>}
    </div>
  );
}

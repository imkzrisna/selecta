import { useEffect, useRef, useState } from "react";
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
  const [nameOpen, setNameOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const nameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setFailed(false);
    setCopied(false);
    setNameOpen(false);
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

  // Penanda hanya muncul kalau nama memang terpotong saat terlipat.
  useEffect(() => {
    const el = nameRef.current;
    if (el && !nameOpen) setClipped(el.scrollWidth > el.clientWidth + 1);
  }, [photo.name, nameOpen]);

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
        <div
          ref={nameRef}
          className={`info-name${nameOpen ? " is-open" : ""}${clipped || nameOpen ? " is-toggle" : ""}`}
          title={nameOpen ? "Klik untuk melipat" : "Klik untuk melihat nama lengkap"}
          role="button"
          tabIndex={0}
          aria-expanded={nameOpen}
          onClick={() => setNameOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setNameOpen((v) => !v);
            }
          }}
        >
          {photo.name}
        </div>
        {(clipped || nameOpen) && (
          <button
            type="button"
            className="info-expand"
            aria-expanded={nameOpen}
            aria-label={nameOpen ? "Lipat nama file" : "Lihat nama lengkap"}
            title={nameOpen ? "Lipat nama" : "Lihat nama lengkap"}
            onClick={() => setNameOpen((v) => !v)}
          >
            {nameOpen ? "▴" : "▾"}
          </button>
        )}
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

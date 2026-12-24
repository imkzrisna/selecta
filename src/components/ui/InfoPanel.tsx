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

// Pilihan nama lengkap bertahan saat ganti foto, ganti folder, atau panel ditutup.
let nameOpenPref = false;

export default function InfoPanel({ photo, folders = [] }: { photo: PhotoEntry; folders?: string[] }) {
  const sub = sourceLabel(photo.path, folders);
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState(false);
  const [nameOpen, setNameOpenState] = useState(nameOpenPref);
  const setNameOpen = (fn: (v: boolean) => boolean) => {
    const next = fn(nameOpenPref);
    nameOpenPref = next;
    setNameOpenState(next);
  };

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setFailed(false);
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
          className={`info-name${nameOpen ? " is-open" : ""} is-toggle`}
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
        {(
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

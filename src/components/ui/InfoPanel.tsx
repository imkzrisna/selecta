import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { extOf } from "../../lib/utils";
import { locationLabel } from "../../lib/paths";
import type { PhotoEntry } from "../../lib/types";

type Info = {
  size: number;
  modified: number;
  width: number | null;
  height: number | null;
};

function fmtSize(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export default function InfoPanel({ photo, sourceFolder = "" }: { photo: PhotoEntry; sourceFolder?: string }) {
  const sub = locationLabel(photo.path, sourceFolder);
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState(false);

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

  return (
    <div className="info-panel mono" role="status">
      <div className="info-row info-name">{photo.name}</div>
      <div className="info-row">
        <span>Jenis</span>
        <span>{extOf(photo.name)}</span>
      </div>
      {sub && (
        <div className="info-row">
          <span>Lokasi</span>
          <span title={sub}>{sub}</span>
        </div>
      )}
      {failed && <div className="info-row">Info tidak tersedia</div>}
      {info && (
        <>
          <div className="info-row">
            <span>Ukuran</span>
            <span>{fmtSize(info.size)}</span>
          </div>
          {info.width && info.height && (
            <div className="info-row">
              <span>Resolusi</span>
              <span>
                {info.width} × {info.height}
              </span>
            </div>
          )}
          <div className="info-row">
            <span>Diubah</span>
            <span>
              {new Date(info.modified * 1000).toLocaleString("id-ID", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

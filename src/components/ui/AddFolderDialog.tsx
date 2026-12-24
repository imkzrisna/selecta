import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderGlyph } from "./Glyphs";
import { folderLabel } from "../../lib/folders";
import { canConfirm, dropFrom, emptyDraft, pickInto, toggleSub } from "../../lib/addFolder";
import type { AddFolderDraft } from "../../lib/addFolder";

type Props = {
  activeFolders: string[];
  onConfirm: (folders: string[], subs: string[]) => void;
  onClose: () => void;
};

export default function AddFolderDialog({ activeFolders, onConfirm, onClose }: Props) {
  const [draft, setDraft] = useState<AddFolderDraft>(emptyDraft());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pick = async () => {
    const chosen = await open({ directory: true, multiple: true, title: "Pilih folder" });
    const picked = Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];
    if (picked.length) setDraft((d) => pickInto(d, picked, activeFolders));
  };

  return (
    <div className="shortcuts-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="shortcuts-modal add-folder-modal" onClick={(e) => e.stopPropagation()}>
        <div className="shortcuts-modal-header">
          <span>Tambah folder</span>
          <button type="button" className="photo-lightbox-close" onClick={onClose} aria-label="Tutup">
            ×
          </button>
        </div>
        <div className="shortcuts-modal-body">
          {draft.folders.map((f) => (
            <div className="add-folder-item" key={f}>
              <span className="setup-icon" aria-hidden="true">
                <FolderGlyph />
              </span>
              <span className="add-folder-text">
                <span className="add-folder-name">{folderLabel(f)}</span>
                <span className="path-label" title={f}>{f}</span>
                <label className="sub-toggle add-folder-sub">
                  <input
                    type="checkbox"
                    checked={draft.subs.includes(f)}
                    onChange={() => setDraft((d) => toggleSub(d, f))}
                  />
                  Sertakan subfolder
                </label>
              </span>
              <button
                type="button"
                className="ghost-btn"
                aria-label={`Hapus ${folderLabel(f)}`}
                onClick={() => setDraft((d) => dropFrom(d, f))}
              >
                ×
              </button>
            </div>
          ))}
          <button type="button" className="ghost-btn add-folder-pick" onClick={pick}>
            {draft.folders.length ? "+ Pilih folder lain" : "Pilih folder…"}
          </button>
          <div className="add-folder-actions">
            <button type="button" className="ghost-btn" onClick={onClose}>
              Batal
            </button>
            <button
              type="button"
              className="primary"
              disabled={!canConfirm(draft)}
              onClick={() => onConfirm(draft.folders, draft.subs)}
            >
              Tambah
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { folderLabel } from "../../lib/folders";
import { statLabel } from "../../lib/activeFolder";
import type { FolderStat } from "../../lib/activeFolder";

type Props = {
  stats: FolderStat[];
  active: string | null;
  disabled: boolean;
  onSelect: (folder: string) => void;
  onRemove: (folder: string) => void;
};

export default function FolderSwitcher({ stats, active, disabled, onSelect, onRemove }: Props) {
  return (
    <ul className="folder-switch" role="listbox" aria-label="Folder sumber">
      {stats.map((s) => (
        <li key={s.folder} className="folder-row">
          <button
            type="button"
            role="option"
            aria-selected={s.folder === active}
            className={`folder-opt${s.folder === active ? " is-active" : ""}`}
            disabled={disabled}
            title={s.folder}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(s.folder)}
          >
            <span className="folder-opt-name">{folderLabel(s.folder)}</span>
            <span className="folder-opt-stat mono">{statLabel(s)}</span>
          </button>
          <button
            type="button"
            className="folder-remove"
            disabled={disabled}
            aria-label={`Hapus ${folderLabel(s.folder)} dari sortir`}
            title="Hapus folder dari sortir"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onRemove(s.folder)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

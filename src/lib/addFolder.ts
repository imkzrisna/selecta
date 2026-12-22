import { addFolders, removeFolder } from "./folders";

export type AddFolderDraft = { folders: string[]; includeSub: boolean };

export const emptyDraft = (): AddFolderDraft => ({ folders: [], includeSub: false });

// Folder baru masuk daftar sementara; folder yang sudah aktif tidak ikut ditambah lagi.
export function pickInto(draft: AddFolderDraft, picked: string[], active: string[]): AddFolderDraft {
  const fresh = picked.filter((f) => !active.includes(f));
  return { ...draft, folders: addFolders(draft.folders, fresh) };
}

export const dropFrom = (draft: AddFolderDraft, folder: string): AddFolderDraft => ({
  ...draft,
  folders: removeFolder(draft.folders, folder),
});

export const canConfirm = (draft: AddFolderDraft) => draft.folders.length > 0;

// "first": belum ada folder aktif, jalankan alur persiapan. "add": tambah ke sortir yang berjalan.
export const addMode = (activeCount: number): "first" | "add" => (activeCount === 0 ? "first" : "add");

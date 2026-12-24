import { addFolders, removeFolder } from "./folders";

// subs = folder (di dalam daftar) yang dipindai bersama subfolder-nya.
export type AddFolderDraft = { folders: string[]; subs: string[] };

export const emptyDraft = (): AddFolderDraft => ({ folders: [], subs: [] });

// Folder baru masuk daftar sementara; folder yang sudah aktif tidak ikut ditambah lagi.
export function pickInto(draft: AddFolderDraft, picked: string[], active: string[]): AddFolderDraft {
  const fresh = picked.filter((f) => !active.includes(f));
  return { ...draft, folders: addFolders(draft.folders, fresh) };
}

export const dropFrom = (draft: AddFolderDraft, folder: string): AddFolderDraft => ({
  folders: removeFolder(draft.folders, folder),
  subs: removeFolder(draft.subs, folder),
});

// Nyalakan atau matikan subfolder untuk satu folder saja.
export function toggleSub(draft: AddFolderDraft, folder: string): AddFolderDraft {
  if (!draft.folders.includes(folder)) return draft;
  return {
    ...draft,
    subs: draft.subs.includes(folder) ? removeFolder(draft.subs, folder) : [...draft.subs, folder],
  };
}

export const canConfirm = (draft: AddFolderDraft) => draft.folders.length > 0;

// "first": belum ada folder aktif, jalankan alur persiapan. "add": tambah ke sortir yang berjalan.
export const addMode = (activeCount: number): "first" | "add" => (activeCount === 0 ? "first" : "add");

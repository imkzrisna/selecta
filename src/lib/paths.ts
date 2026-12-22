import { folderLabel } from "./folders";
// Subfolder tempat file berada, relatif terhadap folder sumber. "" kalau langsung di folder sumber.
export function relativeDir(filePath: string, sourceFolder: string): string {
  const norm = (x: string) => x.replace(/\\/g, "/").replace(/\/+$/, "");
  const file = norm(filePath);
  const root = norm(sourceFolder);
  if (!root || !file.startsWith(root + "/")) return "";
  const rel = file.slice(root.length + 1);
  const cut = rel.lastIndexOf("/");
  return cut < 0 ? "" : rel.slice(0, cut);
}

// Teks baris "Lokasi" di panel info; null kalau file langsung di folder sumber.
export function locationLabel(filePath: string, sourceFolder: string): string | null {
  return relativeDir(filePath, sourceFolder) || null;
}

const normPath = (x: string) => x.replace(/\\/g, "/").replace(/\/+$/, "");

// Folder sumber yang memuat file ini (yang paling dalam kalau bertumpuk); null kalau tidak ada.
export function owningFolder(filePath: string, folders: string[]): string | null {
  const file = normPath(filePath);
  let best: string | null = null;
  for (const f of folders) {
    const root = normPath(f);
    if (root && file.startsWith(root + "/") && (best === null || root.length > normPath(best).length)) best = f;
  }
  return best;
}

// Teks "Lokasi" di panel info. Dengan banyak folder, nama folder sumber ikut ditampilkan.
export function sourceLabel(filePath: string, folders: string[]): string | null {
  const owner = owningFolder(filePath, folders);
  if (!owner) return null;
  const rel = relativeDir(filePath, owner);
  if (folders.length <= 1) return rel || null;
  const name = folderLabel(owner);
  return rel ? name + "/" + rel : name;
}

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

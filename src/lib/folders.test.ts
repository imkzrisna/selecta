import { describe, expect, it } from "vitest";
import { addFolders, folderLabel, mergePhotos, removeFolder } from "./folders";
import type { PhotoEntry } from "./types";

const ph = (path: string): PhotoEntry => ({ path, name: path.split("/").pop()!, kind: "image" });

describe("folders", () => {
  it("menambah tanpa duplikat dan menjaga urutan", () => {
    expect(addFolders(["/A"], ["/B", "/A", "/C"])).toEqual(["/A", "/B", "/C"]);
  });
  it("menghapus satu folder", () => {
    expect(removeFolder(["/A", "/B"], "/A")).toEqual(["/B"]);
  });
  it("menggabungkan hasil scan tanpa path ganda", () => {
    const m = mergePhotos([[ph("/A/1.jpg"), ph("/A/2.jpg")], [ph("/A/2.jpg"), ph("/B/1.jpg")]]);
    expect(m.map((p) => p.path)).toEqual(["/A/1.jpg", "/A/2.jpg", "/B/1.jpg"]);
  });
  it("nama folder dari path", () => {
    expect(folderLabel("/Users/x/Foto/")).toBe("Foto");
    expect(folderLabel("C:\\Foto\\Hari1")).toBe("Hari1");
  });
});

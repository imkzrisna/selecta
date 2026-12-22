import { describe, expect, it } from "vitest";
import { addFolders, folderLabel, freshPhotos, mergePhotos, removeFolder, resolveSubs } from "./folders";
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

describe("freshPhotos", () => {
  it("A 20 foto diambil 10, folder B 20 foto: 20 baru, total terpilih bisa 23", () => {
    const A = Array.from({ length: 20 }, (_, i) => ph(`/A/${i}.jpg`));
    const B = Array.from({ length: 20 }, (_, i) => ph(`/B/${i}.jpg`));
    const selected = A.slice(0, 10);
    const queue = A.slice(10);
    const fresh = freshPhotos(B, queue, selected);
    expect(fresh).toHaveLength(20);
    const after = [...selected, ...fresh.slice(0, 13)];
    expect(after).toHaveLength(23);
  });
  it("membuang foto yang sudah di antrean atau terpilih", () => {
    const a = ph("/A/1.jpg"), b = ph("/A/2.jpg"), c = ph("/B/1.jpg");
    expect(freshPhotos([a, b, c], [a], [b])).toEqual([c]);
  });
});

describe("resolveSubs", () => {
  it("dicentang: semua folder yang dipilih sekarang memakai subfolder", () => {
    expect(resolveSubs(["/A", "/B"], true, [], [])).toEqual(["/A", "/B"]);
  });
  it("tidak dicentang: tidak ada yang memakai subfolder", () => {
    expect(resolveSubs(["/A"], false, [], [])).toEqual([]);
  });
  it("folder tersimpan membawa statusnya sendiri", () => {
    expect(resolveSubs(["/A"], false, ["/A", "/B", "/C"], ["/B"])).toEqual(["/B"]);
  });
  it("pilihan sekarang menang atas status tersimpan untuk folder yang sama", () => {
    expect(resolveSubs(["/A"], false, ["/A"], ["/A"])).toEqual([]);
  });
  it("status tersimpan untuk folder yang tidak ada di daftar tersimpan dibuang", () => {
    expect(resolveSubs([], false, ["/B"], ["/X"])).toEqual([]);
  });
});

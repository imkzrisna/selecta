import { describe, expect, it } from "vitest";
import { addMode, canConfirm, dropFrom, emptyDraft, pickInto } from "./addFolder";

describe("addFolder draft", () => {
  it("kosong tidak bisa dikonfirmasi", () => {
    expect(canConfirm(emptyDraft())).toBe(false);
  });
  it("memilih folder menambah daftar tanpa duplikat", () => {
    let d = pickInto(emptyDraft(), ["/A", "/B"], []);
    d = pickInto(d, ["/B", "/C"], []);
    expect(d.folders).toEqual(["/A", "/B", "/C"]);
    expect(canConfirm(d)).toBe(true);
  });
  it("folder yang sudah aktif diabaikan", () => {
    expect(pickInto(emptyDraft(), ["/A", "/B"], ["/A"]).folders).toEqual(["/B"]);
  });
  it("menghapus satu folder dari daftar sementara", () => {
    const d = dropFrom(pickInto(emptyDraft(), ["/A", "/B"], []), "/A");
    expect(d.folders).toEqual(["/B"]);
  });
  it("opsi subfolder tidak berubah saat memilih atau menghapus", () => {
    const d = pickInto({ folders: [], includeSub: true }, ["/A"], []);
    expect(dropFrom(d, "/A").includeSub).toBe(true);
  });
});

describe("addMode", () => {
  it("tanpa folder aktif = first, selain itu = add", () => {
    expect(addMode(0)).toBe("first");
    expect(addMode(1)).toBe("add");
    expect(addMode(3)).toBe("add");
  });
});

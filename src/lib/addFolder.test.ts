import { describe, expect, it } from "vitest";
import { addMode, canConfirm, dropFrom, emptyDraft, pickInto, toggleSub } from "./addFolder";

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
  it("subfolder diatur per folder", () => {
    let d = pickInto(emptyDraft(), ["/A", "/B"], []);
    d = toggleSub(d, "/B");
    expect(d.subs).toEqual(["/B"]);
    d = toggleSub(d, "/A");
    expect(d.subs).toEqual(["/B", "/A"]);
    d = toggleSub(d, "/B");
    expect(d.subs).toEqual(["/A"]);
  });
  it("menghapus folder ikut menghapus opsi subfoldernya", () => {
    let d = toggleSub(pickInto(emptyDraft(), ["/A", "/B"], []), "/A");
    d = dropFrom(d, "/A");
    expect(d.folders).toEqual(["/B"]);
    expect(d.subs).toEqual([]);
  });
  it("toggle untuk folder yang tidak ada diabaikan", () => {
    expect(toggleSub(emptyDraft(), "/X").subs).toEqual([]);
  });
});

describe("addMode", () => {
  it("tanpa folder aktif = first, selain itu = add", () => {
    expect(addMode(0)).toBe("first");
    expect(addMode(2)).toBe("add");
  });
});

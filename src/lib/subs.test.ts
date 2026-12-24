import { describe, expect, it } from "vitest";
import { resolveSubsFor } from "./folders";

describe("resolveSubsFor", () => {
  it("hanya folder yang dicentang memakai subfolder", () => {
    expect(resolveSubsFor(["/A", "/B"], ["/B"], [], [])).toEqual(["/B"]);
  });
  it("tidak ada yang dicentang", () => {
    expect(resolveSubsFor(["/A", "/B"], [], [], [])).toEqual([]);
  });
  it("folder tersimpan membawa statusnya sendiri", () => {
    expect(resolveSubsFor(["/A"], [], ["/A", "/C"], ["/C"])).toEqual(["/C"]);
  });
  it("pilihan sekarang menang atas status tersimpan", () => {
    expect(resolveSubsFor(["/A"], [], ["/A"], ["/A"])).toEqual([]);
  });
  it("centang untuk folder di luar daftar dibuang", () => {
    expect(resolveSubsFor(["/A"], ["/X"], [], [])).toEqual([]);
  });
});

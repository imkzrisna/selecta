import { describe, expect, it } from "vitest";
import { anyMatch } from "./folders";
import { owningFolder, sourceLabel } from "./paths";

describe("owningFolder", () => {
  it("memilih folder yang memuat file", () => {
    expect(owningFolder("/B/x.jpg", ["/A", "/B"])).toBe("/B");
  });
  it("memilih yang paling dalam kalau bertumpuk", () => {
    expect(owningFolder("/A/sub/x.jpg", ["/A", "/A/sub"])).toBe("/A/sub");
  });
  it("null kalau di luar semua folder atau hanya mirip awalan", () => {
    expect(owningFolder("/lain/x.jpg", ["/A"])).toBeNull();
    expect(owningFolder("/foto2/x.jpg", ["/foto"])).toBeNull();
  });
  it("tahan garis miring di akhir", () => {
    expect(owningFolder("/A/x.jpg", ["/A/"])).toBe("/A/");
  });
});

describe("sourceLabel", () => {
  it("satu folder: sama seperti sebelumnya", () => {
    expect(sourceLabel("/A/x.jpg", ["/A"])).toBeNull();
    expect(sourceLabel("/A/hari2/x.jpg", ["/A"])).toBe("hari2");
  });
  it("banyak folder: nama folder sumber ikut tampil", () => {
    expect(sourceLabel("/Foto/B/x.jpg", ["/Foto/A", "/Foto/B"])).toBe("B");
    expect(sourceLabel("/Foto/B/hari2/x.jpg", ["/Foto/A", "/Foto/B"])).toBe("B/hari2");
  });
});

describe("anyMatch", () => {
  it("true kalau salah satu lolos, false kalau tidak ada", async () => {
    expect(await anyMatch([1, 2, 3], async (n) => n === 2)).toBe(true);
    expect(await anyMatch([1, 2, 3], async () => false)).toBe(false);
    expect(await anyMatch([], async () => true)).toBe(false);
  });
});

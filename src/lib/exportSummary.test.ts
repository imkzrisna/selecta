import { describe, expect, it } from "vitest";
import { failedLines, summaryLine } from "./exportSummary";

describe("exportSummary", () => {
  it("tidak ada ringkasan kalau semua berhasil", () => {
    expect(summaryLine({ ok: 5, failed: [] })).toBeNull();
  });
  it("menyebut jumlah berhasil dan gagal", () => {
    expect(summaryLine({ ok: 8, failed: ["a: x", "b: y"] })).toBe("8 berhasil, 2 gagal");
  });
  it("memendekkan path menjadi nama file", () => {
    expect(failedLines(["/a/b/IMG.jpg: gagal"]).lines).toEqual(["IMG.jpg: gagal"]);
  });
  it("memotong daftar panjang dan menghitung sisanya", () => {
    const many = Array.from({ length: 8 }, (_, i) => `f${i}.jpg: x`);
    const r = failedLines(many, 5);
    expect(r.lines).toHaveLength(5);
    expect(r.more).toBe(3);
  });
});

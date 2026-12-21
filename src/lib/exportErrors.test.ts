import { describe, expect, it } from "vitest";
import { formatFailed } from "./exportErrors";

describe("formatFailed", () => {
  it("memendekkan path menjadi nama file", () => {
    expect(formatFailed(["/a/b/IMG.jpg: gagal"])).toBe("• IMG.jpg: gagal");
  });

  it("tidak mengubah alasan yang memuat garis miring", () => {
    expect(formatFailed(["IMG.jpg: baca/tulis gagal"])).toBe("• IMG.jpg: baca/tulis gagal");
  });

  it("membatasi jumlah baris", () => {
    const many = Array.from({ length: 10 }, (_, i) => `f${i}.jpg: x`);
    const out = formatFailed(many).split("\n");
    expect(out).toHaveLength(9);
    expect(out[8]).toBe("…dan 2 file lainnya.");
  });
});

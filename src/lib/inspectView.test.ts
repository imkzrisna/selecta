import { describe, expect, it } from "vitest";
import { autoOffset, clampOffset, clampScale, zoomAround } from "./inspectView";

describe("inspectView", () => {
  it("skala dibatasi 25% sampai 800%", () => {
    expect(clampScale(0.01)).toBe(0.25);
    expect(clampScale(100)).toBe(8);
    expect(clampScale(2)).toBe(2);
  });
  it("foto kecil selalu di tengah", () => {
    expect(clampOffset(-500, 400, 1000)).toBe(300);
  });
  it("foto besar tidak boleh keluar tepi", () => {
    expect(clampOffset(50, 2000, 1000)).toBe(0);
    expect(clampOffset(-5000, 2000, 1000)).toBe(-1000);
    expect(clampOffset(-300, 2000, 1000)).toBe(-300);
  });
  it("posisi otomatis mengikuti kursor", () => {
    expect(autoOffset(2000, 1000, 0)).toBeCloseTo(0);
    expect(autoOffset(2000, 1000, 1000)).toBe(-1000);
    expect(autoOffset(400, 1000, 123)).toBe(300);
  });
  it("titik di bawah kursor tidak bergeser saat zoom", () => {
    const pos = -200, scale = 1, next = 2, cursor = 500;
    const before = (cursor - pos) / scale;
    const np = zoomAround(pos, scale, next, cursor);
    expect((cursor - np) / next).toBeCloseTo(before);
  });
});

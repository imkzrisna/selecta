import { describe, expect, it } from "vitest";
import { BULK_MAX_MS, BULK_MIN_MS, bulkGap, flyGap } from "./bulkPace";

describe("bulkGap", () => {
  it("sedikit foto memakai jeda penuh", () => {
    expect(bulkGap(1)).toBe(BULK_MAX_MS);
    expect(bulkGap(3)).toBe(BULK_MAX_MS);
    expect(bulkGap(10)).toBe(240);
  });
  it("banyak foto makin cepat", () => {
    expect(bulkGap(20)).toBe(125);
    expect(bulkGap(50)).toBe(55);
  });
  it("tidak pernah di bawah batas minimum", () => {
    expect(bulkGap(500)).toBe(BULK_MIN_MS);
  });
  it("jeda tidak naik saat foto bertambah", () => {
    let prev = Infinity;
    for (const n of [1, 5, 12, 25, 50, 100, 300]) {
      const g = bulkGap(n);
      expect(g).toBeLessThanOrEqual(prev);
      prev = g;
    }
  });
});

describe("flyGap", () => {
  it("sedikit foto: jeda lebih lebar, banyak foto: rapat", () => {
    expect(flyGap(3)).toBe(45);
    expect(flyGap(20)).toBe(30);
    expect(flyGap(40)).toBe(15);
  });
  it("tidak turun di bawah 8 ms dan dibatasi 40 kartu", () => {
    expect(flyGap(1000)).toBe(15);
    expect(flyGap(0)).toBe(45);
  });
});

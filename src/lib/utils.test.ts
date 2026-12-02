import { describe, it, expect } from "vitest";
import {
  splitName,
  cleanBase,
  extOf,
  longKindOf,
  shapeRatio,
  cacheSet,
} from "./utils";
import { burstExitMs, BURST_EXIT_MS, BURST_MIN_MS, BURST_RAMP } from "./motion";

describe("splitName", () => {
  it("memisahkan nama dan ekstensi", () => {
    expect(splitName("foto.jpg")).toEqual({ base: "foto", ext: ".jpg" });
  });
  it("memakai titik terakhir", () => {
    expect(splitName("a.b.png")).toEqual({ base: "a.b", ext: ".png" });
  });
  it("tanpa ekstensi", () => {
    expect(splitName("README")).toEqual({ base: "README", ext: "" });
  });
  it("file tersembunyi bukan ekstensi", () => {
    expect(splitName(".env")).toEqual({ base: ".env", ext: "" });
  });
});

describe("cleanBase", () => {
  it("mengganti karakter terlarang dengan tanda hubung", () => {
    expect(cleanBase("a/b\\c:d")).toBe("a-b-c-d");
  });
  it("memangkas spasi", () => {
    expect(cleanBase("  nama  ")).toBe("nama");
  });
});

describe("extOf", () => {
  it("huruf besar", () => {
    expect(extOf("foto.jpg")).toBe("JPG");
  });
  it("tanpa ekstensi jadi FILE", () => {
    expect(extOf("README")).toBe("FILE");
  });
});

describe("longKindOf dan shapeRatio", () => {
  it("foto normal bukan panjang", () => {
    expect(longKindOf(1.5)).toBeUndefined();
  });
  it("sangat tinggi", () => {
    expect(longKindOf(0.2)).toBe("tall");
  });
  it("sangat lebar", () => {
    expect(longKindOf(4)).toBe("wide");
  });
  it("tanpa rasio", () => {
    expect(longKindOf(undefined)).toBeUndefined();
    expect(longKindOf(null)).toBeUndefined();
  });
  it("shapeRatio membatasi bentuk ekstrem", () => {
    expect(shapeRatio(0.2)).toBe(0.72);
    expect(shapeRatio(4)).toBeCloseTo(4 / 3);
    expect(shapeRatio(1.5)).toBe(1.5);
  });
});

describe("cacheSet", () => {
  it("membuang entri terlama saat melewati batas", () => {
    const m = new Map<string, string>();
    cacheSet(m, "a", "1", 2);
    cacheSet(m, "b", "2", 2);
    cacheSet(m, "c", "3", 2);
    expect([...m.keys()]).toEqual(["b", "c"]);
  });
  it("menyimpan ulang kunci yang sama sebagai terbaru", () => {
    const m = new Map<string, string>();
    cacheSet(m, "a", "1", 2);
    cacheSet(m, "b", "2", 2);
    cacheSet(m, "a", "9", 2);
    cacheSet(m, "c", "3", 2);
    expect([...m.keys()]).toEqual(["a", "c"]);
  });
});

describe("burstExitMs", () => {
  it("mulai dari durasi burst awal", () => {
    expect(burstExitMs(0)).toBe(BURST_EXIT_MS);
  });
  it("mencapai minimum setelah rampa", () => {
    expect(burstExitMs(BURST_RAMP)).toBe(BURST_MIN_MS);
    expect(burstExitMs(BURST_RAMP + 50)).toBe(BURST_MIN_MS);
  });
  it("tidak pernah naik", () => {
    for (let i = 1; i <= BURST_RAMP; i++) {
      expect(burstExitMs(i)).toBeLessThanOrEqual(burstExitMs(i - 1));
    }
  });
});

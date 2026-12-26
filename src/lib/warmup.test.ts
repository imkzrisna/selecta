import { describe, expect, it } from "vitest";
import { needsWarm, reviewWarmPlan, runPool } from "./warmup";
import type { PhotoEntry } from "./types";

const ph = (n: string, kind: PhotoEntry["kind"] = "image"): PhotoEntry => ({ path: "/f/" + n, name: n, kind });

describe("needsWarm", () => {
  it("hanya gambar yang belum di cache", () => {
    const list = [ph("a.jpg"), ph("b.jpg"), ph("v.mp4", "video")];
    expect(needsWarm(list, (p) => p === "/f/a.jpg").map((p) => p.name)).toEqual(["b.jpg"]);
  });
  it("kosong kalau semua sudah ada", () => {
    expect(needsWarm([ph("a.jpg")], () => true)).toEqual([]);
  });
});

describe("runPool", () => {
  it("mengerjakan semua item dan melaporkan progres", async () => {
    const seen: number[] = [];
    let ran = 0;
    await runPool([1, 2, 3, 4, 5], 2, async () => { ran++; }, (d) => seen.push(d));
    expect(ran).toBe(5);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });
  it("tidak melebihi batas paralel", async () => {
    let active = 0, peak = 0;
    await runPool(Array.from({ length: 10 }, (_, i) => i), 3, async () => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
    expect(peak).toBeLessThanOrEqual(3);
  });
  it("satu yang gagal tidak menghentikan yang lain", async () => {
    let ok = 0;
    await runPool([1, 2, 3], 2, async (n) => { if (n === 2) throw new Error("x"); ok++; });
    expect(ok).toBe(2);
  });
  it("daftar kosong langsung selesai", async () => {
    await runPool([], 4, async () => { throw new Error("tidak boleh"); });
  });
});

describe("reviewWarmPlan", () => {
  const list = [ph("a.jpg"), ph("b.jpg"), ph("v.mp4", "video"), ph("c.jpg"), ph("d.jpg")];
  it("urutan mengikuti Review: terakhir dipilih lebih dulu, video dilewati", () => {
    const r = reviewWarmPlan(list, () => false, 2);
    expect(r.previews.map((p) => p.name)).toEqual(["d.jpg", "c.jpg", "b.jpg", "a.jpg"]);
    expect(r.fulls.map((p) => p.name)).toEqual(["d.jpg", "c.jpg"]);
  });
  it("pratinjau yang sudah ada tidak dimuat lagi", () => {
    const r = reviewWarmPlan(list, (p) => p === "/f/d.jpg" || p === "/f/a.jpg", 1);
    expect(r.previews.map((p) => p.name)).toEqual(["c.jpg", "b.jpg"]);
    expect(r.fulls.map((p) => p.name)).toEqual(["d.jpg"]);
  });
  it("kosong aman", () => {
    expect(reviewWarmPlan([], () => false, 3)).toEqual({ previews: [], fulls: [] });
  });
});

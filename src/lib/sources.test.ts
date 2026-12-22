import { describe, expect, it } from "vitest";
import {
  addSource, emptyPool, remainingCount, removeSource, selectedByFolder,
  selectedCount, selectPhoto, skipPhoto, unselectPhoto,
} from "./sources";
import type { PhotoEntry } from "./types";

const mk = (dir: string, n: number): PhotoEntry[] =>
  Array.from({ length: n }, (_, i) => ({
    path: `${dir}/${i + 1}.jpg`, name: `${i + 1}.jpg`, kind: "image" as const,
  }));

describe("pool banyak folder", () => {
  it("A 20 foto diambil 10, lalu B diambil 13 = 23 terpilih", () => {
    const A = mk("/A", 20), B = mk("/B", 20);
    let pool = addSource(emptyPool(), "/A", A);
    A.slice(0, 10).forEach((p) => (pool = selectPhoto(pool, p)));
    pool = addSource(pool, "/B", B);
    B.slice(0, 13).forEach((p) => (pool = selectPhoto(pool, p)));
    expect(selectedCount(pool)).toBe(23);
    expect(selectedByFolder(pool)).toEqual({ "/A": 10, "/B": 13 });
    expect(remainingCount(pool)).toBe(10 + 7);
  });

  it("sisa folder A tetap ada setelah pindah ke B", () => {
    const A = mk("/A", 5);
    let pool = addSource(emptyPool(), "/A", A);
    pool = selectPhoto(pool, A[0]);
    pool = addSource(pool, "/B", mk("/B", 2));
    expect(pool.sources[0].queue).toHaveLength(4);
  });

  it("memilih foto yang sama dua kali tidak menggandakan", () => {
    const A = mk("/A", 3);
    let pool = addSource(emptyPool(), "/A", A);
    pool = selectPhoto(selectPhoto(pool, A[0]), A[0]);
    expect(selectedCount(pool)).toBe(1);
  });

  it("menambah folder yang sama dua kali diabaikan", () => {
    const A = mk("/A", 3);
    const once = addSource(emptyPool(), "/A", A);
    expect(addSource(once, "/A", A)).toBe(once);
  });

  it("lewati memindahkan ke belakang antrean folder itu saja", () => {
    const A = mk("/A", 3), B = mk("/B", 2);
    let pool = addSource(addSource(emptyPool(), "/A", A), "/B", B);
    pool = skipPhoto(pool, "/A", A[0]);
    expect(pool.sources[0].queue.map((p) => p.name)).toEqual(["2.jpg", "3.jpg", "1.jpg"]);
    expect(pool.sources[1].queue).toEqual(B);
  });

  it("batal memilih mengembalikan ke depan antrean folder asal", () => {
    const A = mk("/A", 3), B = mk("/B", 2);
    let pool = addSource(addSource(emptyPool(), "/A", A), "/B", B);
    pool = selectPhoto(pool, B[0]);
    pool = unselectPhoto(pool, B[0]);
    expect(pool.sources[1].queue[0]).toEqual(B[0]);
    expect(selectedCount(pool)).toBe(0);
  });

  it("folder dihapus, pilihannya tetap", () => {
    const A = mk("/A", 3);
    let pool = addSource(emptyPool(), "/A", A);
    pool = removeSource(selectPhoto(pool, A[0]), "/A");
    expect(pool.sources).toHaveLength(0);
    expect(selectedCount(pool)).toBe(1);
  });

  it("folder yang ditambah belakangan tidak memuat foto yang sudah terpilih", () => {
    const A = mk("/A", 3);
    let pool = selectPhoto(addSource(emptyPool(), "/A", A), A[0]);
    pool = removeSource(pool, "/A");
    pool = addSource(pool, "/A", A);
    expect(pool.sources[0].queue).toHaveLength(2);
  });
});

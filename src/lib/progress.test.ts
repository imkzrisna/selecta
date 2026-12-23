import { describe, expect, it } from "vitest";
import { folderProgress } from "./progress";
import type { PhotoEntry } from "./types";

const mk = (dir: string, n: number): PhotoEntry[] =>
  Array.from({ length: n }, (_, i) => ({ path: `${dir}/${i}.jpg`, name: `${i}.jpg`, kind: "image" as const }));
const folders = ["/A", "/B"];
const index = (...lists: PhotoEntry[][]) =>
  new Map(lists.flat().map((p, i) => [p.path, i + 1] as [string, number]));

describe("folderProgress", () => {
  it("satu folder: persen dan nomor sama seperti sebelumnya", () => {
    const A = mk("/A", 10);
    const p = folderProgress("/A", ["/A"], A.slice(3), A.slice(0, 3), index(A), A[3].path);
    expect(p).toEqual({ total: 10, done: 3, percent: 30, frame: 4 });
  });
  it("folder B dihitung sendiri, tidak terpengaruh A", () => {
    const A = mk("/A", 20), B = mk("/B", 20);
    const idx = index(A, B);
    const selected = [...A.slice(0, 10), ...B.slice(0, 3)];
    const queue = [...A.slice(10), ...B.slice(3)];
    const p = folderProgress("/B", folders, queue, selected, idx, B[3].path);
    expect(p).toEqual({ total: 20, done: 3, percent: 15, frame: 4 });
  });
  it("foto yang dilewati tetap memakai nomor aslinya", () => {
    const B = mk("/B", 5);
    const queue = [B[2], B[3], B[4], B[1]];
    const p = folderProgress("/B", ["/B"], queue, [B[0]], index(B), B[2].path);
    expect(p.frame).toBe(3);
    expect(p.total).toBe(5);
  });
  it("null menghitung semua folder", () => {
    const A = mk("/A", 2), B = mk("/B", 3);
    expect(folderProgress(null, folders, [...A, ...B], [], index(A, B)).total).toBe(5);
  });
  it("kosong tidak membagi nol", () => {
    expect(folderProgress("/A", folders, [], [], new Map())).toEqual({ total: 0, done: 0, percent: 0, frame: 1 });
  });
});

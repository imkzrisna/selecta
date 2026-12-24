import { describe, expect, it } from "vitest";
import { dropFolderQueue, folderStats, nextWithRemaining, queueForFolder, statLabel } from "./activeFolder";
import type { PhotoEntry } from "./types";

const mk = (dir: string, n: number): PhotoEntry[] =>
  Array.from({ length: n }, (_, i) => ({ path: `${dir}/${i}.jpg`, name: `${i}.jpg`, kind: "image" as const }));
const folders = ["/A", "/B"];

describe("activeFolder", () => {
  it("antrean hanya berisi foto folder aktif", () => {
    const q = [...mk("/A", 3), ...mk("/B", 2)];
    expect(queueForFolder(q, "/B", folders)).toHaveLength(2);
    expect(queueForFolder(q, "/A", folders)).toHaveLength(3);
  });
  it("null berarti semua folder", () => {
    const q = [...mk("/A", 3), ...mk("/B", 2)];
    expect(queueForFolder(q, null, folders)).toHaveLength(5);
  });
  it("urutan antrean dipertahankan", () => {
    const q = mk("/A", 4);
    expect(queueForFolder(q, "/A", folders).map((p) => p.name)).toEqual(["0.jpg", "1.jpg", "2.jpg", "3.jpg"]);
  });
  it("kasus A 20 foto diambil 10, B diambil 13", () => {
    const A = mk("/A", 20), B = mk("/B", 20);
    const selected = [...A.slice(0, 10), ...B.slice(0, 13)];
    const queue = [...A.slice(10), ...B.slice(13)];
    const s = folderStats(folders, queue, selected);
    expect(s).toEqual([
      { folder: "/A", remaining: 10, selected: 10 },
      { folder: "/B", remaining: 7, selected: 13 },
    ]);
    expect(s[0].selected + s[1].selected).toBe(23);
  });
  it("folder berikutnya yang masih punya sisa", () => {
    const s = [
      { folder: "/A", remaining: 0, selected: 5 },
      { folder: "/B", remaining: 4, selected: 0 },
    ];
    expect(nextWithRemaining(s, "/A")).toBe("/B");
    expect(nextWithRemaining(s, "/B")).toBeNull();
  });
});

describe("statLabel", () => {
  it("menampilkan sisa dan terpilih", () => {
    expect(statLabel({ folder: "/A", remaining: 10, selected: 13 })).toBe("10 sisa · 13 terpilih");
  });
});

describe("dropFolderQueue", () => {
  it("hanya membuang antrean folder itu", () => {
    const q = [...mk("/A", 3), ...mk("/B", 2)];
    const r = dropFolderQueue(q, "/A", folders);
    expect(r.removed).toBe(3);
    expect(r.queue).toHaveLength(2);
    expect(r.queue.every((p) => p.path.startsWith("/B"))).toBe(true);
  });
  it("folder tanpa sisa tidak mengubah apa pun", () => {
    const q = mk("/B", 2);
    expect(dropFolderQueue(q, "/A", folders)).toEqual({ queue: q, removed: 0 });
  });
});

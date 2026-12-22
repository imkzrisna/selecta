import { describe, expect, it } from "vitest";
import { restorePool, serializePool } from "./poolSession";
import { addSource, emptyPool, selectPhoto, removeSource } from "./sources";
import type { PhotoEntry } from "./types";

const mk = (dir: string, n: number): PhotoEntry[] =>
  Array.from({ length: n }, (_, i) => ({ path: `${dir}/${i + 1}.jpg`, name: `${i + 1}.jpg`, kind: "image" as const }));

const build = () => {
  const A = mk("/A", 20), B = mk("/B", 20);
  let pool = addSource(addSource(emptyPool(), "/A", A), "/B", B);
  A.slice(0, 10).forEach((p) => (pool = selectPhoto(pool, p)));
  B.slice(0, 13).forEach((p) => (pool = selectPhoto(pool, p)));
  return { A, B, pool };
};

describe("pool session", () => {
  it("simpan lalu pulihkan: 23 terpilih, sisa antrean sama", () => {
    const { A, B, pool } = build();
    const raw = JSON.parse(serializePool(pool, { "/A/1.jpg": "satu" }));
    const r = restorePool(raw, { "/A": A, "/B": B });
    expect(r.pool.selected).toHaveLength(23);
    expect(r.pool.sources[0].queue).toHaveLength(10);
    expect(r.pool.sources[1].queue).toHaveLength(7);
    expect(r.renames).toEqual({ "/A/1.jpg": "satu" });
    expect(r.stale).toBe(0);
  });

  it("file yang hilang dibuang dan dihitung", () => {
    const { A, B, pool } = build();
    const raw = JSON.parse(serializePool(pool, {}));
    const r = restorePool(raw, { "/A": A.slice(1), "/B": B });
    expect(r.pool.selected).toHaveLength(22);
    expect(r.stale).toBe(1);
  });

  it("pilihan dari folder yang dikeluarkan tetap ada kalau filenya masih ada", () => {
    const { A, B, pool } = build();
    const raw = JSON.parse(serializePool(removeSource(pool, "/A"), {}));
    const r = restorePool(raw, { "/B": B }, (p) => p.startsWith("/A/"));
    expect(r.pool.selected).toHaveLength(23);
    expect(r.pool.sources).toHaveLength(1);
    expect(A.length).toBe(20);
  });

  it("folder baru di disk masuk antrean, foto terpilih tidak ikut antrean", () => {
    const { A, B, pool } = build();
    const raw = JSON.parse(serializePool(pool, {}));
    const extra = { path: "/A/baru.jpg", name: "baru.jpg", kind: "image" as const };
    const r = restorePool(raw, { "/A": [...A, extra], "/B": B });
    const q = r.pool.sources[0].queue;
    expect(q[q.length - 1]).toEqual(extra);
    expect(r.pool.sources[0].queue.some((p) => p.path === "/A/1.jpg")).toBe(false);
  });

  it("data rusak tidak membuat error", () => {
    const A = mk("/A", 2);
    for (const bad of [null, 42, "x", [], { selected: "x", folders: 5 }]) {
      const r = restorePool(bad, { "/A": A });
      expect(r.pool.selected).toEqual([]);
      expect(r.pool.sources[0].queue).toEqual(A);
    }
  });
});

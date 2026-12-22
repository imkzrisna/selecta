import { describe, expect, it } from "vitest";
import { restoreSession } from "./session";
import type { PhotoEntry } from "./types";

const ph = (n: string): PhotoEntry => ({ path: "/f/" + n, name: n, kind: "image" });
const [a, b, c] = [ph("a.jpg"), ph("b.jpg"), ph("c.jpg")];

describe("restoreSession", () => {
  it("memulihkan terpilih, antrean, dan sisa foto baru", () => {
    const r = restoreSession({ selected: [a.path], queue: [b.path] }, [a, b, c]);
    expect(r.selected).toEqual([a]);
    expect(r.queue).toEqual([b, c]);
    expect(r.stale).toBe(0);
  });

  it("membuang dan menghitung file yang sudah hilang", () => {
    const r = restoreSession({ selected: [a.path, "/f/hilang.jpg"], queue: ["/f/x.jpg"] }, [a, b]);
    expect(r.selected).toEqual([a]);
    expect(r.stale).toBe(2);
  });

  it("foto yang terpilih tidak ikut di antrean", () => {
    const r = restoreSession({ selected: [a.path], queue: [a.path, b.path] }, [a, b]);
    expect(r.queue).toEqual([b]);
  });

  it("rename hanya untuk file yang masih ada dan bertipe string", () => {
    const r = restoreSession({ renames: { [a.path]: "baru", "/f/hilang.jpg": "x", [b.path]: 5 } }, [a, b]);
    expect(r.renames).toEqual({ [a.path]: "baru" });
  });

  it("riwayat dengan tipe salah dibuang", () => {
    const r = restoreSession({ history: [{ type: "select", path: a.path }, { type: "ngawur", path: b.path }] }, [a, b]);
    expect(r.history).toEqual([{ type: "select", photo: a }]);
    expect(r.stale).toBe(1);
  });

  it("data rusak tidak membuat error", () => {
    for (const bad of [null, 42, "x", [], { selected: "bukan-array" }]) {
      const r = restoreSession(bad, [a, b]);
      expect(r.queue).toEqual([a, b]);
      expect(r.selected).toEqual([]);
    }
  });
});

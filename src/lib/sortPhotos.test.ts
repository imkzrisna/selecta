import { describe, expect, it } from "vitest";
import { sortPhotos } from "./sortPhotos";
import type { PhotoEntry } from "./types";

const ph = (name: string): PhotoEntry => ({ path: "/f/" + name, name, kind: "image" });

describe("sortPhotos newest", () => {
  it("terbaru ke terlama", () => {
    const list = [ph("a.jpg"), ph("b.jpg"), ph("c.jpg")];
    const mods = new Map([["/f/a.jpg", 10], ["/f/b.jpg", 30], ["/f/c.jpg", 20]]);
    expect(sortPhotos(list, "newest", new Map(), mods).map((p) => p.name)).toEqual(["b.jpg", "c.jpg", "a.jpg"]);
  });
  it("tanggal sama diurutkan menurut nama", () => {
    const list = [ph("b2.jpg"), ph("b10.jpg"), ph("b1.jpg")];
    const mods = new Map([["/f/b1.jpg", 5], ["/f/b2.jpg", 5], ["/f/b10.jpg", 5]]);
    expect(sortPhotos(list, "newest", new Map(), mods).map((p) => p.name)).toEqual(["b1.jpg", "b2.jpg", "b10.jpg"]);
  });
});

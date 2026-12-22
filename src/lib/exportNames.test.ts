import { describe, expect, it } from "vitest";
import { countDuplicateNames } from "./exportNames";
import type { PhotoEntry } from "./types";

const ph = (path: string): PhotoEntry => ({
  path,
  name: path.split("/").pop()!,
  kind: "image",
});

describe("countDuplicateNames", () => {
  it("0 kalau semua nama berbeda", () => {
    expect(countDuplicateNames([ph("/a/1.jpg"), ph("/a/2.jpg")], {})).toBe(0);
  });

  it("menghitung nama sama dari folder berbeda, tanpa beda huruf", () => {
    const list = [ph("/a/IMG.jpg"), ph("/b/img.JPG"), ph("/c/IMG.jpg")];
    expect(countDuplicateNames(list, {})).toBe(2);
  });

  it("memakai nama hasil rename", () => {
    const list = [ph("/a/1.jpg"), ph("/a/2.jpg")];
    expect(countDuplicateNames(list, { "/a/2.jpg": "1" })).toBe(1);
  });
});

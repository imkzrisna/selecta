import { describe, expect, it } from "vitest";
import { cacheActive, isIdleScreen } from "./cacheStage";

describe("cacheStage", () => {
  it("layar kosong hanya saat sortir tanpa folder", () => {
    expect(isIdleScreen("sorting", 0)).toBe(true);
    expect(isIdleScreen("sorting", 1)).toBe(false);
    expect(isIdleScreen("review", 0)).toBe(false);
  });
  it("cache aktif di layar kosong dan selesai, tidak saat sortir berjalan", () => {
    expect(cacheActive("sorting", 0)).toBe(true);
    expect(cacheActive("done", 2)).toBe(true);
    expect(cacheActive("sorting", 2)).toBe(false);
    expect(cacheActive("preparing", 0)).toBe(false);
  });
});

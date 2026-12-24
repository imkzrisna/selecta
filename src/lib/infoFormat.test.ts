import { describe, expect, it } from "vitest";
import { aspectLabel, fmtSize, megapixels } from "./infoFormat";

describe("infoFormat", () => {
  it("ukuran file", () => {
    expect(fmtSize(512)).toBe("512 B");
    expect(fmtSize(2048)).toBe("2.0 KB");
    expect(fmtSize(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(fmtSize(3 * 1024 ** 3)).toBe("3.00 GB");
  });
  it("megapiksel", () => {
    expect(megapixels(6000, 4000)).toBe("24.0 MP");
  });
  it("rasio umum", () => {
    expect(aspectLabel(6000, 4000)).toBe("3:2");
    expect(aspectLabel(1920, 1080)).toBe("16:9");
    expect(aspectLabel(1000, 1000)).toBe("1:1");
  });
  it("rasio tidak umum jadi desimal, dan nol aman", () => {
    expect(aspectLabel(1001, 333)).toBe("3.01:1");
    expect(aspectLabel(0, 10)).toBe("");
  });
});

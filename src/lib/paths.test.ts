import { describe, expect, it } from "vitest";
import { relativeDir, locationLabel } from "./paths";

describe("relativeDir", () => {
  it("kosong untuk file langsung di folder sumber", () => {
    expect(relativeDir("/f/IMG.jpg", "/f")).toBe("");
  });
  it("mengembalikan subfolder bertingkat", () => {
    expect(relativeDir("/f/hari2/a/IMG.jpg", "/f")).toBe("hari2/a");
  });
  it("tahan terhadap garis miring di akhir dan separator Windows", () => {
    expect(relativeDir("/f/x/IMG.jpg", "/f/")).toBe("x");
    expect(relativeDir("C:\\f\\x\\IMG.jpg", "C:\\f")).toBe("x");
  });
  it("kosong kalau file di luar folder sumber atau mirip awalan", () => {
    expect(relativeDir("/lain/IMG.jpg", "/f")).toBe("");
    expect(relativeDir("/foto2/x/IMG.jpg", "/foto")).toBe("");
  });
});

describe("locationLabel", () => {
  it("null untuk folder utama, teks untuk subfolder", () => {
    expect(locationLabel("/f/IMG.jpg", "/f")).toBeNull();
    expect(locationLabel("/f/hari2/IMG.jpg", "/f")).toBe("hari2");
  });
});

import { describe, expect, it } from "vitest";
import { bulkAction } from "./reviewBulk";

const k = (key: string, o: Partial<{ shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) =>
  bulkAction({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...o });

describe("bulkAction", () => {
  it("Shift+Atas = ACC semua, Shift+Bawah = keluarkan semua", () => {
    expect(k("ArrowUp", { shiftKey: true })).toBe("accept-all");
    expect(k("ArrowDown", { shiftKey: true })).toBe("eject-all");
  });
  it("tanpa Shift bukan aksi massal", () => {
    expect(k("ArrowUp")).toBeNull();
    expect(k("ArrowDown")).toBeNull();
  });
  it("kombinasi dengan Cmd/Ctrl/Alt diabaikan", () => {
    expect(k("ArrowUp", { shiftKey: true, metaKey: true })).toBeNull();
    expect(k("ArrowDown", { shiftKey: true, ctrlKey: true })).toBeNull();
    expect(k("ArrowUp", { shiftKey: true, altKey: true })).toBeNull();
  });
  it("tombol lain diabaikan", () => {
    expect(k("ArrowLeft", { shiftKey: true })).toBeNull();
  });
});

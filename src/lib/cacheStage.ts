import type { Stage } from "./types";

// Layar kosong = sortir tanpa folder aktif.
export const isIdleScreen = (stage: Stage, folderCount: number) =>
  stage === "sorting" && folderCount === 0;

// Ukuran cache dimuat dan cache dipangkas saat layar kosong atau selesai.
export const cacheActive = (stage: Stage, folderCount: number) =>
  isIdleScreen(stage, folderCount) || stage === "done";

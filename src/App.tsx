import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  useReducer,
} from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { open, ask } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";
import { CARD_POP_IN_MS, NORMAL_EXIT_MS, BURST_IDLE_MS, BURST_GATE_MS, MAX_PENDING_BURST, UNDO_BACK_MS, UNDO_TRAY_MS, burstExitMs } from "./lib/motion";
import { flyGhost } from "./lib/ghost";
import { useCardPinchZoom } from "./lib/useCardPinchZoom";
import { useFitUpscale } from "./lib/useFitUpscale";
import ShortcutsModal from "./components/ui/ShortcutsModal";
import SortingTopBar from "./components/ui/SortingTopBar";
import SortingControls from "./components/ui/SortingControls";
import BackStack from "./components/ui/BackStack";
import FrontCard from "./components/ui/FrontCard";
import ExportScreen from "./components/screens/ExportScreen";
import SetupScreen from "./components/screens/SetupScreen";
import PreparingScreen from "./components/screens/PreparingScreen";
import DoneScreen from "./components/screens/DoneScreen";
import ReviewScreen from "./components/screens/ReviewScreen";
import SelectedTray from "./components/ui/SelectedTray";
import { useCacheManager } from "./hooks/useCacheManager";
import { TrayGlyph } from "./components/ui/Glyphs";
import ZoomBadge from "./components/ui/ZoomBadge";
import InspectOverlay from "./components/ui/InspectOverlay";
import InfoPanel from "./components/ui/InfoPanel";
import { DelayedSpinner } from "./components/ui/DelayedSpinner";
import type {
  PhotoKind,
  PhotoEntry,
  Stage,
  ExitDirection,
  HistoryEntry,
  Toast,
  ToastKind,
  UndoMode,
} from "./lib/types";
import {
  seededOffset,
  cacheSet,
  splitName,
  cleanBase,
  longKindOf,
  shapeRatio,
} from "./lib/utils";
import PdfViewer from "./components/media/PdfViewer";
import VideoViewer from "./components/media/VideoViewer";
import ImageZoomViewer from "./components/media/ImageZoomViewer";
import { prefetchThumb } from "./components/media/BackThumb";

const STACK_DEPTH = 2; // hanya 1 sheet yang tampil membelakangi current
const HISTORY_LIMIT = 5000;
// Jendela decode: preview (ringan) lebih luas, file asli (berat) dibatasi.
const DECODE_PREVIEW_WINDOW = 20;
const DECODE_FULL_WINDOW = 3;
// Foto yang baru diputuskan tetap di-decode supaya undo langsung tajam.
const UNDO_DECODE_WINDOW = 6;
// Jumlah foto pertama yang harus siap sebelum masuk sorting.
const READY_COUNT = 20;
// Foto disiapkan per batch. Batch berikutnya mulai saat sisa foto siap <= trigger.
const BATCH_SIZE = 20;
// Setelah masuk sorting, prefetch latar jalan pelan: 1 pekerja + jeda ini.
const BG_GAP_MS = 250;
// Undo: gerbang ketukan sama dengan left arrow (120ms). Ditahan = burst
// dengan ritme tetap yang tidak terlalu cepat.
const UNDO_TAP_GATE_MS = 120;
const UNDO_HELD_GATE_MS = 240;
const UNDO_HELD_MS = 300;
// Exit animation durations (320ms left / 460ms right) live in App.css as
// `.preview-card.exit-left` / `.exit-right` — keep them in sync if changed.

// Deterministic "randomness" from a filename, so each sheet in the stack
// keeps the same tiny tilt/offset across re-renders instead of jittering.


let toastId = 0;

// Kartu belakang dimuat di dalam kotak kartu depan (94%), rasio asli dijaga.
// Foto memanjang (rasio ekstrem) tampil di kartu normal dan isinya digulir.

// Pisahkan "nama.ext" menjadi base + ext (ext termasuk titik, atau "").

// Spinner yang baru dirender setelah delay (default 500ms) sejak elemen
// ini dimount — mencegah "flash" spinner untuk loading yang cepat selesai.
// Kalau parent-nya unmount komponen ini sebelum delay habis (mis. loading
// selesai duluan), spinner tidak akan sempat terlihat sama sekali.

function App() {
  const [stage, setStage] = useState<Stage>("setup");
  const [sourceFolder, setSourceFolder] = useState<string>("");
  const [destFolder, setDestFolder] = useState<string>("");
  // Filter jenis media yang ditampilkan di stack sorting. Bisa diganti
  // kapan saja SETELAH folder dipilih (di top-bar layar sorting), bukan
  // di layar setup. Item jenis lain tetap ada di `queue`, cuma disembunyikan.
  const [mediaFilter, setMediaFilter] = useState<"all" | PhotoKind>("all");
  const [queue, setQueue] = useState<PhotoEntry[]>([]);
  const [totalLoaded, setTotalLoaded] = useState(0);
  // Progress ASLI dari prefetch (bukan timer palsu) — ditampilkan di
  // layar "preparing" antara klik "Mulai Sortir" dan masuk sorting.
  const [prepareProgress, setPrepareProgress] = useState({ done: 0, total: 0 });
  const [selectedCount, setSelectedCount] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string>("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [immersive, setImmersive] = useState(false);
  // Pop up pilih folder tujuan: muncul setelah preview selesai dirender.
  // Foto yang sedang dibuka di mode besar (zoom pinch).
  const [zoomPhoto, setZoomPhoto] = useState<PhotoEntry | null>(null);
  // Sumber resolusi penuh untuk mode besar (menggantikan preview 2048px).
  const [scrolledPath, setScrolledPath] = useState<string | null>(null);
  const [zoomFullSrc, setZoomFullSrc] = useState("");
  const [zoomFailed, setZoomFailed] = useState(false);
  useEffect(() => {
    setZoomFullSrc("");
    setZoomFailed(false);
    if (!zoomPhoto) return;
    let cancelled = false;
    invoke<string>("get_full_image", { path: zoomPhoto.path })
      .then((full) => {
        if (cancelled) return;
        const url = convertFileSrc(full);
        // Muat penuh di belakang layar, ganti setelah siap (tanpa kedip).
        const img = new Image();
        img.onload = () => {
          if (!cancelled) setZoomFullSrc(url);
        };
        img.src = url;
      })
      .catch((e) => {
        console.warn("Gagal memuat resolusi penuh:", e);
        if (!cancelled) setZoomFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [zoomPhoto]);
  // Halaman review: index foto yang sedang dicek + total yang sudah tersimpan.
  const [, setReviewIndex] = useState(0);
  const [reviewOrder, setReviewOrder] = useState<string[]>([]);
  const [approved, setApproved] = useState<string[]>([]);
  const savedTotal = useRef(0);
  // Nama baru (tanpa ekstensi) per path, diterapkan saat Simpan.
  const [renames, setRenames] = useState<Record<string, string>>({});
  // Pengaturan export.
  const [exportMode, setExportMode] = useState<"original" | "zip">("original");
  const [exportZipName, setExportZipName] = useState("Selecta-export");
  const [exportOutput, setExportOutput] = useState("");

  // drag state (not React state, to avoid re-render thrash while dragging)
  const cardRef = useRef<HTMLDivElement>(null);

  // exit animation: which direction the top print is currently leaving in.
  // "left"  -> not decided yet, slides back into the waiting pile
  // "right" -> selected, lifts off toward the tray
  const [exitDir, setExitDir] = useState<ExitDirection>(null);
  // Guard SINKRON (bukan cuma state) — dicek & di-set SEBELUM setExitDir
  // dipanggil. State React (`exitDir`) baru "terlihat" oleh closure lain
  // setelah re-render, jadi kalau drag/keyboard trigger kedua datang
  // sangat cepat (spam), closure itu bisa masih membaca exitDir lama
  // (null) walau exit pertama sudah berjalan. Ref ini dibaca/ditulis
  // langsung tanpa menunggu render, jadi tidak ada celah race sama sekali.
  const exitInProgress = useRef(false);
  // true selama tombol Z ditahan (cek ketajaman): keputusan swipe dikunci.
  const inspectRef = useRef(false);
  // Token + flag supaya failsafe/animationend lama tidak menutup exit baru.
  const exitToken = useRef(0);
  const exitActive = useRef(false);
  const lastLeftAt = useRef(0);
  // Spam saat terkunci di ujung batch: diabaikan sampai berhenti menekan.
  // Hold: aktif sejak tekanan pertama yang diblokir di ujung batch, dilepas HANYA oleh timer.
  const holdRef = useRef<{
    path: string; at: number; from: number; to: number; notified: boolean; toastAt: number; readyAt?: number;
  } | null>(null);
  const lastPressAt = useRef(0);
  const batchToastKey = useRef(0);
  const nudgeN = useRef(0);
  const origIdx = useRef<Map<string, number>>(new Map());
  const batchOk = useRef<Set<string>>(new Set());
  const tryApproveRef = useRef<() => void>(() => {});
  // Daftar foto yang harus selesai semua sebelum kunci ujung batch terbuka.
  const isLockedRef = useRef<() => boolean>(() => false);
  const lastRightAt = useRef(0);
  const burstStreak = useRef(0);
  const lastUndoAt = useRef(0);
  const undoStreak = useRef(0);
  const undoHeld = useRef(false);
  const burstCommitRef = useRef<
    (dir: "left" | "right", ms: number, fast: boolean) => boolean
  >(() => false);
  const pendingDirs = useRef<("left" | "right")[]>([]);
  const drainRef = useRef<() => void>(() => {});
  const drainTimer = useRef<number | null>(null);
  const drainTries = useRef(0);
  const heldRepeat = useRef(false);
  const burstRef = useRef(false);
  const burstTimer = useRef<number | null>(null);
  const [burst, setBurst] = useState(false);
  const [trayBump, setTrayBump] = useState(false);

  const previewCache = useRef<Map<string, string>>(new Map());
  // Melacak path yang gagal di-prefetch, supaya tidak dicoba berulang-ulang
  // di setiap render (yang akan membebani backend tanpa guna kalau memang
  // filenya konsisten gagal, misal format tidak didukung).
  const failedPreviews = useRef<Set<string>>(new Set());
  // Menandai "generasi" prefetch massal yang sedang berjalan — dinaikkan
  // tiap kali startSorting/resetApp dipanggil, supaya prefetch dari sesi
  // folder sebelumnya otomatis berhenti mengisi cache begitu user pindah
  // ke folder baru (mencegah race antara sesi lama dan baru).
  const prefetchGeneration = useRef(0);
  // previewCache adalah ref (bukan state) demi performa — tapi itu artinya
  // React tidak otomatis re-render saat prefetch di background selesai
  // mengisi cache. Kartu tumpukan (stack-sheet) yang membaca cache ini saat
  // render jadi bisa tetap kosong selamanya kalau kebetulan tidak ada
  // re-render lain yang lewat. Counter ini sengaja di-bump setiap prefetch
  // selesai, supaya React tahu harus re-render dan kartu tumpukan bisa
  // menampilkan thumbnail yang baru saja masuk ke cache.
  const [, forceCacheRerender] = useReducer((n: number) => n + 1, 0);
  const history = useRef<HistoryEntry[]>([]);
  // Animasi masuk khusus untuk kartu hasil undo. Dicocokkan lewat path
  // supaya hanya kartu itu yang beranimasi; dihapus saat exit berikutnya.
  const [undoAnim, setUndoAnim] = useState<{
    path: string;
    kind: "from-tray" | "from-back";
    x?: number;
    y?: number;
    ms?: number;
  } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [undoFlash, setUndoFlash] = useState(false);

  // Selected-photos list (most recent first) backing the tray dropdown,
  // plus whether that dropdown is currently open.
  const [selectedPhotos, setSelectedPhotos] = useState<PhotoEntry[]>([]);
  const selectedPhotosRef = useRef<PhotoEntry[]>([]);
  selectedPhotosRef.current = selectedPhotos;
  // Mode undo: "all" membatalkan lewati + pilih, "queue" hanya yang dilewati.
  const [undoMode, setUndoModeState] = useState<UndoMode>(() => {
    try {
      return localStorage.getItem("selecta.undoMode") === "queue" ? "queue" : "all";
    } catch {
      return "all";
    }
  });
  const undoModeRef = useRef<UndoMode>(undoMode);
  undoModeRef.current = undoMode;
  const setUndoMode = (m: UndoMode) => {
    setUndoModeState(m);
    try {
      localStorage.setItem("selecta.undoMode", m);
    } catch {
      /* abaikan */
    }
  };
  // --- Mode Banding (Compare Mode) ---
  // referencePhoto = foto "patokan" di kotak kiri, statis selama mode aktif.
  // Diaktifkan lewat ArrowDown (dari kartu current saat sorting biasa) atau
  // klik foto di tray Selected. Dinonaktifkan lewat ArrowUp.
  const [compareMode, setCompareMode] = useState(false);
  const [referencePhoto, setReferencePhoto] = useState<PhotoEntry | null>(null);
  // Kotak foto patokan TIDAK langsung tampil begitu compare mode aktif —
  // yang muncul duluan cuma tombol bulat kecil di kiri. Klik tombol itu
  // untuk membuka/menutup kotak patokan.
  const [referenceBoxOpen, setReferenceBoxOpen] = useState(false);
  // Lebar kotak patokan (kiri) dalam persen dari total lebar compare-stage.
  // Diubah lewat drag pada resize handle di antara kotak kiri-kanan.
  const [referenceWidthPct, setReferenceWidthPct] = useState(50);
  // Modal referensi lengkap semua keyboard shortcut, dibuka lewat tombol "?"
  // atau tombol keyboard "?" itu sendiri.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  // Rasio lebar/tinggi asli media yang sedang tampil — dipakai supaya
  // bingkai foto (preview-photo-inner) dan kotak patokan (compare-reference-box)
  // "memeluk" bentuk asli media (persegi panjang lebar untuk PDF/foto
  // landscape, tinggi untuk potret) alih-alih selalu kotak besar dengan
  // letterbox kosong di kiri-kanan/atas-bawah.
  const [skipResizeAnim, setSkipResizeAnim] = useState(false);
  const [currentAspectRatio, setCurrentAspectRatio] = useState<number | null>(
    null,
  );
  // Rasio lebar/tinggi per-item untuk kartu tumpukan di belakang current,
  // dikunci per path (bukan satu nilai global) karena beberapa kartu
  // belakang bisa tampil sekaligus, masing-masing rasio beda. Diisi
  // lewat onLoad <img> thumbnail di stack-sheet.
  const [stackAspectRatios, setStackAspectRatios] = useState<
    Record<string, number>
  >({});
  const [referenceAspectRatio, setReferenceAspectRatio] = useState<
    number | null
  >(null);

  useEffect(() => {
    setReferenceAspectRatio(null); // reset — menunggu patokan baru selesai load
  }, [referencePhoto]);
  const compareStageRef = useRef<HTMLDivElement>(null);
  const isResizingCompare = useRef(false);
  const resizeRafId = useRef<number | null>(null);

  // --- Resize kotak patokan (drag divider antara kiri-kanan) ---
  const onResizePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    isResizingCompare.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }, []);

  const onResizePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isResizingCompare.current || !compareStageRef.current) return;
    const clientX = e.clientX;
    if (resizeRafId.current) return;
    resizeRafId.current = requestAnimationFrame(() => {
      resizeRafId.current = null;
      if (!compareStageRef.current) return;
      const rect = compareStageRef.current.getBoundingClientRect();
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setReferenceWidthPct(Math.min(75, Math.max(25, pct)));
    });
  }, []);

  const onResizePointerUp = useCallback((e: React.PointerEvent) => {
    if (resizeRafId.current) {
      cancelAnimationFrame(resizeRafId.current);
      resizeRafId.current = null;
    }
    isResizingCompare.current = false;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
  }, []);
  const [trayOpen, setTrayOpen] = useState(false);
  const trayRef = useRef<HTMLDivElement>(null);

  // A photo from the dropdown currently shown large in the lightbox.
  const [viewingPhoto, setViewingPhoto] = useState<PhotoEntry | null>(null);
  const [fullViewPhoto, setFullViewPhoto] = useState<PhotoEntry | null>(null);
  const [frontNat, setFrontNat] = useState<{ path: string; w: number; h: number } | null>(null);
  const [fullViewAspectRatio, setFullViewAspectRatio] = useState<number | null>(
    null,
  );
  useEffect(() => {
    setFullViewAspectRatio(null); // reset — menunggu media baru selesai load
  }, [fullViewPhoto]);

  // --- Toasts (replace inline red text with a stack that self-clears) ---
  const dismissToast = useCallback((key: string) => {
    setToasts((cur) => cur.filter((n) => n.key !== key));
  }, []);
  const dismissWaiting = useCallback(() => {
    setToasts((cur) => {
      const next = cur.filter((n) => n.kind !== "wait" && n.kind !== "warn");
      return next.length === cur.length ? cur : next;
    });
  }, []);
  const shakeToast = useCallback((strength: number) => {
    const el = document.querySelector<HTMLElement>(".toast.toast-warn");
    if (!el) return;
    if (strength >= 5) el.classList.add("is-lockout");
    if (strength > 5) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const px = 4 + strength;
    el.getAnimations().forEach((x) => x.cancel());
    el.animate(
      [
        { transform: "translateX(0)" },
        { transform: `translateX(${-px}px)` },
        { transform: `translateX(${px * 0.8}px)` },
        { transform: `translateX(${-px * 0.5}px)` },
        { transform: `translateX(${px * 0.25}px)` },
        { transform: "translateX(0)" },
      ],
      { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, []);
  const toastTimers = useRef<Map<number, number>>(new Map());
  const pushToast = useCallback(
    (
      message: string,
      kind: ToastKind = "info",
      key?: string,
      ttl = 4200,
      extra?: { title?: string; progress?: number; n?: number },
    ) => {
      const arm = (id: number) => {
        const old = toastTimers.current.get(id);
        if (old) window.clearTimeout(old);
        toastTimers.current.set(
          id,
          window.setTimeout(() => {
            toastTimers.current.delete(id);
            setToasts((x) => x.filter((n) => n.id !== id));
          }, ttl),
        );
      };
      setToasts((cur) => {
        const same = cur.find((n) => (key ? n.key === key : n.message === message));
        if (same) {
          arm(same.id);
          return cur.map((n) => (n.id === same.id ? { ...n, message, kind, ttl, ...extra } : n));
        }
        const id = ++toastId;
        arm(id);
        return [...cur, { id, message, kind, key, ttl, ...extra }].slice(-3);
      });
    },
    [],
  );

  // --- Pilih folder sumber foto ---
  const pickSourceFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Pilih folder berisi foto",
    });
    if (selected && typeof selected === "string") {
      setSourceFolder(selected);
    }
  };

  // --- Pilih folder tujuan (foto yang dipilih) ---
  const pickDestFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Pilih folder tujuan untuk foto terpilih",
      canCreateDirectories: true,
    });
    if (selected && typeof selected === "string") {
      setDestFolder(selected);
    }
  };

  // --- Prefetch background: begitu sorting dimulai, langsung mulai
  // memuat preview SEMUA foto (bukan cuma yang dekat current), dengan
  // concurrency terbatas supaya tidak menembak ratusan invoke sekaligus.
  // PDF/video dilewati di sini — ditangani viewer masing-masing, bukan
  // lewat get_preview. ---
  const PREFETCH_CONCURRENCY = 4;
  const fileSizes = useRef<Map<string, number>>(new Map());
  const prefetchAllImages = useCallback(
    (
      photos: PhotoEntry[],
      onProgress?: (done: number, total: number) => void,
      opts?: { priority: PhotoEntry[]; readyCount: number; onReady: () => void },
    ): Promise<void> => {
      const myGeneration = ++prefetchGeneration.current;
      const isTodo = (p: PhotoEntry) =>
        p.kind === "image" &&
        !previewCache.current.has(p.path) &&
        !failedPreviews.current.has(p.path);
      const bySize = (a: PhotoEntry, b: PhotoEntry) =>
        (fileSizes.current.get(b.path) ?? 0) -
        (fileSizes.current.get(a.path) ?? 0);
      const weightOf = (p: PhotoEntry) =>
        Math.max(1, fileSizes.current.get(p.path) ?? 1);

      // Mode cepat: N foto pertama di antrean dulu, sisanya terbesar dulu.
      const head = opts
        ? opts.priority.filter(isTodo).slice(0, opts.readyCount)
        : [];
      const headSet = new Set(head.map((p) => p.path));
      const rest = photos
        .filter((p) => isTodo(p) && !headSet.has(p.path))
        .sort(bySize);
      const targets = [...head, ...rest];

      const counted = opts ? head : targets;
      const unit = (p: PhotoEntry) => (opts ? 1 : weightOf(p));
      const totalW = counted.reduce((n, p) => n + unit(p), 0);
      let doneW = 0;
      let headLeft = head.length;
      let readyFired = false;
      const fireReady = () => {
        if (opts && !readyFired) {
          readyFired = true;
          opts.onReady();
        }
      };
      onProgress?.(0, totalW);
      if (headLeft === 0) fireReady();

      const total = targets.length;
      if (total === 0) return Promise.resolve();

      return new Promise((resolve) => {
        let cursor = 0;
        let settled = 0;
        let sinceBump = 0;
        // Setelah masuk sorting, render ulang dibatasi supaya kartu tidak patah.
        const bump = () => {
          if (!readyFired) forceCacheRerender();
          else if (++sinceBump % 10 === 0) forceCacheRerender();
        };
        const finishOne = (photo: PhotoEntry, idx: number) => {
          settled += 1;
          if (!opts || idx < head.length) {
            doneW += unit(photo);
            onProgress?.(doneW, totalW);
          }
          if (opts && idx < head.length) {
            headLeft -= 1;
            if (headLeft === 0) fireReady();
          }
          if (settled >= total) {
            forceCacheRerender();
            resolve();
          }
        };

        const runNext = (w: number) => {
          if (myGeneration !== prefetchGeneration.current) {
            resolve();
            return;
          }
          // Setelah masuk sorting: hanya satu pekerja latar yang lanjut.
          if (readyFired) return;
          if (cursor >= targets.length) return;
          // Jangan ganggu animasi kartu yang sedang berjalan.
          if (readyFired && exitInProgress.current) {
            window.setTimeout(() => runNext(w), 120);
            return;
          }
          const idx = cursor++;
          const photo = targets[idx];
          invoke<string>("get_preview", { path: photo.path, background: readyFired })
            .then((p) => convertFileSrc(p))
            .then((url) => {
              if (myGeneration !== prefetchGeneration.current) return;
              cacheSet(previewCache.current, photo.path, url, targets.length + 10);
              bump();
            })
            .catch((e) => {
              if (myGeneration !== prefetchGeneration.current) return;
              console.warn(`[PREFETCH-ALL] Gagal: ${photo.name}:`, e);
              failedPreviews.current.add(photo.path);
              bump();
            })
            .finally(() => {
              if (myGeneration !== prefetchGeneration.current) return;
              finishOne(photo, idx);
              window.setTimeout(() => runNext(w), readyFired ? BG_GAP_MS : 0);
            });
        };

        for (let i = 0; i < PREFETCH_CONCURRENCY; i++) runNext(i);
      });
    },
    [],
  );

  // --- Mulai proses: load semua foto dari folder sumber ---
  // Simpan sesi otomatis (jeda 600ms); hapus kalau tidak ada keputusan.
  useEffect(() => {
    if (!sourceFolder || !["sorting", "review", "export"].includes(stage))
      return;
    const timer = window.setTimeout(() => {
      if (selectedPhotos.length === 0 && history.current.length === 0) {
        invoke("clear_session", { key: sourceFolder }).catch(() => {});
        return;
      }
      const data = JSON.stringify({
        queue: queue.map((p) => p.path),
        selected: selectedPhotos.map((p) => p.path),
        renames,
        history: history.current.map((h) => ({
          type: h.type,
          path: h.photo.path,
        })),
      });
      invoke("save_session", { key: sourceFolder, data }).catch((e) =>
        console.warn("Gagal menyimpan sesi:", e),
      );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [stage, sourceFolder, queue, selectedPhotos, renames]);

  const startSorting = async () => {
    try {
      const listed = await invoke<PhotoEntry[]>("list_photos", {
        folder: sourceFolder,
      });
      // Urutkan dari file paling baru (tanggal diubah) ke paling lama.
      let photos = listed;
      try {
        const meta = await invoke<{ path: string; modified: number; size: number }[]>(
          "scan_media",
          { folder: sourceFolder },
        );
        fileSizes.current = new Map(meta.map((m) => [m.path, m.size]));
        const mod = new Map(meta.map((m) => [m.path, m.modified]));
        photos = [...listed].sort(
          (a, b) => (mod.get(b.path) ?? 0) - (mod.get(a.path) ?? 0),
        );
      } catch (e) {
        console.warn("Gagal mengurutkan berdasarkan tanggal:", e);
      }
      if (photos.length === 0) {
        pushToast("Tidak ada foto ditemukan di folder tersebut.");
        return;
      }
      origIdx.current = new Map(photos.map((p, i) => [p.path, i + 1]));
      holdRef.current = null;
      history.current = [];
      setCanUndo(false);
      setMediaFilter("all");
      let startQueue = photos;
      let startSelected: PhotoEntry[] = [];
      let startRenames: Record<string, string> = {};
      try {
        const raw = await invoke<string | null>("load_session", {
          key: sourceFolder,
        });
        if (raw) {
          const s = JSON.parse(raw);
          const map = new Map(photos.map((p) => [p.path, p]));
          const pick = (arr: string[]) =>
            (arr ?? []).map((x) => map.get(x)).filter(Boolean) as PhotoEntry[];
          const sel = pick(s.selected);
          const selSet = new Set(sel.map((p) => p.path));
          const q = pick(s.queue).filter((p) => !selSet.has(p.path));
          const qSet = new Set(q.map((p) => p.path));
          const rest = photos.filter(
            (p) => !selSet.has(p.path) && !qSet.has(p.path),
          );
          const hist: HistoryEntry[] = (s.history ?? [])
            .map((h: { type: "reject" | "select"; path: string }) => {
              const photo = map.get(h.path);
              return photo ? { type: h.type, photo } : null;
            })
            .filter(Boolean) as HistoryEntry[];
          if (sel.length > 0 || hist.length > 0) {
            const yes = await ask(
              `Ada sesi sebelumnya untuk folder ini: ${sel.length} terpilih, ${q.length + rest.length} tersisa. Lanjutkan?`,
              {
                title: "Lanjutkan sesi",
                kind: "info",
                okLabel: "Lanjutkan",
                cancelLabel: "Mulai dari awal",
              },
            );
            if (yes) {
              startQueue = [...q, ...rest];
              startSelected = sel;
              startRenames = s.renames ?? {};
              history.current = hist;
              setCanUndo(hist.length > 0);
            } else {
              await invoke("clear_session", { key: sourceFolder });
            }
          }
        }
      } catch (e) {
        console.warn("Gagal memulihkan sesi:", e);
      }
      setQueue(startQueue);
      setSelectedPhotos(startSelected);
      setRenames(startRenames);
      setTotalLoaded(photos.length);
      setSelectedCount(startSelected.length);
      setStage("preparing");
      setPrepareProgress({ done: 0, total: 0 });
      let gen = 0;
      await new Promise<void>((resolve) => {
        void prefetchAllImages(
          photos,
          (done, total) => setPrepareProgress({ done, total }),
          { priority: startQueue, readyCount: READY_COUNT, onReady: resolve },
        );
        gen = prefetchGeneration.current;
      });
      // Pengguna sudah reset/pindah folder saat menunggu: jangan masuk sorting.
      if (gen !== prefetchGeneration.current) return;
      // Thumbnail PDF/video untuk semua file (antre satu per satu).
      const docs = startQueue.filter(
        (p) => p.kind === "pdf" || p.kind === "video",
      );
      docs.forEach((p) => prefetchThumb(p.kind as "pdf" | "video", p.path));
      setStage("sorting");
    } catch (e) {
      pushToast(String(e), "error");
      setStage("setup");
    }
  };

  // --- Load preview untuk foto di posisi paling depan queue ---
  // PDF tidak lewat get_preview (backend sengaja menolaknya) — PdfViewer
  // merender PDF sendiri lewat pdfjs-dist + convertFileSrc.
  const visibleQueue = useMemo(
    () =>
      mediaFilter === "all"
        ? queue
        : queue.filter((p) => p.kind === mediaFilter),
    [queue, mediaFilter],
  );

  // Siapkan thumbnail PDF/video untuk beberapa kartu teratas lebih awal.
  useEffect(() => {
    if (stage !== "sorting") return;
    visibleQueue.slice(0, 4).forEach((p) => {
      if (p.kind === "pdf" || p.kind === "video") prefetchThumb(p.kind, p.path);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    stage,
    visibleQueue[0]?.path,
    visibleQueue[1]?.path,
    visibleQueue[2]?.path,
    visibleQueue[3]?.path,
  ]);

  // Kartu depan memakai file ASLI (tanpa kompresi); preview kecil hanya cadangan.
  const frontFull = useRef<Map<string, string>>(new Map());
  const fullFailed = useRef<Set<string>>(new Set());
  const [, bumpFull] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (stage !== "sorting") return;
    const cur = visibleQueue[0];
    if (!cur || cur.kind !== "image" || frontFull.current.has(cur.path)) return;
    let cancelled = false;
    invoke<string>("get_screen_image", { path: cur.path })
      .then((full) => {
        const url = convertFileSrc(full);
        const img = new Image();
        img.src = url;
        img
          .decode()
          .catch(() => {})
          .then(() => {
            frontFull.current.set(cur.path, url);
            decodeHold.current.set("f:" + cur.path, img);
            if (frontFull.current.size > 60) {
              const k = frontFull.current.keys().next().value;
              if (k !== undefined) frontFull.current.delete(k);
            }
            if (!cancelled) bumpFull();
          });
      })
      .catch((e) => {
        console.warn("Gagal memuat file asli:", e);
        fullFailed.current.add(cur.path);
        if (!cancelled) bumpFull();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, visibleQueue[0]?.path]);

  // reset petunjuk gulir: muncul lagi setiap kartu depan berganti (undo / putaran 2)
  useEffect(() => {
    setScrolledPath(null);
  }, [visibleQueue[0]?.path]);

  // Jendela decode bergulir: 5 kartu berikutnya sudah di-decode di memori.
  const decodeHold = useRef<Map<string, HTMLImageElement>>(new Map());
  useEffect(() => {
    if (stage !== "sorting") return;
    const win = visibleQueue.slice(0, DECODE_PREVIEW_WINDOW);
    const keep = new Set<string>();
    win.forEach((p, i) => {
      if (p.kind !== "image") return;
      const hold = (key: string, url: string | undefined) => {
        if (!url) return;
        keep.add(key);
        if (decodeHold.current.has(key)) return;
        const img = new Image();
        img.src = url;
        decodeHold.current.set(key, img);
        img.decode().catch(() => {});
      };
      hold("p:" + p.path, previewCache.current.get(p.path));
      if (i < DECODE_FULL_WINDOW)
        hold("f:" + p.path, frontFull.current.get(p.path));
      // prefetch file asli untuk 2 kartu berikutnya
      if (i < DECODE_FULL_WINDOW && !frontFull.current.has(p.path)) {
        invoke<string>("get_screen_image", { path: p.path })
          .then((full) => {
            const url = convertFileSrc(full);
            const im = new Image();
            im.src = url;
            im.decode()
              .catch(() => {})
              .then(() => {
                frontFull.current.set(p.path, url);
                decodeHold.current.set("f:" + p.path, im);
                bumpFull();
              });
          })
          .catch(() => {
            fullFailed.current.add(p.path);
            bumpFull();
          });
      }
    });
    history.current.slice(-UNDO_DECODE_WINDOW).forEach((h) => {
      const p = h.photo;
      if (p.kind !== "image") return;
      const key = "f:" + p.path;
      keep.add(key);
      if (decodeHold.current.has(key)) return;
      const url = frontFull.current.get(p.path);
      const hold = (u: string) => {
        const im = new Image();
        im.src = u;
        decodeHold.current.set(key, im);
        im.decode().catch(() => {});
      };
      if (url) {
        hold(url);
      } else {
        invoke<string>("get_screen_image", { path: p.path })
          .then((full) => {
            const u = convertFileSrc(full);
            frontFull.current.set(p.path, u);
            hold(u);
            bumpFull();
          })
          .catch(() => {});
      }
    });
    for (const k of Array.from(decodeHold.current.keys())) {
      if (!keep.has(k)) decodeHold.current.delete(k);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, visibleQueue[0]?.path, visibleQueue.length]);

  const isReadyP = (p: { path: string }) =>
    previewCache.current.has(p.path) || failedPreviews.current.has(p.path);

  isLockedRef.current = () => {
    const nx = visibleQueue[2];
    if (nx && nx.kind === "image" && !batchOk.current.has(nx.path)) return true;
    const fr = visibleQueue[0];
    return (
      !!fr &&
      fr.kind === "image" &&
      !frontFull.current.has(fr.path) &&
      !fullFailed.current.has(fr.path)
    );
  };

  // Setujui batch berikutnya hanya kalau SEMUA fotonya sudah selesai diproses.
  tryApproveRef.current = () => {
    if (batchOk.current.size === 0) {
      queue.slice(0, READY_COUNT).forEach((p) => batchOk.current.add(p.path));
    }
    const pending = visibleQueue
      .slice(1)
      .filter((p) => p.kind === "image" && !batchOk.current.has(p.path))
      .slice(0, BATCH_SIZE);
    if (pending.length === 0) return;
    if (pending.every(isReadyP)) {
      pending.forEach((p) => batchOk.current.add(p.path));
      forceCacheRerender();
    }
  };

  useEffect(() => {
    if (stage === "setup" || stage === "preparing") batchOk.current.clear();
  }, [stage]);

  const holdFrontPath = visibleQueue[0]?.path;
  useEffect(() => {
    if (stage !== "sorting") return;
    const id = window.setInterval(() => {
      tryApproveRef.current();
      const h = holdRef.current;
      if (!h) {
        if (!isLockedRef.current()) dismissWaiting();
        return;
      }
      if (holdFrontPath !== h.path) {
        holdRef.current = null;
        return;
      }
      if (isLockedRef.current()) return;
      if (!h.notified) {
        h.notified = true;
        nudgeN.current = 0;
        dismissToast("batch-press");
        forceCacheRerender();
        pushToast(
          `Foto ${h.from} sampai ${h.to} siap. Kamu masih di foto ${h.at}, silakan lanjut.`, "success", "batch-start", 2500, { title: "Batch siap" },
        );
      }
      if (!h.readyAt) h.readyAt = performance.now();
      if (performance.now() - h.readyAt > 600) {
        holdRef.current = null;
        nudgeN.current = 0;
        // Kembalikan fokus keyboard ke jendela (notif/tombol yang hilang bisa merebutnya).
        (document.activeElement as HTMLElement | null)?.blur();
        document.body.tabIndex = -1;
        document.body.focus({ preventScroll: true });
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [stage, pushToast, holdFrontPath]);

  // Notif proses: otomatis muncul saat tiba di posisi kunci (foto 19) dan batch belum selesai.
  const procPath = visibleQueue[0]?.path;
  useEffect(() => {
    if (stage !== "sorting") return;
    const id = window.setInterval(() => {
      const nx = visibleQueue[2];
      const atEdge = !!nx && nx.kind === "image" && !batchOk.current.has(nx.path);
      if (!atEdge) return;
      const from = origIdx.current.get(nx.path) ?? 0;
      if (!from) return;
      const to = Math.min(from + BATCH_SIZE - 1, totalLoaded);
      if (batchToastKey.current === from) return;
      batchToastKey.current = from;
      pushToast(
        `Foto ${from} sampai ${to} sedang diproses.`,
        "wait",
        "batch-start",
        20000,
        { title: "Menyiapkan batch berikutnya", progress: 0 },
      );
    }, 200);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, procPath, totalLoaded, pushToast]);

  // Batch: siapkan BATCH_SIZE foto berikutnya saat foto siap di depan menipis.
  const winInflight = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (stage !== "sorting") return;
    let cancelled = false;
    const gen = prefetchGeneration.current;
    const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    const isReady = (p: PhotoEntry) =>
      p.kind !== "image" ||
      previewCache.current.has(p.path) ||
      failedPreviews.current.has(p.path);
    const nx0 = visibleQueue[2];
    if (!nx0 || nx0.kind !== "image" || batchOk.current.has(nx0.path)) return;
    const first = 2;
    const bFrom = origIdx.current.get(nx0.path) ?? 0;
    const showBatchToast = () => {
    if (!isLockedRef.current()) return;
    if (false && bFrom && batchToastKey.current !== bFrom) {
      batchToastKey.current = bFrom;
      pushToast(`Foto ${bFrom} sampai ${Math.min(bFrom + BATCH_SIZE - 1, totalLoaded)} sedang diproses.`, "wait", "batch-start", 20000, { title: "Menyiapkan batch berikutnya", progress: 0 });
    }
    };
    const list = visibleQueue
      .slice(first)
      .filter((p) => p.kind === "image" && !batchOk.current.has(p.path))
      .slice(0, BATCH_SIZE)
      .filter((p) => !isReady(p) && !winInflight.current.has(p.path));
    // Penuh tenaga hanya kalau user sudah tertahan; selain itu pelan dan mengalah ke animasi.
    const urgentNow = () => !!holdRef.current || isLockedRef.current();
    let cursor = 0;
    let doneN = 0;
    const worker = async () => {
      while (!cancelled && gen === prefetchGeneration.current) {
        if (cursor >= list.length) return;
        const p = list[cursor++];
        while (!urgentNow() && exitInProgress.current && !cancelled) await sleep(80);
        if (cancelled) return;
        winInflight.current.add(p.path);
        try {
          const f = await invoke<string>("get_preview", {
            path: p.path,
            background: !urgentNow(),
          });
          cacheSet(previewCache.current, p.path, convertFileSrc(f), 600);
        } catch {
          failedPreviews.current.add(p.path);
        } finally {
          winInflight.current.delete(p.path);
        }
        doneN += 1;
        if (doneN % 4 === 0 || cursor >= list.length) forceCacheRerender();
        if (bFrom && doneN < list.length && doneN % 2 === 0 && isLockedRef.current()) {
          pushToast(
            `Foto ${bFrom} sampai ${Math.min(bFrom + BATCH_SIZE - 1, totalLoaded)} sedang diproses (${doneN}/${list.length}).`,
            "wait",
            "batch-start",
            20000,
            { title: "Menyiapkan batch berikutnya", progress: doneN / list.length },
          );
        }
        if (!urgentNow()) await sleep(60);
      }
    };
    const startTimer = window.setTimeout(() => {
      showBatchToast();
      for (let i = 0; i < 2; i++) void worker();
    }, 450);
    return () => window.clearTimeout(startTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, visibleQueue[0]?.path, visibleQueue.length]);

  // Pemanasan GPU: ghost tak terlihat sekali saat sorting dimulai.
  const warmed = useRef(false);
  useEffect(() => {
    if (stage !== "sorting" || warmed.current) return;
    const id = window.setTimeout(() => {
      const box = cardRef.current?.parentElement;
      if (!box) return;
      warmed.current = true;
      (["left", "right"] as const).forEach((d) => {
        const g = document.createElement("div");
        g.className = `preview-card exit-${d} is-ghost`;
        g.style.cssText = "opacity:0.01;pointer-events:none;inset:3%;";
        g.innerHTML =
          '<div class="preview-photo-inner" style="aspect-ratio:1"></div>';
        box.appendChild(g);
        window.setTimeout(() => g.remove(), 500);
      });
    }, 300);
    return () => window.clearTimeout(id);
  }, [stage]);

  // Ukuran kartu depan, dipakai untuk menyamakan ukuran kartu belakang.
  const [frontBox, setFrontBox] = useState<{ w: number; h: number } | null>(
    null,
  );
  useEffect(() => {
    if (stage !== "sorting" || visibleQueue.length === 0) return;
    let ro: ResizeObserver | null = null;
    let raf = 0;
    const attach = () => {
      const el = cardRef.current?.querySelector(".preview-photo-inner")
        ?.parentElement as HTMLElement | null;
      if (!el) {
        raf = requestAnimationFrame(attach);
        return;
      }
      const upd = () =>
        setFrontBox((prev) =>
          prev &&
          Math.abs(prev.w - el.offsetWidth) < 1 &&
          Math.abs(prev.h - el.offsetHeight) < 1
            ? prev
            : { w: el.offsetWidth, h: el.offsetHeight },
        );
      ro = new ResizeObserver(upd);
      ro.observe(el);
      upd();
    };
    attach();
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, visibleQueue[0]?.path, visibleQueue.length > 0]);

  useEffect(() => {
    if (stage !== "sorting" || visibleQueue.length === 0) {
      setPreviewSrc("");
      return;
    }
    // SENGAJA tidak reset/mengubah currentAspectRatio di sini. Nilainya
    // dibiarkan "menggantung" dari foto SEBELUMNYA (ukuran container lama),
    // supaya saat <img> current yang baru selesai load dan memanggil
    // setCurrentAspectRatio(rasioFinal), CSS transition di
    // .preview-photo-frame meng-interpolasi dari ukuran lama -> ukuran
    // final secara animatif (container "menyesuaikan", bukan snap
    // instan). Ini yang menghasilkan efek: card tetap di ukuran lama
    // sesaat, lalu smooth membesar/mengecil mengikuti rasio foto baru.
    const current = visibleQueue[0];

    if (current.kind === "pdf" || current.kind === "video") {
      setPreviewSrc("");
      setLoadingPreview(false);
      return;
    }

    const cached = previewCache.current.get(current.path);
    if (cached) {
      setPreviewSrc(cached);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    invoke<string>("get_preview", { path: current.path, isPrefetch: false }).then((p) => convertFileSrc(p))
      .then((dataUrl) => {
        if (!cancelled) {
          cacheSet(previewCache.current, current.path, dataUrl);
          setPreviewSrc(dataUrl);
        }
      })
      .catch((e) => {
        if (!cancelled) pushToast(String(e), "error");
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    // prefetch bukan cuma 2 frame ke depan, tapi sejauh STACK_DEPTH — supaya
    // skip cepat berkali-kali tidak membuat kartu belakang kehabisan
    // thumbnail yang belum sempat di-prefetch.
    visibleQueue.slice(1, STACK_DEPTH + 1).forEach((p) => {
      if (
        p.kind !== "pdf" &&
        p.kind !== "video" &&
        !previewCache.current.has(p.path) &&
        !failedPreviews.current.has(p.path)
      ) {
        invoke<string>("get_preview", { path: p.path, isPrefetch: true }).then((p) => convertFileSrc(p))
          .then((dataUrl) => {
            cacheSet(previewCache.current, p.path, dataUrl);
            forceCacheRerender();
          })
          .catch((e) => {
            console.warn(`[DIAG] Prefetch GAGAL: ${p.name}:`, e);
            failedPreviews.current.add(p.path);
            // Bump re-render supaya kartu belakang keluar dari state
            // spinner dan pindah ke error-state, bukan terjebak loading
            // selamanya (previewCache ref tidak memicu re-render sendiri).
            forceCacheRerender();
          });
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visibleQueue[0]?.path,
    visibleQueue[1]?.path,
    visibleQueue[2]?.path,
    visibleQueue[3]?.path,
    visibleQueue.length,
    stage,
    pushToast,
  ]);

  const recordHistory = useCallback((entry: HistoryEntry) => {
    history.current = [...history.current, entry].slice(-HISTORY_LIMIT);
    setCanUndo(true);
  }, []);

  // --- Reject: foto pindah ke belakang queue ---
  const handleReject = useCallback(
    (photo: PhotoEntry) => {
      setQueue((prev) => [...prev.filter((p) => p.path !== photo.path), photo]);
      recordHistory({ type: "reject", photo });
    },
    [recordHistory],
  );

  // --- Select: foto di-move ke destFolder, keluar dari queue ---
  const startUndoAnim = useCallback(
    (photo: PhotoEntry, kind: "from-tray" | "from-back") => {
      let x: number | undefined;
      let y: number | undefined;
      if (kind === "from-tray") {
        // Tanpa kartu/tray di layar (mis. dari halaman review): tanpa animasi.
        if (!cardRef.current || !trayRef.current) return;
        const card = cardRef.current;
        const c = card.getBoundingClientRect();
        const tr = trayRef.current.getBoundingClientRect();
        const S = 0.3;
        const cx = c.left + c.width / 2;
        const cy = c.top + c.height / 2;
        // Kebalikan perhitungan exit kanan (transform-origin kartu 80% 80%).
        x = tr.left + tr.width / 2 - cx - 0.3 * card.offsetWidth * (1 - S);
        y = tr.top + tr.height / 2 - cy - 0.3 * card.offsetHeight * (1 - S);
        setTrayBump(true);
        window.setTimeout(() => setTrayBump(false), 260);
      }
      const nowU = performance.now();
      undoStreak.current =
        nowU - lastUndoAt.current < 450 ? undoStreak.current + 1 : 0;
      lastUndoAt.current = nowU;
      const baseMs = kind === "from-tray" ? UNDO_TRAY_MS : UNDO_BACK_MS;
      const held = undoHeld.current;
      const ms = held
        ? UNDO_HELD_MS
        : Math.max(
            180,
            Math.round(baseMs * Math.pow(0.82, undoStreak.current)),
          );
      setUndoAnim({ path: photo.path, kind, x, y, ms });
      // Kunci swipe selama kartu masih "masuk".
      exitInProgress.current = true;
      window.setTimeout(
        () => {
          exitInProgress.current = false;
        },
        held ? UNDO_HELD_GATE_MS : UNDO_TAP_GATE_MS,
      );
    },
    [],
  );

  const handleSelect = useCallback(
    (photo: PhotoEntry) => {
      // Hanya menandai; file BARU dipindah saat "Simpan" di halaman review.
      setSelectedCount((c) => c + 1);
      setQueue((prev) => prev.filter((p) => p.path !== photo.path));
      setSelectedPhotos((prev) => [
        photo,
        ...prev.filter((p) => p.path !== photo.path),
      ]);
      recordHistory({ type: "select", photo });
      // Denyut tray saat kartu mendarat, bukan saat keputusan dicatat.
      window.setTimeout(() => {
        setTrayBump(true);
        window.setTimeout(() => setTrayBump(false), 260);
      }, 300);
    },
    [recordHistory],
  );

  // --- Undo keputusan terakhir (reject: urutan; select: batal tandai) ---
  const handleUndo = useCallback(() => {
    // Mode "queue": cari lewati terakhir yang fotonya masih di antrean.
    let at = history.current.length - 1;
    if (undoModeRef.current === "queue") {
      const sel = new Set(selectedPhotosRef.current.map((p) => p.path));
      while (
        at >= 0 &&
        !(
          history.current[at].type === "reject" &&
          !sel.has(history.current[at].photo.path)
        )
      )
        at--;
    }
    const last = history.current[at];
    if (!last) {
      if (
        undoModeRef.current === "queue" &&
        history.current.length > 0 &&
        !isProcessing &&
        !exitDir
      ) {
        pushToast(
          "Mode batal hanya mengembalikan foto yang dilewati, belum ada yang bisa dibatalkan.",
          "info",
          "undo-queue-empty",
          2500,
        );
      }
      return;
    }
    if (isProcessing || exitDir) return;
    if (exitInProgress.current) return;
    // Buang tekanan burst yang masih menunggu supaya tidak menambah
    // keputusan baru setelah undo.
    pendingDirs.current = [];
    // Undo beruntun: kartu depan yang masih bergerak diterbangkan sebagai ghost,
    // supaya animasinya tidak terpotong oleh kartu undo berikutnya.
    if (performance.now() - lastUndoAt.current < 450) {
      const card = cardRef.current;
      const box = card?.parentElement;
      if (card && box) {
        flyGhost(card, box, {
          dir: "undo",
          ms: 260,
          fast: false,
          zIndex: STACK_DEPTH + 2,
        });
      }
    }
    history.current = history.current.filter((_, i) => i !== at);
    setCanUndo(history.current.length > 0);
    setUndoFlash(true);
    window.setTimeout(() => setUndoFlash(false), 320);

    startUndoAnim(
      last.photo,
      last.type === "select" ? "from-tray" : "from-back",
    );
    if (last.type === "select") {
      setSelectedCount((c) => Math.max(0, c - 1));
      setSelectedPhotos((prev) =>
        prev.filter((p) => p.path !== last.photo.path),
      );
    }
    setQueue((prev) => [
      last.photo,
      ...prev.filter((p) => p.path !== last.photo.path),
    ]);
  }, [isProcessing, exitDir, startUndoAnim, pushToast]);

  useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (e.key === "Backspace" || e.key === "z" || e.key === "Z")
        undoHeld.current = false;
    };
    window.addEventListener("keyup", up);
    return () => window.removeEventListener("keyup", up);
  }, []);

  // --- Keluarkan foto dari terpilih: kembali ke depan antrian ---
  const handleRemoveSelected = useCallback(
    (photo: PhotoEntry) => {
      if (isProcessing) return;
      startUndoAnim(photo, "from-tray");
      setSelectedCount((c) => Math.max(0, c - 1));
      setSelectedPhotos((prev) => prev.filter((p) => p.path !== photo.path));
      setQueue((prev) => [photo, ...prev.filter((p) => p.path !== photo.path)]);
      history.current = history.current.filter(
        (h) => !(h.type === "select" && h.photo.path === photo.path),
      );
      setCanUndo(history.current.length > 0);
      if (viewingPhoto?.path === photo.path) setViewingPhoto(null);
    },
    [isProcessing, viewingPhoto, startUndoAnim],
  );
  // --- Fullscreen / immersive mode: hides the surrounding chrome and lets
  // the print fill the window. Also asks the OS window to go fullscreen
  // where that API is available; falls back to the in-app layout only. ---
  const toggleImmersive = useCallback(() => {
    setImmersive((prev) => {
      const next = !prev;
      getCurrentWindow()
        .setFullscreen(next)
        .catch(() => {
          /* windowed platforms / denied permission: layout still adapts */
        });
      return next;
    });
  }, []);

  useEffect(() => {
    if (stage !== "sorting" && immersive) {
      setImmersive(false);
      getCurrentWindow()
        .setFullscreen(false)
        .catch(() => {});
    }
  }, [stage, immersive]);

  // --- Close the selected-photos dropdown on an outside click or Escape;
  // Escape closes the lightbox first if it's open. ---
  useEffect(() => {
    if (!trayOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (
        trayRef.current &&
        !trayRef.current.contains(e.target as Node) &&
        !viewingPhoto
      ) {
        setTrayOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (viewingPhoto) {
          setViewingPhoto(null);
        } else {
          setTrayOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [trayOpen, viewingPhoto]);

  // Ref jembatan supaya triggerExit bisa panggil handleExitAnimationEnd
  // walau fungsi itu baru didefinisikan setelah triggerExit di bawah ini.
  const handleExitAnimationEndRef = useRef<() => void>(() => {});

  // --- Kick off the direction-specific exit animation for the top print.
  // startX/startRot let a released drag continue smoothly into the
  // animation instead of jumping back to center first; keyboard/button
  // triggers just start from 0 (center). ---
  // Eksekutor sesungguhnya — memulai animasi exit untuk SATU kartu.
  // Tidak melakukan guard apa pun sendiri (pemanggil bertanggung jawab
  // memastikan aman memanggil ini) — dipisah dari triggerExit supaya
  // hold-loop (step berikutnya) bisa memanggilnya langsung tanpa
  // mengulang guard keyboard yang tidak relevan untuknya.
  const runExit = useCallback(
    (
      direction: "left" | "right",
      durationMs?: number,
    ) => {
      exitInProgress.current = true;
      exitActive.current = true;
      setUndoAnim(null);
      // Foto lewat keyboard (tekan tunggal / burst): kartu terbang sebagai
      // ghost, keputusan langsung dicatat, kartu berikutnya langsung naik.
      if (
        burstCommitRef.current(
          direction,
          durationMs ?? NORMAL_EXIT_MS[direction],
          !!durationMs,
        )
      ) {
        exitActive.current = false;
        return;
      }
      const token = ++exitToken.current;
      if (durationMs && cardRef.current) {
        const st = cardRef.current.style;
        st.setProperty("--burst-ms", `${durationMs}ms`);
        st.setProperty(
          "--burst-fade",
          `${Math.max(30, Math.round(durationMs / 3))}ms`,
        );
        st.setProperty(
          "--burst-fade-delay",
          `${Math.round(durationMs * 0.66)}ms`,
        );
      }
      // Arahkan kartu ke tengah tray "Terpilih" (kartu & tray diukur sekarang).
      if (direction === "right" && cardRef.current && trayRef.current) {
        const card = cardRef.current;
        const c = card.getBoundingClientRect();
        const tr = trayRef.current.getBoundingClientRect();
        const FINAL_S = 0.3;
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        // Pusat kartu tanpa translasi drag; transform-origin kartu 80% 80%.
        const cx = c.left + c.width / 2;
        const cy = c.top + c.height / 2;
        const x = tr.left + tr.width / 2 - cx - 0.3 * w * (1 - FINAL_S);
        const y = tr.top + tr.height / 2 - cy - 0.3 * h * (1 - FINAL_S);
        card.style.setProperty("--exit-x", `${x}px`);
        card.style.setProperty("--exit-y", `${y}px`);
      }
      setExitDir(direction);
      const failsafeMs = (durationMs ?? NORMAL_EXIT_MS[direction]) + 280;
      // Failsafe: if the CSS animationend event never fires for any reason
      // (heavy main-thread work, a video that failed to load, etc.), force
      // the exit to complete anyway so the buttons never stay stuck disabled.
      window.setTimeout(() => {
        // Hanya tutup exit INI, dan hanya kalau belum ditutup animationend.
        if (exitToken.current !== token || !exitActive.current) return;
        handleExitAnimationEndRef.current();
      }, failsafeMs);
    },
    [],
  );

  // Gerbang publik dipanggil dari drag/keyboard (single press / spam).
  // GUARD PERSIS SAMA seperti implementasi sebelumnya — tidak ada
  // perubahan urutan/logic pengecekan sama sekali, hanya dipindah ke
  // sini karena eksekusi animasinya sekarang di runExit.
  const triggerExit = useCallback(
    (direction: "left" | "right", fast = false) => {
      // loadingPreview: jangan biarkan user swipe kartu yang gambarnya
      // sendiri belum selesai dimuat (baik via tombol maupun keyboard) —
      // mencegah kebingungan "kartu hilang" karena foto belum sempat
      // tampil sebelum di-skip/pilih.
      // exitInProgress.current: guard SINKRON, dicek PALING AWAL sebelum
      // guard lain — mencegah trigger kedua yang datang sangat cepat
      // (spam keyboard/drag) lolos sebelum React sempat re-render exitDir.
      if (
        exitInProgress.current ||
        queue.length === 0 ||
        isProcessing ||
        exitDir ||
        loadingPreview
      )
        return;
      // Ujung batch / foto belum siap: tekanan dibuang.
      if (isLockedRef.current()) return;
      if (holdRef.current) return;
      if (fast) {
        burstRef.current = true;
        setBurst(true);
      }
      if (burstTimer.current) window.clearTimeout(burstTimer.current);
      burstTimer.current = window.setTimeout(() => {
        burstRef.current = false;
        setBurst(false);
      }, BURST_IDLE_MS);
      let ms: number | undefined;
      if (fast) {
        burstStreak.current += 1;
        ms = burstExitMs(burstStreak.current);
      } else {
        burstStreak.current = 0;
      }
      runExit(direction, ms);
    },
    [queue.length, isProcessing, exitDir, loadingPreview, runExit, visibleQueue],
  );

  // --- Called once the CSS exit animation finishes: commit the real
  // state change (requeue or select-and-move) and reset for the next card. ---
  const handleExitAnimationEnd = useCallback(() => {
    if (!exitActive.current) return; // bukan exit yang sedang berjalan
    exitActive.current = false;
    const finishedDirection = exitDir;
    const photo = visibleQueue[0];
    setExitDir(null);
    if (!photo) return;
    if (finishedDirection === "left") {
      handleReject(photo);
    } else if (finishedDirection === "right") {
      handleSelect(photo);
    }
    // JANGAN lepas exitInProgress di sini. Begitu kartu lama selesai
    // keluar, kartu BARU langsung mulai animasi "masuk" (card-pop-in,
    // lihat App.css) selama CARD_POP_IN_MS. Gerbang baru dibuka setelah
    // animasi masuk itu juga selesai, supaya swipe berikutnya tidak bisa
    // memotong kartu yang masih dalam proses "muncul".
    window.setTimeout(
      () => {
        exitInProgress.current = false;
        drainRef.current();
      },
      burstRef.current
        ? Math.max(6, BURST_GATE_MS - burstStreak.current * 2)
        : CARD_POP_IN_MS,
    );
  }, [exitDir, visibleQueue, handleReject, handleSelect]);

  useEffect(() => {
    handleExitAnimationEndRef.current = handleExitAnimationEnd;
  }, [handleExitAnimationEnd]);

  useEffect(() => {
    burstCommitRef.current = (dir, ms, fast) => {
      const card = cardRef.current;
      const box = card?.parentElement;
      const photo = visibleQueue[0];
      if (!card || !box || !photo) return false;

      const gap = Math.max(70, Math.round(ms));
      if (fast) box.style.setProperty("--burst-rise", `${gap}ms`);
      else box.style.removeProperty("--burst-rise");
      flyGhost(card, box, {
        dir,
        ms,
        fast,
        zIndex: STACK_DEPTH + 2,
        trayEl: trayRef.current,
      });

      // Catat keputusan sekarang; kartu berikutnya langsung naik.
      if (dir === "left") handleReject(photo);
      else handleSelect(photo);

      const release = () => {
        exitInProgress.current = false;
        drainRef.current();
      };
      if (fast) {
        window.setTimeout(release, gap);
      } else {
        window.setTimeout(release, 120);
      }
      return true;
    };
  });

  // Eksekusi tekanan yang ditampung selama burst (selalu memakai closure terbaru).
  useEffect(() => {
    drainRef.current = () => {
      if (drainTimer.current !== null) {
        window.clearTimeout(drainTimer.current);
        drainTimer.current = null;
      }
      if (pendingDirs.current.length === 0) return;
      if (
        stage !== "sorting" ||
        visibleQueue.length === 0 ||
        zoomPhoto ||
        fullViewPhoto
      ) {
        pendingDirs.current = [];
        return;
      }
      if (exitInProgress.current) return;
      triggerExit(pendingDirs.current[0], true);
      if (exitInProgress.current) {
        pendingDirs.current.shift();
        drainTries.current = 0;
      } else if (++drainTries.current > 20) {
        pendingDirs.current = [];
        drainTries.current = 0;
      } else {
        // Masih terblokir (mis. preview memuat): coba lagi sebentar.
        drainTimer.current = window.setTimeout(() => drainRef.current(), 30);
      }
    };
  });

  // Satu pintu untuk ← / →: langsung jalan, atau ditampung kalau kartu masih bergerak.
  const pressDir = useCallback(
    (dir: "left" | "right", repeat: boolean) => {
      const now = performance.now();
      if (inspectRef.current) return;
      const last = dir === "left" ? lastLeftAt : lastRightAt;
      // Tahan tombol tidak mengulang; tap cepat tetap animasi penuh.
      const locked = isLockedRef.current();
      const front0 = visibleQueue[0];
      const nx = visibleQueue[2];
      const edge = !!nx && nx.kind === "image" && !batchOk.current.has(nx.path);
      let h = holdRef.current;
      if (h && (!front0 || front0.path !== h.path)) {
        holdRef.current = null;
        h = null;
      }
      if (!h && edge && front0) {
        const at = origIdx.current.get(front0.path) ?? 0;
        h = holdRef.current = {
          path: front0.path,
          at,
          from: at + 2,
          to: Math.min(at + 1 + BATCH_SIZE, totalLoaded),
          notified: false,
          toastAt: now,
        };
        pushToast(`Foto ${h.from} sampai ${h.to} sedang disiapkan. Posisimu aman di foto ${h.at}.`, "wait", "batch-start", 20000, { title: "Menyiapkan batch berikutnya" });
      }
      if (h) {
        lastPressAt.current = now;
        nudgeN.current += 1;
        if (locked && now - h.toastAt > 250 && nudgeN.current <= 5) {
          h.toastAt = now;
          pushToast(`Foto ${h.from} sampai ${h.to} sedang disiapkan. Posisimu aman di foto ${h.at}.`, "wait", "batch-start", 20000, { title: "Menyiapkan batch berikutnya" });
        }
        return;
      }
      if (locked) return;
      if (repeat) return;
      last.current = now;
      if (exitInProgress.current) return;
      triggerExit(dir, false);
    },
    [triggerExit, visibleQueue, pushToast, shakeToast, queue.length, totalLoaded],
  );

  useEffect(() => {
    if (!burst) burstStreak.current = 0;
  }, [burst]);

  // Tombol ditahan lalu dilepas: buang sisa antrean supaya berhenti tepat.
  useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        heldRepeat.current
      ) {
        heldRepeat.current = false;
        pendingDirs.current = [];
      }
    };
    window.addEventListener("keyup", up);
    return () => window.removeEventListener("keyup", up);
  }, []);

  // --- Keyboard listener ---
  useEffect(() => {
    if (stage !== "sorting") return;

    const handler = (e: KeyboardEvent) => {
      const cmdOrCtrl = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const isTypingTarget =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isTypingTarget) return;
      // Viewer PDF/video penuh terbuka: shortcut sorting dimatikan, Esc menutup.
      if (fullViewPhoto) {
        if (e.key === "Escape") {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          setFullViewPhoto(null);
        }
        return;
      }
      if (zoomPhoto) return;
      if (inspectRef.current) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        pressDir("left", e.repeat);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        pressDir("right", e.repeat);
      } else if (e.key === "ArrowDown" && cmdOrCtrl) {
        e.preventDefault();
        if (!compareMode && visibleQueue[0] && exitDir === null) {
          setReferencePhoto(visibleQueue[0]);
          setCompareMode(true);
        }
      } else if (e.key === "ArrowUp" && cmdOrCtrl) {
        e.preventDefault();
        if (compareMode) {
          setCompareMode(false);
          setReferencePhoto(null);
          setReferenceBoxOpen(false);
        }
      } else if ((e.key === "z" || e.key === "Z") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        undoHeld.current = e.repeat;
        handleUndo();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        undoHeld.current = e.repeat;
        handleUndo();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleImmersive();
      } else if (e.key === "Escape" && infoOpen) {
        e.preventDefault();
        setInfoOpen(false);
      } else if ((e.key === "i" || e.key === "I") && !cmdOrCtrl) {
        e.preventDefault();
        setInfoOpen((v) => !v);
      } else if (e.key === "Escape" && immersive) {
        e.preventDefault();
        toggleImmersive();
      } else if (e.key === "Escape" && shortcutsOpen) {
        e.preventDefault();
        setShortcutsOpen(false);
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    stage,
    triggerExit,
    pressDir,
    handleUndo,
    toggleImmersive,
    immersive,
    compareMode,
    visibleQueue,
    exitDir,
    shortcutsOpen,
    infoOpen,
    zoomPhoto,
    fullViewPhoto,
  ]);

  const finishSorting = () => {
    if (selectedPhotos.length > 0) {
      setReviewIndex(0);
      setStage("review");
    } else {
      setStage("done");
    }
  };

  // --- Simpan: pindahkan semua foto terpilih ke folder tujuan ---
  const exportFiles = async () => {
    if (isProcessing || selectedPhotos.length === 0 || !destFolder) return;
    if (!reviewReady) {
      pushToast("ACC semua foto dulu sebelum ekspor.");
      return;
    }
    const n = reviewAll.length;
    const msg =
      exportMode === "zip"
        ? `Kemas ${n} file menjadi ZIP di:\n${destFolder}\n\nSetelah ZIP jadi, file asli dihapus dari folder sumber. Kamu masih bisa mengembalikannya lewat "Kembalikan ekspor".`
        : `Pindahkan ${n} file ke:\n${destFolder}\n\nFile asli dipindah dari folder sumber. Kamu masih bisa mengembalikannya lewat "Kembalikan ekspor".`;
    const yes = await ask(msg, {
      title: "Konfirmasi ekspor",
      kind: "warning",
      okLabel: "Ekspor",
      cancelLabel: "Batal",
    });
    if (!yes) return;
    setIsProcessing(true);
    try {
      const items = reviewAll.map((p) => {
        const r = renames[p.path];
        const base = r === undefined ? "" : cleanBase(r);
        return {
          path: p.path,
          name: base ? base + splitName(p.name).ext : p.name,
        };
      });
      const res = await invoke<{
        output: string;
        ok: number;
        failed: string[];
      }>("export_files", {
        items,
        destFolder,
        newFolder: null,
        mode: exportMode,
        zipName: exportMode === "zip" ? cleanBase(exportZipName) || null : null,
      });
      if (res.failed.length > 0) {
        console.warn("Export gagal sebagian:", res.failed);
        pushToast(`${res.failed.length} file gagal diekspor.`);
      }
      if (res.ok > 0) {
        setExportOutput(res.output);
        invoke("clear_session", { key: sourceFolder }).catch(() => {});
        history.current = [];
        setCanUndo(false);
        setStage("done");
      }
    } catch (e) {
      pushToast(String(e), "error");
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Antrean review: ← ke belakang, → ACC, ↓ keluarkan dari terpilih ---
  const reviewAll = useMemo(() => {
    const byPath = new Map(selectedPhotos.map((p) => [p.path, p]));
    const ordered = reviewOrder
      .map((x) => byPath.get(x))
      .filter(Boolean) as PhotoEntry[];
    const inOrder = new Set(ordered.map((p) => p.path));
    const rest = [...selectedPhotos]
      .reverse()
      .filter((p) => !inOrder.has(p.path));
    return [...ordered, ...rest];
  }, [selectedPhotos, reviewOrder]);
  const reviewPending = useMemo(
    () => reviewAll.filter((p) => !approved.includes(p.path)),
    [reviewAll, approved],
  );
  const [reviewIdx, setReviewIdx] = useState(0);
  const ridx = Math.min(reviewIdx, Math.max(0, reviewPending.length - 1));

  const prevStage = useRef(stage);
  useEffect(() => {
    if (stage === "review" && prevStage.current === "sorting") {
      setReviewOrder([...selectedPhotos].reverse().map((p) => p.path));
      setApproved([]);
      setReviewIdx(0);
      reviewHist.current = [];
      setReviewUndoCount(0);
    }
    prevStage.current = stage;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  type ReviewAct =
    | { type: "back"; prevOrder: string[] }
    | { type: "accept"; path: string }
    | { type: "eject"; photo: PhotoEntry; prevOrder: string[] };
  const reviewHist = useRef<ReviewAct[]>([]);
  const [reviewUndoCount, setReviewUndoCount] = useState(0);
  const pushReviewHist = (a: ReviewAct) => {
    reviewHist.current = [...reviewHist.current, a];
    setReviewUndoCount(reviewHist.current.length);
  };

  const reviewReady = reviewPending.length === 0 && reviewAll.length > 0;

  const reviewBack = useCallback(() => {
    const c = reviewPending[ridx];
    if (!c || reviewPending.length < 2) return;
    pushReviewHist({ type: "back", prevOrder: reviewAll.map((p) => p.path) });
    setReviewOrder([
      ...reviewAll.map((p) => p.path).filter((x) => x !== c.path),
      c.path,
    ]);
  }, [reviewPending, reviewAll, ridx]);
  const reviewAccept = useCallback(() => {
    const c = reviewPending[ridx];
    if (!c) return;
    pushReviewHist({ type: "accept", path: c.path });
    setApproved((prev) => [...prev, c.path]);
  }, [reviewPending, ridx]);
  const [reviewCardEl, setReviewCardEl] = useState<HTMLDivElement | null>(null);
  const [reviewBox, setReviewBox] = useState<{ w: number; h: number } | null>(
    null,
  );
  useEffect(() => {
    if (!reviewCardEl) return;
    const upd = () =>
      setReviewBox((prev) =>
        prev &&
        Math.abs(prev.w - reviewCardEl.offsetWidth) < 1 &&
        Math.abs(prev.h - reviewCardEl.offsetHeight) < 1
          ? prev
          : { w: reviewCardEl.offsetWidth, h: reviewCardEl.offsetHeight },
      );
    const ro = new ResizeObserver(upd);
    ro.observe(reviewCardEl);
    upd();
    return () => ro.disconnect();
  }, [reviewCardEl]);
  useEffect(() => {
    if (stage !== "review") return;
    const c = reviewPending[ridx];
    if (!c || c.kind !== "image" || frontFull.current.has(c.path)) return;
    let cancelled = false;
    invoke<string>("get_screen_image", { path: c.path })
      .then((full) => {
        const url = convertFileSrc(full);
        const img = new Image();
        img.src = url;
        img
          .decode()
          .catch(() => {})
          .then(() => {
            frontFull.current.set(c.path, url);
            if (!cancelled) bumpFull();
          });
      })
      .catch((e) => {
        console.warn("Gagal memuat file asli:", e);
        fullFailed.current.add(c.path);
        if (!cancelled) bumpFull();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, reviewPending[ridx]?.path]);

  useEffect(() => {
    if (stage === "review") setScrolledPath(null);
  }, [stage, reviewPending[ridx]?.path]);

  const reviewEject = useCallback(() => {
    const c = reviewPending[ridx];
    if (!c) return;
    pushReviewHist({
      type: "eject",
      photo: c,
      prevOrder: reviewAll.map((p) => p.path),
    });
    setApproved((prev) => prev.filter((x) => x !== c.path));
    handleRemoveSelected(c);
  }, [reviewPending, reviewAll, ridx, handleRemoveSelected]);

  const reviewUndo = useCallback(() => {
    const last = reviewHist.current[reviewHist.current.length - 1];
    if (!last || isProcessing) return;
    reviewHist.current = reviewHist.current.slice(0, -1);
    setReviewUndoCount(reviewHist.current.length);
    if (last.type === "back") {
      setReviewOrder(last.prevOrder);
    } else if (last.type === "accept") {
      setApproved((prev) => prev.filter((x) => x !== last.path));
    } else {
      const ph = last.photo;
      setQueue((prev) => prev.filter((p) => p.path !== ph.path));
      setSelectedPhotos((prev) => [
        ph,
        ...prev.filter((p) => p.path !== ph.path),
      ]);
      setSelectedCount((c) => c + 1);
      setReviewOrder(last.prevOrder);
      recordHistory({ type: "select", photo: ph });
    }
  }, [isProcessing, recordHistory]);

  // ---- Animasi review: mekanisme ghost yang sama dengan sorting utama ----
  const zoomPhotoRef = useRef(zoomPhoto);
  zoomPhotoRef.current = zoomPhoto;
  const fullViewRef = useRef(fullViewPhoto);
  fullViewRef.current = fullViewPhoto;
  const reviewActs = useRef({
    back: reviewBack,
    accept: reviewAccept,
    eject: reviewEject,
  });
  reviewActs.current = {
    back: reviewBack,
    accept: reviewAccept,
    eject: reviewEject,
  };
  const reviewPend = useRef<("left" | "right" | "down" | "up")[]>([]);
  const reviewFire = useRef<
    (d: "left" | "right" | "down" | "up", fast: boolean) => void
  >(() => {});
  const [reviewUndoAnim, setReviewUndoAnim] = useState<{
    path: string;
    kind: "from-back" | "from-tray" | "from-below" | "from-above" | "nav-next" | "nav-prev";
  } | null>(null);

  const reviewDrain = () => {
    const d = reviewPend.current.shift();
    if (d) reviewFire.current(d, true);
  };

  reviewFire.current = (dir, fast) => {
    const n = reviewPending.length;
    const c = reviewPending[ridx];
    if (!c) return;
    if (dir === "right" && ridx >= n - 1) return;
    if (dir === "left" && ridx <= 0) return;
    setReviewUndoAnim(null);
    const card = reviewCardEl;
    const box = card?.parentElement;
    exitInProgress.current = true;
    if (fast) {
      burstStreak.current += 1;
      burstRef.current = true;
      setBurst(true);
      if (burstTimer.current) window.clearTimeout(burstTimer.current);
      burstTimer.current = window.setTimeout(() => {
        burstRef.current = false;
        setBurst(false);
      }, BURST_IDLE_MS);
    } else {
      burstStreak.current = 0;
    }
    const ms = fast
      ? burstExitMs(burstStreak.current)
      : dir === "up" || dir === "down"
        ? 340
        : NORMAL_EXIT_MS.left;
    // Mundur (←) tidak menerbangkan kartu: kartu sebelumnya muncul lewat pop-in.
    if (card && box) {
      flyGhost(card, box, {
        dir: dir === "right" ? "nav-next" : dir === "left" ? "nav-prev" : dir,
        ms,
        fast,
        zIndex: STACK_DEPTH + 2,
      });
    }
    if (dir === "right") {
      const nxt = reviewPending[ridx + 1];
      if (nxt) setReviewUndoAnim({ path: nxt.path, kind: "nav-next" });
      setReviewIdx(ridx + 1);
    } else if (dir === "left") {
      const prev = reviewPending[ridx - 1];
      if (prev) setReviewUndoAnim({ path: prev.path, kind: "nav-prev" });
      setReviewIdx(ridx - 1);
    }
    else if (dir === "up") reviewActs.current.accept();
    else reviewActs.current.eject();
    const release = () => {
      exitInProgress.current = false;
      reviewDrain();
    };
    if (fast) requestAnimationFrame(() => requestAnimationFrame(release));
    else window.setTimeout(release, 90);
  };

  const reviewLastAccepted = useRef(0);
  const reviewPress = (dir: "left" | "right" | "down" | "up", repeat: boolean) => {
    const now = performance.now();
    const vertical = dir === "up" || dir === "down";
    if (vertical && repeat) return; // ACC/keluarkan tidak boleh diulang dengan menahan tombol
    const MIN_GAP = vertical ? 130 : 90; // batas kecepatan antar tekanan (ms)
    if (now - reviewLastAccepted.current < MIN_GAP) return;
    reviewLastAccepted.current = now;
    repeat = false; // tanpa burst: ditahan = ritme tetap
    const last = dir === "right" ? lastRightAt : lastLeftAt;
    const fast = repeat; // burst hanya saat ditahan; tap cepat tetap animasi penuh
    last.current = now;
    if (repeat) heldRepeat.current = true;
    if (exitInProgress.current) {
      if (!repeat && reviewPend.current.length < MAX_PENDING_BURST)
        reviewPend.current.push(dir);
      return;
    }
    reviewFire.current(dir, fast);
  };
  const reviewPressRef = useRef(reviewPress);
  reviewPressRef.current = reviewPress;

  const reviewUndoFly = () => {
    const last = reviewHist.current[reviewHist.current.length - 1];
    if (!last || isProcessing) return;
    reviewPend.current = [];
    let path: string | undefined;
    let kind: "from-back" | "from-tray" | "from-below" | "from-above" | "nav-next" | "nav-prev" = "from-tray";
    if (last.type === "back") {
      kind = "from-back";
      path = last.prevOrder.find((x) => !approved.includes(x));
    } else if (last.type === "accept") {
      path = last.path;
      kind = "from-above";
    } else {
      path = last.photo.path;
      kind = "from-below";
    }
    reviewUndo();
    if (last.type === "accept") {
      const pend = reviewAll
        .map((p) => p.path)
        .filter((x) => !approved.includes(x) || x === last.path);
      const at = pend.indexOf(last.path);
      if (at >= 0) setReviewIdx(at);
    }
    if (last.type === "eject") {
      const pend = last.prevOrder.filter((x) => !approved.includes(x));
      const at = pend.indexOf(last.photo.path);
      if (at >= 0) setReviewIdx(at);
    }
    if (path) {
      setReviewUndoAnim({ path, kind });
      exitInProgress.current = true;
      window.setTimeout(
        () => {
          exitInProgress.current = false;
        },
        kind === "from-back" ? UNDO_BACK_MS : UNDO_TRAY_MS,
      );
    }
  };
  const reviewUndoFlyRef = useRef(reviewUndoFly);
  reviewUndoFlyRef.current = reviewUndoFly;

  useEffect(() => {
    if (stage !== "review") return;
    const h = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA")) return;
      if (isProcessing) return;
      if (zoomPhotoRef.current || fullViewRef.current) {
        if (e.key === "Escape" && fullViewRef.current) {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          setFullViewPhoto(null);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setStage("sorting");
      } else if ((e.key === "z" || e.key === "Z") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        reviewUndoFlyRef.current();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        reviewPressRef.current("left", e.repeat);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        reviewPressRef.current("right", e.repeat);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        reviewPressRef.current("up", e.repeat);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        reviewPressRef.current("down", e.repeat);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
        heldRepeat.current
      ) {
        heldRepeat.current = false;
        reviewPend.current = [];
      }
    };
    window.addEventListener("keydown", h);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener("keyup", up);
    };
  }, [stage, isProcessing]);

  const resetApp = () => {
    if (sourceFolder)
      invoke("clear_session", { key: sourceFolder }).catch(() => {});
    setStage("setup");
    setSourceFolder("");
    setDestFolder("");
    savedTotal.current = 0;
    setExportOutput("");
    setRenames({});
    setReviewIndex(0);
    setIsProcessing(false);
    setQueue([]);
    setTotalLoaded(0);
    setSelectedCount(0);
    setPreviewSrc("");
    setExitDir(null);
    history.current = [];
    setCanUndo(false);
    setSelectedPhotos([]);
    setTrayOpen(false);
    previewCache.current.clear();
    decodeHold.current.clear();
    warmed.current = false;
    prefetchGeneration.current++; // hentikan prefetch massal dari sesi sebelumnya
    setPrepareProgress({ done: 0, total: 0 });
    if (immersive) toggleImmersive();
  };

  // ================= UI =================

  const ToastStack = toasts.length > 0 && (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          className={`toast mono toast-${t.kind}${t.kind === "warn" ? " shake-" + (((t.n ?? 0) % 2) + 1) + (((t.n ?? 0) > 8) ? " shake-strong" : ((t.n ?? 0) > 4) ? " shake-mid" : "") : ""}`}
          key={t.id}
          style={{ ["--ttl" as string]: `${t.ttl ?? 4200}ms` }}
          role={t.kind === "error" ? "alert" : undefined}
        >
          <span className="toast-ico" aria-hidden="true">
            {t.kind === "success" ? "✓" : t.kind === "wait" ? "" : t.kind === "warn" ? "!" : t.kind === "error" ? "×" : "i"}
          </span>
          <div className="toast-body">
            {t.title && <div className="toast-title">{t.title}</div>}
            <div className="toast-msg">{t.message}</div>
            {t.progress !== undefined && (
              <div className="toast-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(t.progress * 100)}%` }} />
              </div>
            )}
          </div>
          <button
            type="button"
            className="toast-close"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Tutup notifikasi"
            onClick={() => setToasts((x) => x.filter((n) => n.id !== t.id))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );

  const pinchCur = visibleQueue[0];
  const pinchRatio =
    (pinchCur && stackAspectRatios[pinchCur.path]) || currentAspectRatio;
  const reviewCur = reviewPending[ridx];
  const reviewRatio = reviewCur ? stackAspectRatios[reviewCur.path] : undefined;
  const pinchOn =
    stage === "sorting"
      ? pinchCur?.kind === "image" &&
        !longKindOf(pinchRatio) &&
        exitDir === null &&
        !zoomPhoto &&
        !fullViewPhoto
      : stage === "review"
        ? reviewCur?.kind === "image" &&
          !longKindOf(reviewRatio) &&
          !zoomPhoto &&
          !fullViewPhoto
        : false;
  const pinch = useCardPinchZoom(
    pinchOn,
    stage === "review" ? reviewCur?.path : pinchCur?.path,
  );

  const upscale = useFitUpscale(
    frontNat && pinchCur && frontNat.path === pinchCur.path
      ? { w: frontNat.w, h: frontNat.h }
      : null,
    pinchCur?.kind === "image" && !longKindOf(pinchRatio) ? 3 : 1,
    stage,
  );

  const cache = useCacheManager(stage);

  // Cek ketajaman: tahan Z untuk melihat foto asli 1:1, lepas untuk kembali.
  const [inspectSrc, setInspectSrc] = useState<string | null>(null);
  useEffect(() => {
    const close = () => {
      inspectRef.current = false;
      setInspectSrc(null);
    };
    if (stage !== "sorting") {
      close();
      return;
    }
    const down = (e: KeyboardEvent) => {
      if (e.key !== "z" && e.key !== "Z") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
      )
        return;
      const cur = visibleQueue[0];
      if (
        !cur ||
        cur.kind !== "image" ||
        exitDir ||
        zoomPhoto ||
        fullViewPhoto ||
        shortcutsOpen ||
        isProcessing
      )
        return;
      const url = frontFull.current.get(cur.path);
      if (!url) {
        pushToast("Foto asli belum siap, coba lagi sebentar.", "info", "inspect-wait", 1500);
        return;
      }
      e.preventDefault();
      inspectRef.current = true;
      setInspectSrc(url);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "z" || e.key === "Z") close();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", close);
    };
  }, [stage, visibleQueue, exitDir, zoomPhoto, fullViewPhoto, shortcutsOpen, isProcessing, pushToast]);

  const viewerOverlays = (
    <>
      <ZoomBadge percent={pinch.percent} />
      {inspectSrc && <InspectOverlay src={inspectSrc} />}
      {fullViewPhoto && (
        <div
          className="photo-lightbox"
          onClick={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            setFullViewPhoto(null);
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`photo-lightbox-card pdf-lightbox-card${fullViewPhoto.kind === "video" ? " video-lightbox-card" : ""}`}
            onClick={(e) => e.stopPropagation()}
            style={
              fullViewPhoto.kind === "video" && fullViewAspectRatio
                ? ({
                    "--full-aspect": `${fullViewAspectRatio}`,
                  } as React.CSSProperties)
                : undefined
            }
          >
            <button
              type="button"
              className="photo-lightbox-close"
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur();
                setFullViewPhoto(null);
              }}
              aria-label="Tutup"
            >
              ×
            </button>
            <div className="pdf-lightbox-viewer-wrap">
              {fullViewPhoto.kind === "pdf" ? (
                <PdfViewer
                  path={fullViewPhoto.path}
                  onDimensionsChange={setFullViewAspectRatio}
                />
              ) : (
                <VideoViewer
                  path={fullViewPhoto.path}
                  onDimensionsChange={setFullViewAspectRatio}
                />
              )}{" "}
            </div>
            <p className="photo-lightbox-caption mono">{fullViewPhoto.name}</p>
          </div>
        </div>
      )}

      {zoomPhoto && (
        <ImageZoomViewer
          src={
            zoomFullSrc ||
            frontFull.current.get(zoomPhoto.path) ||
            (zoomFailed
              ? (previewCache.current.get(zoomPhoto.path) ?? previewSrc)
              : "")
          }
          name={zoomPhoto.name}
          onClose={() => setZoomPhoto(null)}
        />
      )}
    </>
  );

  if (stage === "setup") {
    return (
      <SetupScreen
        toasts={ToastStack}
        sourceFolder={sourceFolder}
        onPickSource={pickSourceFolder}
        onStart={startSorting}
        cacheBytes={cache.cacheBytes}
        confirmClear={cache.confirmClear}
        clearing={cache.clearing}
        onClearCache={cache.clearCache}
      />
    );
  }

  if (stage === "preparing") {
    return (
      <PreparingScreen
        toasts={ToastStack}
        done={prepareProgress.done}
        total={prepareProgress.total}
      />
    );
  }

  if (stage === "review") {
    return (
      <>
      <ReviewScreen
        ToastStack={ToastStack}
        reviewPending={reviewPending}
        reviewAll={reviewAll}
        stackAspectRatios={stackAspectRatios}
        setStackAspectRatios={setStackAspectRatios}
        setStage={setStage}
        isProcessing={isProcessing}
        reviewIndex={ridx}
        onJumpTo={setReviewIdx}
        reviewUndoCount={reviewUndoCount}
        reviewUndoFlyRef={reviewUndoFlyRef}
        reviewPressRef={reviewPressRef}
        burst={burst}
        reviewBox={reviewBox}
        previewCache={previewCache}
        frontFull={frontFull}
        fullFailed={fullFailed}
        setReviewCardEl={setReviewCardEl}
        reviewUndoAnim={reviewUndoAnim}
        scrolledPath={scrolledPath}
        setScrolledPath={setScrolledPath}
        exitInProgress={exitInProgress}
        setFullViewPhoto={setFullViewPhoto}
        setZoomPhoto={setZoomPhoto}
        pinchRef={pinch.setEl}
        pinchZoomed={pinch.zoomed}
        pinchReset={pinch.reset}
      />
      {viewerOverlays}
      </>
    );
  }

  if (stage === "export") {
    return (
      <ExportScreen
        toastStack={ToastStack}
        count={reviewAll.length}
        photos={reviewAll}
        renames={renames}
        setRenames={setRenames}
        previewCache={previewCache}
        destFolder={destFolder}
        isProcessing={isProcessing}
        exportMode={exportMode}
        setExportMode={setExportMode}
        exportZipName={exportZipName}
        setExportZipName={setExportZipName}
        onPickDest={pickDestFolder}
        onBack={() => setStage("review")}
        onExport={exportFiles}
      />
    );
  }

  if (stage === "done") {
    return (
      <DoneScreen
        toasts={ToastStack}
        selectedCount={selectedCount}
        totalLoaded={totalLoaded}
        outputPath={exportOutput || destFolder}
        isProcessing={isProcessing}
        setIsProcessing={setIsProcessing}
        pushToast={pushToast}
        setStage={setStage}
        onReset={resetApp}
      />
    );
  }

  // stage === "sorting"
  const current = visibleQueue[0];
  // Rasio kartu belakang sudah diketahui dari stackAspectRatios, jadi kartu
  // yang naik jadi current langsung memakai bentuk yang sama (tanpa lompat).
  const displayAspectRatio =
    (current && stackAspectRatios[current.path]) ||
    (current?.kind === "pdf"
      ? 0.707
      : current?.kind === "video"
        ? 16 / 9
        : currentAspectRatio);
  // Pose awal pop-in = pose kartu belakang depth 1 (rumus sama dengan stack-sheet).
  const longKind =
    current?.kind === "image" ? longKindOf(displayAspectRatio) : undefined;
  const shapedRatio = displayAspectRatio
    ? shapeRatio(displayAspectRatio)
    : displayAspectRatio;
  const enterRot = current
    ? -3 + seededOffset(current.path, 1).rotate * 0.5
    : -3;
  const frameNumber = totalLoaded - queue.length + 1;
  const isExiting = exitDir !== null;
  const frontPath = current?.path ?? "";
  const frontSrc =
    current && current.kind === "image"
      ? (frontFull.current.get(frontPath) ??
        previewCache.current.get(frontPath) ??
        (fullFailed.current.has(frontPath) ? previewSrc : undefined))
      : undefined;
  const frontWaited = false;
  const nextNotReady = isLockedRef.current();
  const percentDone = totalLoaded
    ? Math.round(((frameNumber - 1) / totalLoaded) * 100)
    : 0;

  return (
    <div className={`container sorting-screen${immersive ? " immersive" : ""}`}>
      {ToastStack}

      {/* Signature device: a hairline bar across the very top of the window
          that fills as the roll progresses. Replaces decorative chrome
          with a literal, always-visible readout of where you are. */}
      <div className="roll-progress" aria-hidden="true">
        <div
          className="roll-progress-fill"
          style={{ width: `${percentDone}%` }}
        />
      </div>

      <SortingTopBar
        percentDone={percentDone}
        queue={queue}
        selectedCount={selectedCount}
        totalLoaded={totalLoaded}
        mediaFilter={mediaFilter}
        setMediaFilter={setMediaFilter}
        isProcessing={isProcessing}
        isExiting={isExiting}
        undoFlash={undoFlash}
        canUndo={canUndo}
        onUndo={handleUndo}
        onToggleImmersive={toggleImmersive}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onFinish={finishSorting}
      />

      <div className="sorting-layout">
        <div className="sorting-main">
          <div
            ref={compareStageRef}
            className={`compare-stage${compareMode ? " compare-mode" : ""}`}
            onPointerMove={compareMode ? onResizePointerMove : undefined}
            onPointerUp={compareMode ? onResizePointerUp : undefined}
            onPointerLeave={compareMode ? onResizePointerUp : undefined}
          >
            {compareMode && referencePhoto && (
              <button
                type="button"
                className="reference-peek-toggle"
                onClick={() => setReferenceBoxOpen((v) => !v)}
                title={
                  referenceBoxOpen
                    ? "Sembunyikan foto patokan"
                    : "Tampilkan foto patokan"
                }
                aria-expanded={referenceBoxOpen}
                aria-label={
                  referenceBoxOpen
                    ? "Sembunyikan foto patokan"
                    : "Tampilkan foto patokan"
                }
              >
                <span aria-hidden="true">{referenceBoxOpen ? "‹" : "›"}</span>
              </button>
            )}
            {compareMode && referencePhoto && referenceBoxOpen && (
              <>
                <div
                  className="compare-reference"
                  style={{ flex: `0 0 ${referenceWidthPct}%` }}
                >
                  <div className="compare-reference-box">
                    <div
                      className="compare-reference-photo"
                      style={
                        referenceAspectRatio
                          ? { aspectRatio: `${referenceAspectRatio}` }
                          : undefined
                      }
                    >
                      {referencePhoto.kind === "pdf" ? (
                        <PdfViewer
                          path={referencePhoto.path}
                          compact
                          onDimensionsChange={setReferenceAspectRatio}
                        />
                      ) : referencePhoto.kind === "video" ? (
                        <VideoViewer
                          path={referencePhoto.path}
                          compact
                          onDimensionsChange={setReferenceAspectRatio}
                        />
                      ) : (
                        <img
                          src={
                            previewCache.current.get(referencePhoto.path) ?? ""
                          }
                          alt={referencePhoto.name}
                          className="preview-img"
                          draggable={false}
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            if (img.naturalWidth && img.naturalHeight) {
                              setReferenceAspectRatio(
                                img.naturalWidth / img.naturalHeight,
                              );
                            }
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
                <div
                  className="compare-resize-handle"
                  onPointerDown={onResizePointerDown}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Geser untuk mengubah lebar kotak patokan"
                >
                  <span className="compare-resize-grip" aria-hidden="true" />
                </div>
              </>
            )}
            <div className="filmstrip">
              <div className="sprocket-row" aria-hidden="true">
                {Array.from({ length: 16 }).map((_, i) => (
                  <span key={i} />
                ))}
              </div>

              <div
                className={`preview-box${isExiting ? " is-exiting" : ""}${burst ? " is-burst" : ""}${!isExiting && undoAnim ? " undo-back-active" : ""}`} style={{ ["--undo-ms" as string]: undoAnim?.ms ? `${undoAnim.ms}ms` : "420ms" } as React.CSSProperties}
              >
                {/* sheets waiting underneath — back to front so the top photo lands last.
                  Pakai visibleQueue supaya konsisten dengan filter jenis media aktif. */}
                <BackStack
                  visibleQueue={visibleQueue}
                  stackDepth={STACK_DEPTH}
                  previewCache={previewCache}
                  failedPreviews={failedPreviews}
                  stackAspectRatios={stackAspectRatios}
                  setStackAspectRatios={setStackAspectRatios}
                  frontBox={frontBox}
                  hidden={nextNotReady}
                />

                {loadingPreview && (
                  <div
                    className="preview-placeholder"
                    style={{ zIndex: STACK_DEPTH + 1 }}
                  >
                    <DelayedSpinner
                      size="28"
                      stroke="3"
                      speed="0.9"
                      color="#52525b"
                    />
                    Memuat preview…
                  </div>
                )}

                {!loadingPreview &&
                  (previewSrc ||
                    current?.kind === "pdf" ||
                    current?.kind === "video") && (
                    <FrontCard
                      current={current}
                      cardRef={cardRef}
                      exitDir={exitDir}
                      isExiting={isExiting}
                      burst={burst}
                      undoAnim={undoAnim}
                      stackDepth={STACK_DEPTH}
                      enterRot={enterRot}
                      onExitAnimationEnd={handleExitAnimationEnd}
                      pinch={pinch}
                      upscale={upscale}
                      longKind={longKind}
                      skipResizeAnim={skipResizeAnim}
                      shapedRatio={shapedRatio}
                      scrolledPath={scrolledPath}
                      setScrolledPath={setScrolledPath}
                      setFullViewPhoto={setFullViewPhoto}
                      setZoomPhoto={setZoomPhoto}
                      exitInProgress={exitInProgress}
                      setCurrentAspectRatio={setCurrentAspectRatio}
                      setStackAspectRatios={setStackAspectRatios}
                      failedPreviews={failedPreviews}
                      frontFull={frontFull}
                      frontSrc={frontSrc}
                      frontWaited={frontWaited}
                      setFrontNat={setFrontNat}
                      setSkipResizeAnim={setSkipResizeAnim}
                      frameNumber={frameNumber}
                      totalLoaded={totalLoaded}
                    />
                  )}

                {!loadingPreview && !previewSrc && queue.length === 0 && (
                  <div
                    className="preview-placeholder empty-state"
                    style={{ zIndex: STACK_DEPTH + 1 }}
                  >
                    <span className="empty-glyph" aria-hidden="true">
                      <TrayGlyph large />
                    </span>
                    <span className="empty-title">Tumpukan habis</span>
                    <span className="hint-inline">
                      Klik &quot;Selesai&quot; untuk melihat hasil roll ini.
                    </span>
                  </div>
                )}
              </div>

              <div className="sprocket-row" aria-hidden="true">
                {Array.from({ length: 16 }).map((_, i) => (
                  <span key={i} />
                ))}
              </div>
            </div>
          </div>

          <SortingControls
            current={current}
            immersive={immersive}
            isExiting={isExiting || nextNotReady}
            isProcessing={isProcessing}
            onToggleImmersive={toggleImmersive}
            onPress={(dir) => pressDir(dir, false)}
            onOpenFull={setFullViewPhoto}
          />
        </div>

        <aside className="side-panel">
          <div className="side-card">
            <div className="side-card-title">Status</div>
            <div className="stat-row">
              <span className="stat-row-label">Posisi</span>
              <span className="stat-row-value mono">
                {origIdx.current.get(current?.path ?? "") ?? 0} / {totalLoaded}
              </span>
            </div>
            <div className="stat-row">
              <span className="stat-row-label">Terpilih</span>
              <span className="stat-row-value is-accent mono">{selectedCount}</span>
            </div>
            <div className="stat-row">
              <span className="stat-row-label">Sisa</span>
              <span className="stat-row-value mono">{queue.length}</span>
            </div>
            <div className="stat-row">
              <span className="stat-row-label">Batch</span>
              <span
                className={`side-status ${nextNotReady || !!holdRef.current ? "is-busy" : "is-ok"}`}
              >
                <i aria-hidden="true" />
                {nextNotReady || !!holdRef.current ? "Menyiapkan" : "Lancar"}
              </span>
            </div>
          </div>

          <div className="side-card">
            <div className="side-card-title">Sumber</div>
            <div className="side-dest">
              <span className="side-dest-path mono">{sourceFolder}</span>
            </div>
          </div>

          <div className="side-card">
            <div className="side-card-title">Mode batal (⌘Z)</div>
            <div className="side-opts" role="radiogroup" aria-label="Mode batal">
              {(
                [
                  ["all", "Semua gerakan", "Lewati dan pilih"],
                  ["queue", "Antrean saja", "Hanya yang dilewati"],
                ] as const
              ).map(([value, title, desc]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={undoMode === value}
                  className={`side-opt${undoMode === value ? " is-active" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setUndoMode(value)}
                >
                  <span className="side-opt-title">{title}</span>
                  <span className="side-opt-desc">{desc}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Selected tally — click it to see the photos picked so far. */}
      <SelectedTray
        trayRef={trayRef}
        trayBump={trayBump}
        trayOpen={trayOpen}
        setTrayOpen={setTrayOpen}
        selectedPhotos={selectedPhotos}
        selectedCount={selectedCount}
        previewCache={previewCache}
        setViewingPhoto={setViewingPhoto}
        handleRemoveSelected={handleRemoveSelected}
        isProcessing={isProcessing}
      />

      {/* PDF full viewer — dibuka dari tombol "Lihat PDF" */}
      {shortcutsOpen && (
        <ShortcutsModal onClose={() => setShortcutsOpen(false)} />
      )}

      {infoOpen && visibleQueue[0] && <InfoPanel photo={visibleQueue[0]} />}

      {viewerOverlays}

      {/* Lightbox: a larger look at a photo picked from the tray dropdown. */}
      {viewingPhoto && (
        <div
          className="photo-lightbox"
          onClick={() => setViewingPhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="photo-lightbox-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="photo-lightbox-close"
              onClick={() => setViewingPhoto(null)}
              aria-label="Tutup"
            >
              ×
            </button>
            <div className="photo-lightbox-img-wrap">
              {previewCache.current.get(viewingPhoto.path) ? (
                <img
                  src={previewCache.current.get(viewingPhoto.path)}
                  alt={viewingPhoto.name}
                />
              ) : (
                <span className="mono photo-lightbox-fallback">
                  Preview tidak tersedia
                </span>
              )}
            </div>
            <p className="photo-lightbox-caption mono">{viewingPhoto.name}</p>
            <button
              type="button"
              className="photo-lightbox-remove"
              onClick={() => handleRemoveSelected(viewingPhoto)}
              disabled={isProcessing}
            >
              Hapus dari Terpilih
            </button>{" "}
          </div>
        </div>
      )}
    </div>
  );
}

// --- small inline glyphs, so the setup screen doesn't need an icon library ---

// A dial-style progress ring for the done screen: an inner arc plus a bezel
// of tick marks (like a light-meter or a film-advance dial) that light up
// as the fill count goes up, so it reads as a physical instrument rather
// than a generic loading ring.

export default App;

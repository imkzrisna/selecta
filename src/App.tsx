import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  useReducer,
} from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";
import AddFolderDialog from "./components/ui/AddFolderDialog";
import { addMode } from "./lib/addFolder";
import { bulkAction } from "./lib/reviewBulk";
import { reviewWarmPlan } from "./lib/warmup";
import { flyGap, FLY_MAX_CARDS } from "./lib/bulkPace";
import { queueForFolder, folderStats, nextWithRemaining, dropFolderQueue } from "./lib/activeFolder";
import { folderProgress } from "./lib/progress";
import FolderSwitcher from "./components/ui/FolderSwitcher";
import { addFolders, mergePhotos, freshPhotos, resolveSubsFor, folderLabel } from "./lib/folders";
import { POOL_KEY } from "./lib/poolSession";
import { owningFolder } from "./lib/paths";
import { restoreSession } from "./lib/session";
import { useExport } from "./hooks/useExport";
import { useToasts } from "./hooks/useToasts";
import ToastList from "./components/ui/ToastList";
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
import EmptyTools from "./components/ui/EmptyTools";
import { isIdleScreen } from "./lib/cacheStage";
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
  UndoMode,
} from "./lib/types";
import {
  seededOffset,
  cacheSet,
  longKindOf,
  shapeRatio,
} from "./lib/utils";
import { sortPhotos } from "./lib/sortPhotos";
import SideQuickMenu from "./components/ui/SideQuickMenu";
import Presence from "./components/ui/Presence";
import PdfViewer from "./components/media/PdfViewer";
import VideoViewer from "./components/media/VideoViewer";
import ImageZoomViewer from "./components/media/ImageZoomViewer";
import { prefetchThumb, warmThumb } from "./components/media/BackThumb";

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
// Lama layar persiapan memudar keluar (sinkron dengan --prep-leave-ms di App.css).
const PREP_LEAVE_MS = 300;
// Undo: gerbang ketukan sama dengan left arrow (120ms). Ditahan = burst
// dengan ritme tetap yang tidak terlalu cepat.
const UNDO_TAP_GATE_MS = 120;
const UNDO_HELD_GATE_MS = 240;
const UNDO_HELD_MS = 300;
// Exit animation durations (320ms left / 460ms right) live in App.css as
// `.preview-card.exit-left` / `.exit-right` — keep them in sync if changed.

// Deterministic "randomness" from a filename, so each sheet in the stack
// keeps the same tiny tilt/offset across re-renders instead of jittering.



// Kartu belakang dimuat di dalam kotak kartu depan (94%), rasio asli dijaga.
// Foto memanjang (rasio ekstrem) tampil di kartu normal dan isinya digulir.

// Pisahkan "nama.ext" menjadi base + ext (ext termasuk titik, atau "").

// Spinner yang baru dirender setelah delay (default 500ms) sejak elemen
// ini dimount — mencegah "flash" spinner untuk loading yang cepat selesai.
// Kalau parent-nya unmount komponen ini sebelum delay habis (mis. loading
// selesai duluan), spinner tidak akan sempat terlihat sama sekali.

function App() {
  const [stage, setStage] = useState<Stage>("sorting");
  const [sourceFolders, setSourceFolders] = useState<string[]>([]);
  const [subFolders, setSubFolders] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  // Folder yang antreannya sedang tampil; null = semua folder.
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const {
    destFolder, setDestFolder, exportMode, setExportMode, exportZipName, setExportZipName,
    exportOutput, setExportOutput, exportResult, setExportResult, pickDestFolder, runExport,
  } = useExport();
  // Filter jenis media yang ditampilkan di stack sorting. Bisa diganti
  // kapan saja SETELAH folder dipilih (di top-bar layar sorting), bukan
  // di layar setup. Item jenis lain tetap ada di `queue`, cuma disembunyikan.
  const [mediaFilter, setMediaFilter] = useState<"all" | PhotoKind>("image");
  const [queue, setQueue] = useState<PhotoEntry[]>([]);
  const [totalLoaded, setTotalLoaded] = useState(0);
  // Progress ASLI dari prefetch (bukan timer palsu) — ditampilkan di
  // layar "preparing" antara klik "Mulai Sortir" dan masuk sorting.
  const [prepareProgress, setPrepareProgress] = useState({ done: 0, total: 0 });
  // true sesaat sebelum pindah ke sortir: layar persiapan memudar keluar.
  const [prepLeaving, setPrepLeaving] = useState(false);
  const [selectedCount, setSelectedCount] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string>("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const { toasts, pushToast, dismissToast, dismissWaiting, shakeToast, closeToast } = useToasts();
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
    kind: "from-tray" | "from-back" | "nav-next";
    x?: number;
    y?: number;
    ms?: number;
  } | null>(null);
  const [, setCanUndo] = useState(false);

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
  // Pendar tepi layar tiap keputusan tercatat (dimatikan saat burst).
  const [edgeFlash, setEdgeFlash] = useState<{ dir: "left" | "right"; n: number } | null>(null);
  const edgeFlashN = useRef(0);
  // Tanggal ubah per file, dipakai saat urutan diganti di tengah sortir.
  const fileMods = useRef<Map<string, number>>(new Map());
  const setUndoMode = (m: UndoMode) => {
    setUndoModeState(m);
    try {
      localStorage.setItem("selecta.undoMode", m);
    } catch {
      /* abaikan */
    }
  };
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

  // --- Pilih folder sumber foto ---

  // --- Pilih folder tujuan (foto yang dipilih) ---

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
              cacheSet(previewCache.current, photo.path, url, Math.max(targets.length + 10, previewCache.current.size + 1));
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
    if (sourceFolders.length === 0 || !["sorting", "review", "export"].includes(stage))
      return;
    const timer = window.setTimeout(() => {
      if (selectedPhotos.length === 0 && history.current.length === 0) {
        invoke("clear_session", { key: POOL_KEY }).catch(() => {});
        return;
      }
      const data = JSON.stringify({
        folders: sourceFolders,
        subs: subFolders,
        queue: queue.map((p) => p.path),
        selected: selectedPhotos.map((p) => p.path),
        renames,
        history: history.current.map((h) => ({
          type: h.type,
          path: h.photo.path,
        })),
      });
      invoke("save_session", { key: POOL_KEY, data }).catch((e) =>
        console.warn("Gagal menyimpan sesi:", e),
      );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [stage, sourceFolders, subFolders, queue, selectedPhotos, renames]);

  // Tambah folder di tengah sortir: foto baru masuk di depan, pilihan lama tetap.
  const addFolderWhileSorting = async (picked: string[], subList: string[]) => {
    if (isProcessing || exitDir) return;
    const folders = picked.filter((f) => !sourceFolders.includes(f));
    if (folders.length === 0) return;
    const subs = subList.filter((f) => folders.includes(f));
    try {
      const listed = mergePhotos(
        await Promise.all(
          folders.map((f) =>
            invoke<PhotoEntry[]>("list_photos", { folder: f, recursive: subs.includes(f) }),
          ),
        ),
      );
      let fresh = freshPhotos(listed, queue, selectedPhotos);
      if (fresh.length === 0) {
        pushToast("Folder tidak berisi foto atau video baru.");
        return;
      }
      try {
        const meta = (
          await Promise.all(
            folders.map((f) =>
              invoke<{ path: string; modified: number; size: number }[]>("scan_media", {
                folder: f,
                recursive: subs.includes(f),
              }),
            ),
          )
        ).flat();
        fileSizes.current = new Map([...fileSizes.current, ...meta.map((m) => [m.path, m.size] as [string, number])]);
        fileMods.current = new Map([...fileMods.current, ...meta.map((m) => [m.path, m.modified] as [string, number])]);
        fresh = sortPhotos(fresh, "newest", fileSizes.current, fileMods.current);
      } catch (e) {
        console.warn("Gagal mengurutkan folder tambahan:", e);
      }
      pushToast("Memuat folder tambahan", "wait", "add-folder", 60000, { title: "Menambah folder" });
      await Promise.race([
        new Promise<void>((resolve) => {
          void prefetchAllImages(fresh, () => {}, {
            priority: fresh,
            readyCount: READY_COUNT,
            onReady: resolve,
          });
        }),
        new Promise<void>((r) => window.setTimeout(r, 15000)),
      ]);
      dismissToast("add-folder");
      fresh.slice(0, READY_COUNT).forEach((p) => batchOk.current.add(p.path));
      fresh.forEach((p, i) => origIdx.current.set(p.path, totalLoaded + i + 1));
      setSourceFolders(addFolders(sourceFolders, folders));
      setActiveFolder(folders[0]);
      setSubFolders((prev) => addFolders(prev, subs));
      setTotalLoaded((n) => n + fresh.length);
      setQueue((prev) => [...fresh, ...prev]);
      pushToast(`${fresh.length} file dari ${folders.length} folder ditambahkan.`, "success", "add-folder", 2500);
    } catch (e) {
      dismissToast("add-folder");
      pushToast(String(e), "error");
    }
  };

  // Hapus folder dari sortir: sisa antreannya dibuang, pilihan yang sudah diambil tetap ada.
  const removeSourceFolder = async (folder: string) => {
    if (isProcessing || exitDir) return;
    const st = folderStats(sourceFolders, queue, selectedPhotos).find((x) => x.folder === folder);
    const note = st && st.selected > 0 ? `\n\n${st.selected} foto yang sudah dipilih dari folder ini tetap ada di Terpilih.` : "";
    const yes = await ask(
      `Hapus "${folderLabel(folder)}" dari sortir? ${st?.remaining ?? 0} foto yang belum diputuskan dibuang dari antrean.${note}\n\nFile di komputer tidak dihapus.`,
      { title: "Hapus folder dari sortir", kind: "warning", okLabel: "Hapus dari sortir", cancelLabel: "Batal" },
    );
    if (!yes) return;
    const r = dropFolderQueue(queue, folder, sourceFolders);
    const next = sourceFolders.filter((f) => f !== folder);
    setQueue(r.queue);
    setTotalLoaded((n) => Math.max(0, n - r.removed));
    setSourceFolders(next);
    setSubFolders((prev) => prev.filter((f) => f !== folder));
    if (activeFolder === folder) setActiveFolder(next[0] ?? null);
  };

  const startSorting = async (foldersArg?: string[], subArg?: string[]) => {
    const srcFolders = foldersArg ?? sourceFolders;
    const subList = subArg ?? [];
    try {
      // Sesi gabungan: folder yang tersimpan ikut dibawa kalau sesi dilanjutkan.
      let saved: Record<string, unknown> | null = null;
      try {
        const raw = await invoke<string | null>("load_session", { key: POOL_KEY });
        if (raw) saved = JSON.parse(raw);
      } catch (e) {
        console.warn("Gagal membaca sesi:", e);
      }
      const sf = saved?.folders;
      const savedFolders = Array.isArray(sf) ? sf.filter((x): x is string => typeof x === "string") : [];
      const scanFolders = addFolders(srcFolders, savedFolders);
      const ss = saved?.subs;
      const savedSubs = Array.isArray(ss) ? ss.filter((x): x is string => typeof x === "string") : [];
      const scanSubs = resolveSubsFor(srcFolders, subList, savedFolders, savedSubs);

      const scan = async (): Promise<PhotoEntry[]> => {
        const listed = mergePhotos(
          await Promise.all(
            scanFolders.map((f) =>
              invoke<PhotoEntry[]>("list_photos", { folder: f, recursive: scanSubs.includes(f) }).catch((e) => {
                if (srcFolders.includes(f)) throw e;
                return [] as PhotoEntry[]; // folder tersimpan yang sudah tidak ada
              }),
            ),
          ),
        );
        try {
          const meta = (
            await Promise.all(
              scanFolders.map((f) =>
                invoke<{ path: string; modified: number; size: number }[]>("scan_media", {
                  folder: f,
                  recursive: scanSubs.includes(f),
                }).catch(() => []),
              ),
            )
          ).flat();
          fileSizes.current = new Map(meta.map((m) => [m.path, m.size]));
          const mod = new Map(meta.map((m) => [m.path, m.modified]));
          fileMods.current = mod;
          return sortPhotos(listed, "newest", fileSizes.current, mod);
        } catch (e) {
          console.warn("Gagal mengurutkan berdasarkan tanggal:", e);
          return listed;
        }
      };

      let photos = await scan();
      let startQueue = photos;
      let startSelected: PhotoEntry[] = [];
      let startRenames: Record<string, string> = {};
      let useSaved = false;
      holdRef.current = null;
      history.current = [];
      setCanUndo(false);
      if (saved) {
        try {
          const rs = restoreSession(saved, photos);
          const { selected: sel, history: hist } = rs;
          if (sel.length > 0 || hist.length > 0) {
            const yes = await ask(
              `Ada sesi sebelumnya (${scanFolders.length} folder): ${sel.length} terpilih, ${rs.queue.length} tersisa.${rs.stale > 0 ? ` ${rs.stale} entri dilewati karena filenya sudah tidak ada.` : ""} Lanjutkan?`,
              {
                title: "Lanjutkan sesi",
                kind: "info",
                okLabel: "Lanjutkan",
                cancelLabel: "Mulai dari awal",
              },
            );
            if (yes) {
              useSaved = true;
              startQueue = rs.queue;
              startSelected = sel;
              startRenames = rs.renames;
              history.current = hist;
              setCanUndo(hist.length > 0);
            } else {
              await invoke("clear_session", { key: POOL_KEY });
            }
          }
        } catch (e) {
          console.warn("Gagal memulihkan sesi:", e);
        }
      }
      if (!useSaved) {
        // Tanpa sesi: hanya foto dari folder yang dipilih sekarang.
        photos = photos.filter((p) => owningFolder(p.path, srcFolders) !== null);
        startQueue = photos;
      }
      if (photos.length === 0) {
        pushToast("Folder tidak berisi foto atau video.");
        return;
      }
      origIdx.current = new Map(photos.map((p, i) => [p.path, i + 1]));
      setMediaFilter(photos.some((p) => p.kind === "image") ? "image" : "video");
      const active = useSaved ? scanFolders : srcFolders;
      setActiveFolder(active[0] ?? null);
      setSourceFolders(active);
      setSubFolders(scanSubs.filter((f) => active.includes(f)));
      setQueue(startQueue);
      setSelectedPhotos(startSelected);
      setRenames(startRenames);
      setTotalLoaded(photos.length);
      setSelectedCount(startSelected.length);
      setStage("preparing");
      setPrepareProgress({ done: 0, total: 0 });
      setPrepLeaving(false);
      const prepStart = performance.now();
      let gen = 0;
      await new Promise<void>((resolve) => {
        void prefetchAllImages(
          photos,
          (done, total) => setPrepareProgress({ done, total }),
          { priority: startQueue, readyCount: READY_COUNT, onReady: resolve },
        );
        gen = prefetchGeneration.current;
      });
      // Thumbnail video pertama harus siap sebelum masuk sortir (maksimal tunggu 8 detik).
      const firstVideos = startQueue.filter((p) => p.kind === "video").slice(0, 6);
      await Promise.race([
        Promise.all(
          firstVideos.map(async (p) => {
            const r = await warmThumb("video", p.path);
            if (r && gen === prefetchGeneration.current) {
              setStackAspectRatios((prev) => ({ ...prev, [p.path]: r }));
            }
          }),
        ),
        new Promise((resolve) => window.setTimeout(resolve, 8000)),
      ]);
      if (gen !== prefetchGeneration.current) return;
      // Tahan layar persiapan sebentar supaya angka sempat bergulir ke 100%.
      // Minimal 1000ms sejak layar muncul, dan minimal 550ms setelah foto siap.
      const readyN = startQueue
        .filter((p) => p.kind === "image")
        .slice(0, READY_COUNT).length;
      if (
        readyN > 0 &&
        gen === prefetchGeneration.current &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setPrepareProgress({ done: readyN, total: readyN });
        const wait = Math.max(550, 1000 - (performance.now() - prepStart));
        await new Promise<void>((r) => window.setTimeout(r, wait));
      }
      // Pengguna sudah reset/pindah folder saat menunggu: jangan masuk sorting.
      if (gen !== prefetchGeneration.current) return;
      // Thumbnail PDF/video untuk semua file (antre satu per satu).
      const docs = startQueue.filter(
        (p) => p.kind === "pdf" || p.kind === "video",
      );
      docs.forEach((p) => prefetchThumb(p.kind as "pdf" | "video", p.path));
      // Layar persiapan memudar keluar dulu, baru masuk ke sortir.
      if (
        gen === prefetchGeneration.current &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setPrepLeaving(true);
        await new Promise<void>((r) => window.setTimeout(r, PREP_LEAVE_MS));
        if (gen !== prefetchGeneration.current) return;
      }
      setPrepLeaving(false);
      setStage("sorting");
    } catch (e) {
      pushToast(String(e), "error");
      setStage("sorting");
    }
  };

  // --- Load preview untuk foto di posisi paling depan queue ---
  // PDF tidak lewat get_preview (backend sengaja menolaknya) — PdfViewer
  // merender PDF sendiri lewat pdfjs-dist + convertFileSrc.
  const visibleQueue = useMemo(
    () =>
      queueForFolder(queue, activeFolder, sourceFolders).filter(
        (p) => mediaFilter === "all" || p.kind === mediaFilter,
      ),
    [queue, mediaFilter, activeFolder, sourceFolders],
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
    if (isIdleScreen(stage, sourceFolders.length) || stage === "preparing") batchOk.current.clear();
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
          `Foto ${h.from}–${h.to}.`, "success", "batch-start", 2500, { title: "Foto siap" },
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
        `Foto ${from}–${to}.`,
        "wait",
        "batch-start",
        20000,
        { title: "Memuat foto", progress: 0 },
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
      pushToast(`Foto ${bFrom}–${Math.min(bFrom + BATCH_SIZE - 1, totalLoaded)}.`, "wait", "batch-start", 20000, { title: "Memuat foto", progress: 0 });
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
            `Foto ${bFrom}–${Math.min(bFrom + BATCH_SIZE - 1, totalLoaded)} (${doneN}/${list.length}).`,
            "wait",
            "batch-start",
            20000,
            { title: "Memuat foto", progress: doneN / list.length },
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
      if (!burstRef.current) setEdgeFlash({ dir: "left", n: ++edgeFlashN.current });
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
      if (!burstRef.current) setEdgeFlash({ dir: "right", n: ++edgeFlashN.current });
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
          "Belum ada foto dilewati.",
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
    // Kartu depan lama selalu diterbangkan sebagai ghost: bentuknya utuh, jadi
    // tidak ada animasi ukuran walau rasio foto yang kembali berbeda.
    const ghostCard = cardRef.current;
    const ghostBox = ghostCard?.parentElement;
    if (ghostCard && ghostBox) {
      flyGhost(ghostCard, ghostBox, {
        dir: "undo",
        ms: last.type === "select" ? UNDO_TRAY_MS : UNDO_BACK_MS,
        fast: false,
        zIndex: STACK_DEPTH + 2,
      });
    }
    history.current = history.current.filter((_, i) => i !== at);
    setCanUndo(history.current.length > 0);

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
      // Foto terakhir: melewati tidak mengubah apa pun, beri pantulan dan label.
      if (direction === "left" && visibleQueue.length === 1) {
        const card = cardRef.current;
        const box = card?.parentElement;
        if (!card || !box || card.getAnimations().some((x) => x.id === "solo")) return;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!calm) {
          const anim = card.animate(
            [
              { translate: "0 0", rotate: "0deg", scale: "1" },
              { translate: "-8% -2%", rotate: "-4deg", scale: "1.015", offset: 0.3 },
              { translate: "2.5% 0", rotate: "1deg", scale: "0.995", offset: 0.6 },
              { translate: "-0.8% 0", rotate: "-0.3deg", scale: "1", offset: 0.8 },
              { translate: "0 0", rotate: "0deg", scale: "1" },
            ],
            { duration: 620, easing: "cubic-bezier(0.33, 1, 0.68, 1)" },
          );
          anim.id = "solo";
        }
        const others = queue.length - 1;
        pushToast(
          others > 0 ? `→ pilih · ${others} lagi di tab lain` : "→ untuk memilih",
          "info",
          "last-card",
          2200,
          { title: visibleQueue[0].kind === "video" ? "Video terakhir" : "Foto terakhir" },
        );
        return;
      }
      // loadingPreview: jangan biarkan user swipe kartu yang gambarnya
      // sendiri belum selesai dimuat (baik via tombol maupun keyboard) —
      // mencegah kebingungan "kartu hilang" karena foto belum sempat
      // tampil sebelum di-skip/pilih.
      // exitInProgress.current: guard SINKRON, dicek PALING AWAL sebelum
      // guard lain — mencegah trigger kedua yang datang sangat cepat
      // (spam keyboard/drag) lolos sebelum React sempat re-render exitDir.
      if (
        exitInProgress.current ||
        visibleQueue.length === 0 ||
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
        pushToast(`Foto ${h.at}`, "info", "batch-hold", 2500, { title: "Harap tunggu" });
      }
      if (h) {
        lastPressAt.current = now;
        nudgeN.current += 1;
        if (locked && now - h.toastAt > 250 && nudgeN.current <= 5) {
          h.toastAt = now;
          pushToast(`Foto ${h.at}`, "info", "batch-hold", 2500, { title: "Harap tunggu" });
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
    visibleQueue,
    exitDir,
    shortcutsOpen,
    infoOpen,
    zoomPhoto,
    fullViewPhoto,
  ]);

  const finishing = useRef(false);
  const [reviewPrep, setReviewPrep] = useState(false);
  const finishSorting = async () => {
    if (finishing.current) return;
    if (selectedPhotos.length === 0) {
      setStage("done");
      return;
    }
    finishing.current = true;
    setIsProcessing(true);
    let shown = false;
    let timer = 0;
    try {
      const plan = reviewWarmPlan(selectedPhotos, (p) => previewCache.current.has(p), DECODE_FULL_WINDOW);
      setPrepareProgress({ done: 0, total: 0 });
      // Layar persiapan hanya muncul kalau prosesnya terasa lama.
      timer = window.setTimeout(() => {
        shown = true;
        setPrepLeaving(false);
        setReviewPrep(true);
      }, 250);
      const previews =
        plan.previews.length > 0
          ? prefetchAllImages(
              plan.previews,
              (done, total) => setPrepareProgress({ done, total }),
              { priority: plan.previews, readyCount: plan.previews.length, onReady: () => {} },
            )
          : Promise.resolve();
      const fulls = Promise.all(
        plan.fulls.map(async (ph) => {
          try {
            if (frontFull.current.has(ph.path)) return;
            const full = await invoke<string>("get_screen_image", { path: ph.path });
            const url = convertFileSrc(full);
            const img = new Image();
            img.src = url;
            await img.decode().catch(() => {});
            frontFull.current.set(ph.path, url);
            decodeHold.current.set("f:" + ph.path, img);
          } catch {
            /* kartu akan memuat sendiri */
          }
        }),
      );
      await Promise.race([
        Promise.all([previews, fulls]),
        new Promise((r) => window.setTimeout(r, 25000)),
      ]);
      window.clearTimeout(timer);
      if (shown && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setPrepLeaving(true);
        await new Promise<void>((r) => window.setTimeout(r, PREP_LEAVE_MS));
      }
      setReviewIndex(0);
      setStage("review");
    } finally {
      window.clearTimeout(timer);
      setReviewPrep(false);
      setPrepLeaving(false);
      finishing.current = false;
      setIsProcessing(false);
    }
  };

  // --- Simpan: pindahkan semua foto terpilih ke folder tujuan ---
  const exportFiles = async () => {
    if (isProcessing || selectedPhotos.length === 0 || !destFolder) return;
    if (!reviewReady) {
      pushToast("Tinjau semua foto sebelum ekspor.");
      return;
    }
    await runExport({
      reviewAll,
      renames,
      pushToast,
      dismissToast,
      setIsProcessing,
      onDone: () => {
        history.current = [];
        setCanUndo(false);
        setStage("done");
      },
    });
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

  const bulkBusy = useRef(false);
  const pendingLeft = useRef(0);
  pendingLeft.current = reviewPending.length;
  // Pintasan massal: Shift+Atas = ACC semua, Shift+Bawah = keluarkan semua yang belum di-ACC.
  useEffect(() => {
    if (stage !== "review") return;
    const onKey = async (e: KeyboardEvent) => {
      const act = bulkAction(e);
      if (!act || act === "undo-all") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || isProcessing || shortcutsOpen || zoomPhoto || fullViewPhoto) return;
      const list = reviewPending;
      if (list.length === 0) return;
      if (act === "accept-all") {
        if (bulkBusy.current) return;
        bulkBusy.current = true;
        // Semua kartu terbang serentak. Animasi memakai Web Animations API (tidak bergantung CSS).
        const total = list.length;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const finish = () => {
          list.forEach((c) => pushReviewHist({ type: "accept", path: c.path }));
          setApproved((prev) => [...prev, ...list.map((c) => c.path)]);
          pushToast(`${total} foto di-ACC.`, "success", "bulk-review", 2000);
          bulkBusy.current = false;
        };
        // Pengaman: kunci selalu dilepas walau ada yang gagal di tengah jalan.
        window.setTimeout(() => {
          bulkBusy.current = false;
        }, 3500);
        // Kartu depan bisa basi tepat setelah ACC/undo: cari ulang dari layar.
        const card =
          reviewCardEl && reviewCardEl.isConnected
            ? reviewCardEl
            : document.querySelector<HTMLElement>(".review-box .preview-card:not(.is-ghost)");
        const box = card?.parentElement;
        if (!card || !box || calm) {
          finish();
          return;
        }
        const FLY = 380;
        const order = [...list.slice(ridx), ...list.slice(0, ridx)].slice(0, FLY_MAX_CARDS);
        const gap = flyGap(order.length);
        const sweep = () => box.querySelectorAll(":scope > .is-ghost").forEach((el) => el.remove());
        sweep();
        let ghosts: HTMLElement[] = [];
        try {
          ghosts = await Promise.all(
            order.map(async (ph) => {
              const g = card.cloneNode(true) as HTMLDivElement;
              g.className = "preview-card is-ghost";
              g.style.animation = "none";
              g.style.pointerEvents = "none";
              g.style.transform = "none";
              g.style.visibility = "visible";
              g.querySelectorAll(".is-fade-in").forEach((el) => el.classList.remove("is-fade-in"));
              // Bingkai mengikuti rasio foto ini sendiri.
              const r = stackAspectRatios[ph.path];
              const inner = g.querySelector<HTMLElement>(".preview-photo-inner");
              if (inner) {
                inner.style.animation = "none";
                inner.style.transition = "none";
                if (r) {
                  // Ukuran piksel pasti, supaya gambar (100% dari bingkai) tidak menyusut jadi nol.
                  const sr = shapeRatio(r);
                  const w = Math.min(card.clientWidth, card.clientHeight * sr);
                  inner.classList.remove("is-upscaled", "is-pixel");
                  inner.style.aspectRatio = "auto";
                  inner.style.maxWidth = "none";
                  inner.style.maxHeight = "none";
                  inner.style.width = `${Math.round(w)}px`;
                  inner.style.height = `${Math.round(w / sr)}px`;
                  g.querySelectorAll<HTMLElement>(".preview-img").forEach((im) => {
                    im.style.width = "100%";
                    im.style.height = "100%";
                    im.style.objectFit = "contain";
                  });
                }
              }
              const url = frontFull.current.get(ph.path) ?? previewCache.current.get(ph.path);
              const imgs = Array.from(g.querySelectorAll("img"));
              if (url) imgs.forEach((im) => { im.src = url; });
              // Tunggu gambar siap (maksimal 400 ms) supaya tidak berkedip.
              await Promise.race([
                Promise.all(imgs.map((im) => im.decode().catch(() => undefined))),
                new Promise((res) => window.setTimeout(res, 400)),
              ]);
              return g;
            }),
          );
        } catch {
          ghosts = [];
        }
        if (ghosts.length === 0) {
          finish();
          return;
        }
        ghosts.forEach((g, i) => {
          g.style.zIndex = String(STACK_DEPTH + 2 + (ghosts.length - i));
          // Bayangan hanya di kartu paling atas, supaya tidak menumpuk jadi abu-abu gelap.
          if (i > 0) {
            const shell = g.querySelector<HTMLElement>(".preview-photo-inner");
            if (shell) shell.style.boxShadow = "none";
          }
          box.appendChild(g);
          const anim = g.animate(
            [
              { transform: "translate3d(0, 0, 0) rotate(0deg) scale(1)", opacity: 1 },
              { transform: "translate3d(0, -75%, 0) rotate(-2deg) scale(0.96)", opacity: 0 },
            ],
            { duration: FLY, delay: i * gap, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "both" },
          );
          const drop = () => g.remove();
          anim.onfinish = drop;
          anim.oncancel = drop;
        });
        card.style.visibility = "hidden";
        window.setTimeout(() => {
          card.style.visibility = "";
          finish();
        }, (ghosts.length - 1) * gap + FLY * 0.7);
        // Sapu akhir: apa pun yang masih tertinggal dihapus paksa.
        window.setTimeout(() => {
          ghosts.forEach((g) => g.remove());
          sweep();
          card.style.visibility = "";
        }, (ghosts.length - 1) * gap + FLY + 400);
        return;
      }
      const yes = await ask(
        `Keluarkan ${list.length} foto yang belum di-ACC dari Terpilih? File di komputer tidak dihapus. Bisa dibatalkan dengan ⌘Z.`,
        { title: "Keluarkan semua", kind: "warning", okLabel: "Keluarkan", cancelLabel: "Batal" },
      );
      if (!yes) return;
      const order = reviewAll.map((p) => p.path);
      list.forEach((c) => {
        pushReviewHist({ type: "eject", photo: c, prevOrder: order });
        handleRemoveSelected(c);
      });
      const gone = new Set(list.map((c) => c.path));
      setApproved((prev) => prev.filter((x) => !gone.has(x)));
      pushToast(`${list.length} foto dikeluarkan.`, "info", "bulk-review", 2000);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [stage, reviewPending, reviewAll, reviewCardEl, stackAspectRatios, isProcessing, shortcutsOpen, zoomPhoto, fullViewPhoto, handleRemoveSelected, pushToast]);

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

  // Shift+Cmd/Ctrl+Z: batalkan seluruh riwayat Review sekaligus.
  useEffect(() => {
    if (stage !== "review") return;
    const onKey = (e: KeyboardEvent) => {
      if (bulkAction(e) !== "undo-all") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || isProcessing || bulkBusy.current) return;
      const n = reviewHist.current.length;
      if (n === 0) {
        pushToast("Tidak ada yang dibatalkan.", "info", "bulk-review", 1500);
        return;
      }
      for (let i = 0; i < n; i++) reviewUndo();
      pushToast(`${n} langkah dibatalkan.`, "info", "bulk-review", 2000);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [stage, isProcessing, reviewUndo, pushToast]);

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
      if (inspectRef.current) return;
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
    invoke("clear_session", { key: POOL_KEY }).catch(() => {});
    setStage("sorting");
    setSourceFolders([]);
    setActiveFolder(null);
    setSubFolders([]);
    setDestFolder("");
    savedTotal.current = 0;
    setExportOutput("");
    setExportResult(null);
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

  const ToastStack = toasts.length > 0 && <ToastList toasts={toasts} onClose={closeToast} />;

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

  const cache = useCacheManager(stage, sourceFolders.length);

  // Tidak ada yang bisa ditarik: seret bawaan WebView (gambar ke Finder/desktop)
  // dan menjatuhkan file ke jendela dimatikan. Semua kontrol lewat keyboard.
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener("dragstart", stop);
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragstart", stop);
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  // Cek ketajaman: tahan Z untuk melihat foto asli 1:1, lepas untuk kembali.
  const [inspectSrc, setInspectSrc] = useState<string | null>(null);
  useEffect(() => {
    const close = () => {
      inspectRef.current = false;
      setInspectSrc(null);
    };
    if (stage !== "sorting" && stage !== "review") {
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
      {
        const c0 = stage === "review" ? reviewPending[ridx] : visibleQueue[0];
        console.log("[Z-debug]", { cur: !!c0, kind: c0?.kind, exitDir, zoomPhoto: !!zoomPhoto, fullViewPhoto: !!fullViewPhoto, shortcutsOpen, isProcessing, hasFull: c0 ? frontFull.current.has(c0.path) : null });
      }
      const cur = stage === "review" ? reviewPending[ridx] : visibleQueue[0];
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
        pushToast("Foto asli masih dimuat.", "info", "inspect-wait", 1500);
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
  }, [stage, visibleQueue, reviewPending, ridx, exitDir, zoomPhoto, fullViewPhoto, shortcutsOpen, isProcessing, pushToast]);

  const viewerOverlays = (
    <>
      <ZoomBadge percent={pinch.percent} />
      {inspectSrc && <InspectOverlay src={inspectSrc} />}
      <Presence show={!!fullViewPhoto}>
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
      </Presence>
      <Presence show={!!zoomPhoto}>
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
      </Presence>
    </>
  );

  if (reviewPrep) {
    return (
      <PreparingScreen
        toasts={ToastStack}
        done={prepareProgress.done}
        total={prepareProgress.total}
        leaving={prepLeaving}
      />
    );
  }

  if (stage === "preparing") {
    return (
      <PreparingScreen
        toasts={ToastStack}
        done={prepareProgress.done}
        total={prepareProgress.total}
        leaving={prepLeaving}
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
        onPickDest={() => pickDestFolder(sourceFolders)}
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
        result={exportResult}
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
  const scoped = queueForFolder(queue, activeFolder, sourceFolders);
  const nextFolder = nextWithRemaining(folderStats(sourceFolders, queue, selectedPhotos), activeFolder);
  const prog = folderProgress(activeFolder, sourceFolders, queue, selectedPhotos, origIdx.current, current?.path);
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
  const percentDone = prog.percent;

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
        queue={queueForFolder(queue, activeFolder, sourceFolders)}
        selectedCount={selectedCount}
        totalLoaded={totalLoaded}
        mediaFilter={mediaFilter}
        setMediaFilter={setMediaFilter}
        isProcessing={isProcessing}
        isExiting={isExiting}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onFinish={finishSorting}
        onAddFolder={() => setAddOpen(true)}
      />

      <div className="sorting-layout">
        <div className="sorting-main">
          <div className="compare-stage">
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
                      color="#3d63ff"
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
                      frameNumber={prog.frame}
                      totalLoaded={prog.total}
                    />
                  )}

                {!loadingPreview && !previewSrc && visibleQueue.length === 0 && (
                  <div
                    className="preview-placeholder empty-state"
                    style={{ zIndex: STACK_DEPTH + 1 }}
                  >
                    <span className="empty-glyph" aria-hidden="true">
                      <TrayGlyph large />
                    </span>
                    <span className="empty-title">
                      {sourceFolders.length === 0 ? "Belum ada folder" : scoped.length === 0 && nextFolder ? "Folder ini selesai" : scoped.length > 0 ? "Tidak ada lagi di pilihan ini" : "Tumpukan habis"}
                    </span>
                    <span className="hint-inline">
                      {scoped.length === 0 && nextFolder
                        ? <button type="button" className="primary" onClick={() => setActiveFolder(nextFolder)}>Lanjut ke {folderLabel(nextFolder)}</button>
                        : scoped.length > 0
                        ? "Masih ada jenis lain di antrean, pindah lewat pilihan di atas."
                        : sourceFolders.length === 0
                          ? <>
                            <button type="button" className="primary" onClick={() => setAddOpen(true)}>Tambah folder</button>
                            <EmptyTools
                              cacheBytes={cache.cacheBytes}
                              confirmClear={cache.confirmClear}
                              clearing={cache.clearing}
                              onClearCache={cache.clearCache}
                            />
                          </>
                          : <>Klik &quot;Selesai&quot; untuk melihat hasil roll ini.</>}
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
            onToggleImmersive={toggleImmersive}
            onOpenFull={setFullViewPhoto}
          />
        </div>

        <aside className="side-panel">
          <SideQuickMenu
            undoMode={undoMode}
            onUndoMode={setUndoMode}
          />
          <div className="side-card">
            <div className="side-card-title">Sumber</div>
            <FolderSwitcher
              stats={folderStats(sourceFolders, queue, selectedPhotos)}
              active={activeFolder}
              disabled={isExiting || isProcessing}
              onSelect={setActiveFolder}
              onRemove={removeSourceFolder}
            />
          </div>

        </aside>
      </div>

      {edgeFlash && (
        <span
          key={edgeFlash.n}
          className={`decision-edge is-${edgeFlash.dir}`}
          aria-hidden="true"
        />
      )}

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

      {!immersive && (
        <button
          type="button"
          className={`finish-fab${selectedCount > 0 ? " is-ready" : ""}`}
          onClick={finishSorting}
          disabled={isProcessing}
          aria-label="Selesai, lanjut ke review"
          title={selectedCount > 0 ? `Selesai: review ${selectedCount} foto terpilih` : "Selesai"}
        >
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </button>
      )}

      {/* PDF full viewer — dibuka dari tombol "Lihat PDF" */}
      <Presence show={shortcutsOpen}>
        <ShortcutsModal onClose={() => setShortcutsOpen(false)} />
      </Presence>

      <Presence show={addOpen}>
        <AddFolderDialog
          activeFolders={sourceFolders}
          onClose={() => setAddOpen(false)}
          onConfirm={(folders, subs) => {
            setAddOpen(false);
            if (addMode(sourceFolders.length) === "first") void startSorting(folders, subs);
            else void addFolderWhileSorting(folders, subs);
          }}
        />
      </Presence>

      <Presence show={infoOpen && !!visibleQueue[0]} ms={160}>
        {visibleQueue[0] ? <InfoPanel photo={visibleQueue[0]} folders={sourceFolders} /> : null}
      </Presence>

      {viewerOverlays}

      {/* Lightbox: a larger look at a photo picked from the tray dropdown. */}
      <Presence show={!!viewingPhoto}>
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
      </Presence>
    </div>
  );
}

// --- small inline glyphs, so the setup screen doesn't need an icon library ---

// A dial-style progress ring for the done screen: an inner arc plus a bezel
// of tick marks (like a light-meter or a film-advance dial) that light up
// as the fill count goes up, so it reads as a physical instrument rather
// than a generic loading ring.

export default App;

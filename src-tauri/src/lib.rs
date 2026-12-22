use serde::{Deserialize, Serialize};
mod cache;

// Batasi jumlah sips/generate preview yang jalan BERSAMAAN.
// Current-photo request tidak lewat semaphore ini (prioritas tinggi),
// tapi prefetch (foto di belakang) wajib antre lewat semaphore supaya
// tidak menyaturasi thread pool dan bikin request current ikut ngantre.
static PREVIEW_SEMAPHORE: std::sync::OnceLock<std::sync::Arc<std::sync::atomic::AtomicUsize>> =
    std::sync::OnceLock::new();
const MAX_CONCURRENT_PREFETCH: usize = 2;

struct PrefetchGuard;
impl Drop for PrefetchGuard {
    fn drop(&mut self) {
        release_prefetch_slot();
    }
}
fn scopeguard_release() -> PrefetchGuard {
    PrefetchGuard
}

fn acquire_prefetch_slot() -> bool {
    let sem = PREVIEW_SEMAPHORE.get_or_init(|| std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0)));
    let current = sem.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    if current >= MAX_CONCURRENT_PREFETCH {
        sem.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
        false
    } else {
        true
    }
}

fn release_prefetch_slot() {
    if let Some(sem) = PREVIEW_SEMAPHORE.get() {
        sem.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}
use cache::{CacheIndex, PREVIEW_VERSION};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use base64::{engine::general_purpose, Engine as _};

#[derive(Serialize, Clone)]
struct PhotoEntry {
    path: String,
    name: String,
    kind: String, // "image" | "pdf" | "video"
}

const RAW_HEIC_EXT: &[&str] = &[
    "heic", "heif", "heics", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng",
    "orf", "rw2", "rwl", "raf", "pef", "srw", "3fr", "erf", "mrw", "kdc", "dcr", "raw",
    "gpr", "x3f",
];
const STANDARD_EXT: &[&str] = &[
    "jpg", "jpeg", "jfif", "png", "tiff", "tif", "bmp", "webp", "gif", "jp2", "psd", "ico",
    "tga",
];
const VIDEO_EXT: &[&str] = &[
    "mp4", "mov", "m4v", "avi", "mkv", "webm", "mpg", "mpeg", "3gp", "wmv", "flv", "mts",
    "m2ts", "ogv",
];

fn kind_for_ext(ext: &str) -> Option<&'static str> {
    if STANDARD_EXT.contains(&ext) || RAW_HEIC_EXT.contains(&ext) {
        Some("image")
    } else if VIDEO_EXT.contains(&ext) {
        Some("video")
    } else {
        None
    }
}

// Isi folder; kalau recursive, termasuk subfolder. Folder tersembunyi dan library dilewati.
fn media_files(dir: &Path, recursive: bool) -> Result<Vec<PathBuf>, String> {
    fs::read_dir(dir).map_err(|e| e.to_string())?;
    let skip = |name: &str| {
        let n = name.to_lowercase();
        n.starts_with('.') || [".photoslibrary", ".lrdata", ".app"].iter().any(|x| n.ends_with(x))
    };
    Ok(walkdir::WalkDir::new(dir)
        .min_depth(1)
        .max_depth(if recursive { usize::MAX } else { 1 })
        .into_iter()
        .filter_entry(|e| !(e.file_type().is_dir() && skip(&e.file_name().to_string_lossy())))
        .filter_map(|e| e.ok())
        .map(|e| e.into_path())
        .collect())
}

// 1. List semua foto + PDF + video di folder yang dipilih
#[tauri::command]
fn list_photos(folder: String, recursive: Option<bool>) -> Result<Vec<PhotoEntry>, String> {
    let mut entries: Vec<PhotoEntry> = Vec::new();
    let dir = Path::new(&folder);

    if !dir.is_dir() {
        return Err("Folder tidak valid".into());
    }

    for path in media_files(dir, recursive.unwrap_or(false))? {
        if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                let ext_lower = ext.to_lowercase();
                if let Some(kind) = kind_for_ext(&ext_lower) {
                    entries.push(PhotoEntry {
                        path: path.to_string_lossy().to_string(),
                        name: path
                            .file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .to_string(),
                        kind: kind.to_string(),
                    });
                }
            }
        }
    }

    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

#[derive(Serialize, Clone)]
struct MediaIndexEntry {
    path: String,
    name: String,
    kind: String,
    size: u64,
    modified: u64,
    // true jika sudah ada entry cache valid untuk file ini (size, modified,
    // dan preview_version cocok). STEP 3 hanya MENANDAI ini — belum
    // men-generate preview untuk yang false (itu tugas STEP 5).
    cached: bool,
}

// Scan folder + tandai per-file apakah preview-nya sudah valid di cache
// disk. Tidak men-generate apa pun di sini — murni membaca metadata file
// dan membandingkan dengan index.json yang ada.
#[tauri::command]
fn scan_media(folder: String, app: AppHandle, recursive: Option<bool>) -> Result<Vec<MediaIndexEntry>, String> {
    let dir = Path::new(&folder);
    if !dir.is_dir() {
        return Err("Folder tidak valid".into());
    }

    let index: CacheIndex = cache::load_index(&app);
    let mut entries: Vec<MediaIndexEntry> = Vec::new();

    for path in media_files(dir, recursive.unwrap_or(false))? {
        if !path.is_file() {
            continue;
        }
        let ext = match path.extension().and_then(|e| e.to_str()) {
            Some(e) => e.to_lowercase(),
            None => continue,
        };
        let kind = match kind_for_ext(&ext) {
            Some(k) => k,
            None => continue,
        };

        let metadata = fs::metadata(&path).map_err(|e| e.to_string())?;
        let size = metadata.len();
        let modified = metadata
            .modified()
            .ok()
            .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let path_str = path.to_string_lossy().to_string();
        let cached = index
            .get(&path_str)
            .map(|e| {
                e.size == size && e.modified == modified && e.preview_version == PREVIEW_VERSION
            })
            .unwrap_or(false);

        entries.push(MediaIndexEntry {
            path: path_str,
            name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
            kind: kind.to_string(),
            size,
            modified,
            cached,
        });
    }

    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

// 2. Generate preview base64 JPG.
//    PDF dan video TIDAK direct render di sini — itu tugas PdfViewer /
//    VideoViewer di frontend (pdfjs-dist / convertFileSrc). Fungsi ini
//    mengembalikan error khusus supaya App.tsx skip stack-preview untuk
//    keduanya dan biarkan komponen viewer masing-masing yang menangani.
#[tauri::command(async)]
fn get_preview(path: String, app: AppHandle, is_prefetch: Option<bool>, background: Option<bool>) -> Result<String, String> {
    // Kalau ini prefetch (bukan foto current), antre lewat semaphore.
    // Retry singkat dengan backoff kecil -- kalau tetap penuh, biarkan
    // request ini gagal-lembut supaya tidak numpuk; frontend akan
    // retry sendiri di render berikutnya (index berubah lagi).
    let is_prefetch = is_prefetch.unwrap_or(false);
    // Batas prefetch bersifat lunak: kalau slot tetap penuh, lanjut tanpa slot
    // (bukan gagal), supaya foto tidak ditandai "preview tidak tersedia".
    let mut got_slot = false;
    if is_prefetch {
        for _ in 0..=20 {
            if acquire_prefetch_slot() {
                got_slot = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
    }
    let _guard = got_slot.then(|| scopeguard_release());

    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if VIDEO_EXT.contains(&ext.as_str()) {
        return Err("VIDEO_PREVIEW_UNSUPPORTED".into());
    }

    // --- Metadata file saat ini, dipakai untuk validasi cache ---
    let metadata = fs::metadata(p).map_err(|e| e.to_string())?;
    let size = metadata.len();
    let modified = metadata
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    // --- Cek disk cache dulu sebelum generate ulang ---
    let index = cache::load_index(&app);
    if let Some(entry) = index.get(&path) {
        if entry.size == size
            && entry.modified == modified
            && entry.preview_version == PREVIEW_VERSION
        {
            if let Ok(thumb) = cache::thumb_path(&app, &path) {
                if thumb.exists() {
                    return Ok(thumb.to_string_lossy().to_string());
                }
                // Index bilang valid tapi file thumbnail hilang (mis.
                // dihapus manual) -> jangan error, jatuh ke generate ulang.
            }
        }
    }

    // --- Cache miss / invalid: generate preview ---
    // Semua ekstensi (termasuk JPG) lewat sips: resize + kompresi ke JPG.
    // Input asli TIDAK PERNAH ditimpa -- sips selalu menulis ke --out (file temp).
    let thumb = cache::thumb_path(&app, &path)?;
    let uniq = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp = thumb.with_extension(format!("{}.part.jpg", uniq));

    // -Z 2048          -> sisi terpanjang max 2048px
    // -s formatOptions -> JPEG 80%
    // Input asli TIDAK PERNAH ditimpa; hasil ditulis ke file .part lalu di-rename.
    #[cfg(target_os = "macos")]
    {
        // Mode latar: prioritas CPU paling rendah supaya kartu yang sedang dilihat didahulukan.
        let mut cmd = if background.unwrap_or(false) {
            let mut c = Command::new("nice");
            c.args(["-n", "19", "sips"]);
            c
        } else {
            Command::new("sips")
        };
        let output = cmd
            .args([
                "-Z",
                "2048",
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                "80",
                path.as_str(),
                "--out",
            ])
            .arg(&tmp)
            .output()
            .map_err(|e| format!("Gagal menjalankan sips: {}", e))?;

        if !output.status.success() {
            let _ = fs::remove_file(&tmp);
            return Err(format!(
                "sips gagal convert: {}",
                String::from_utf8_lossy(&output.stderr)
            ));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = background;
        make_preview_portable(&path, &tmp).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e
        })?;
    }
    fs::rename(&tmp, &thumb).map_err(|e| e.to_string())?;

    let _ = cache::upsert_index(
        &app,
        path.clone(),
        cache::CacheEntry {
            hash: cache::hash_path(&path),
            size,
            modified,
            preview_version: PREVIEW_VERSION,
            kind: "image".to_string(),
        },
    );

    Ok(thumb.to_string_lossy().to_string())
}

// Non-macOS: preview JPEG 2048px lewat crate image (format umum saja).
#[cfg(all(not(target_os = "macos"), windows))]
fn make_preview_portable(src: &str, out: &Path) -> Result<(), String> {
    use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, ImageReader};
    let img = ImageReader::open(src)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .decode()
        .map_err(|e| format!("Format tidak didukung: {}", e))?;
    let img = if img.width().max(img.height()) > 2048 {
        img.resize(2048, 2048, FilterType::Triangle)
    } else {
        img
    };
    let file = fs::File::create(out).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    JpegEncoder::new_with_quality(&mut w, 80)
        .encode_image(&img.to_rgb8())
        .map_err(|e| e.to_string())
}

// Platform lain (Linux): belum didukung.
#[cfg(all(not(target_os = "macos"), not(windows)))]
fn make_preview_portable(_src: &str, _out: &Path) -> Result<(), String> {
    Err("Preview belum didukung di platform ini".to_string())
}

// App GUI macOS tidak mewarisi PATH shell, jadi cari ffmpeg di lokasi umum.
fn ffmpeg_bin() -> String {
    for c in [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ] {
        if Path::new(c).exists() {
            return c.to_string();
        }
    }
    #[cfg(windows)]
    for c in [
        "C:\\ffmpeg\\bin\\ffmpeg.exe",
        "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
        "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe",
    ] {
        if Path::new(c).exists() {
            return c.to_string();
        }
    }
    "ffmpeg".to_string()
}

// Nama cache dari path lengkap, supaya a.mp4 dan a.mov tidak saling menimpa.
fn video_thumb_name(path: &str) -> String {
    format!("{}.jpg", cache::hash_path(path))
}

// 2b. Generate thumbnail JPG dari video pakai ffmpeg (ambil 1 frame).
//     Beda dari get_preview: ini khusus video, dan mengembalikan error
//     yang jelas kalau ffmpeg tidak ada di sistem, supaya frontend bisa
//     fallback ke ikon generik tanpa nge-hang.
#[tauri::command(async)]
fn get_video_thumbnail(path: String, app: AppHandle) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if !VIDEO_EXT.contains(&ext.as_str()) {
        return Err("Bukan file video".into());
    }

    // Nama cache memuat ukuran dan waktu ubah: video berubah = thumbnail baru.
    let meta = fs::metadata(p).map_err(|e| e.to_string())?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = format!("{}_{}", meta.len(), modified);
    let cached = cache::cache_dir(&app)?
        .join("thumbs")
        .join(video_thumb_name(&path))
        .with_extension(format!("{}.jpg", key));
    let to_data_url = |bytes: Vec<u8>| {
        format!("data:image/jpeg;base64,{}", general_purpose::STANDARD.encode(bytes))
    };
    if let Ok(bytes) = fs::read(&cached) {
        if !bytes.is_empty() {
            return Ok(to_data_url(bytes));
        }
    }

    // Tulis ke file sementara dulu supaya cache tidak pernah setengah jadi.
    let uniq = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let out_path = cached.with_extension(format!("{}.part.jpg", uniq));

    // Ambil 1 frame di detik ke-1; kalau videonya lebih pendek, pakai frame pertama.
    let mut error = String::new();
    for seek in ["1", "0"] {
        let output = Command::new(ffmpeg_bin())
            .args(["-y", "-ss", seek, "-i", path.as_str(), "-frames:v", "1"])
            .args(["-vf", "scale='min(1280,iw)':-2", "-q:v", "3"])
            .arg(&out_path)
            .output()
            .map_err(|e| format!("Gagal menjalankan ffmpeg (apakah sudah terinstall?): {}", e))?;
        let made = fs::metadata(&out_path).map(|m| m.len() > 0).unwrap_or(false);
        if output.status.success() && made {
            error.clear();
            break;
        }
        error = String::from_utf8_lossy(&output.stderr).to_string();
    }
    if !error.is_empty() {
        let _ = fs::remove_file(&out_path);
        return Err(format!("ffmpeg gagal membuat thumbnail: {}", error));
    }

    let bytes = fs::read(&out_path).map_err(|e| e.to_string())?;
    fs::rename(&out_path, &cached).map_err(|e| e.to_string())?;
    Ok(to_data_url(bytes))
}

// true kalau `child` sama dengan atau berada di dalam `parent` (path dinormalkan).
fn is_inside(child: &Path, parent: &Path) -> bool {
    match (fs::canonicalize(child), fs::canonicalize(parent)) {
        (Ok(c), Ok(p)) => c.starts_with(p),
        _ => false,
    }
}

#[tauri::command]
fn dest_inside_source(source: String, dest: String) -> bool {
    is_inside(Path::new(&dest), Path::new(&source))
}

// 3. Pindahkan (move) foto/PDF/video yang dipilih ke folder tujuan
#[tauri::command]
fn move_photo(
    source: String,
    dest_folder: String,
    new_name: Option<String>,
) -> Result<String, String> {
    let src = Path::new(&source);
    let dest_dir = Path::new(&dest_folder);

    if !dest_dir.exists() {
        fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    }

    let orig_name = src
        .file_name()
        .ok_or_else(|| "Nama file tidak valid".to_string())?
        .to_string_lossy()
        .to_string();
    let chosen = match new_name.as_deref().map(str::trim) {
        Some(n) if !n.is_empty() => {
            if n.contains('/') || n.contains('\\') || n == "." || n == ".." {
                return Err("Nama file tidak valid".into());
            }
            n.to_string()
        }
        _ => orig_name,
    };
    let chosen_path = Path::new(&chosen);
    let stem = chosen_path
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let ext = chosen_path
        .extension()
        .map(|e| e.to_string_lossy().to_string());
    let dest_path = dest_dir.join(&chosen);

    let final_dest = if dest_path.exists() {
        let mut counter = 1;
        loop {
            let candidate_name = match &ext {
                Some(e) => format!("{}_{}.{}", stem, counter, e),
                None => format!("{}_{}", stem, counter),
            };
            let candidate = dest_dir.join(candidate_name);
            if !candidate.exists() {
                break candidate;
            }
            counter += 1;
        }
    } else {
        dest_path
    };

    fs::rename(src, &final_dest).map_err(|e| e.to_string())?;
    Ok(final_dest.to_string_lossy().to_string())
}

// 4. Export: salin / konversi JPG / bungkus ZIP ke folder tujuan.
#[derive(Deserialize)]
struct ExportItem {
    path: String,
    name: String,
}

#[derive(Serialize)]
struct ExportResult {
    output: String,
    ok: usize,
    failed: Vec<String>,
}

fn split_name(name: &str) -> (String, Option<String>) {
    let p = Path::new(name);
    (
        p.file_stem().unwrap_or_default().to_string_lossy().to_string(),
        p.extension().map(|e| e.to_string_lossy().to_string()),
    )
}

fn numbered(stem: &str, ext: &Option<String>, i: u32) -> String {
    match ext {
        Some(e) => format!("{}_{}.{}", stem, i, e),
        None => format!("{}_{}", stem, i),
    }
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = split_name(name);
    let mut i = 1;
    loop {
        let c = dir.join(numbered(&stem, &ext, i));
        if !c.exists() {
            return c;
        }
        i += 1;
    }
}

fn unique_entry(used: &mut std::collections::HashSet<String>, name: &str) -> String {
    let mut candidate = name.to_string();
    let (stem, ext) = split_name(name);
    let mut i = 1;
    while used.contains(&candidate) {
        candidate = numbered(&stem, &ext, i);
        i += 1;
    }
    used.insert(candidate.clone());
    candidate
}

fn safe_component(s: &str) -> Result<String, String> {
    let t = s.trim();
    if t.is_empty() || t.contains('/') || t.contains('\\') || t == "." || t == ".." {
        return Err("Nama tidak valid".into());
    }
    Ok(t.to_string())
}

// Pindahkan file: rename; kalau beda disk, salin, verifikasi, baru hapus yang lama.
fn move_file(src: &str, dst: &Path) -> Result<(), String> {
    // Jangan pernah menimpa file yang sudah ada.
    if dst.exists() {
        return Err("File tujuan sudah ada".into());
    }
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    copy_verified_then_remove(src, dst)
}

// File asli hanya dihapus kalau salinannya identik per byte.
fn copy_verified_then_remove(src: &str, dst: &Path) -> Result<(), String> {
    if dst.exists() {
        return Err("File tujuan sudah ada".into());
    }
    let result = (|| -> Result<(), String> {
        fs::copy(src, dst).map_err(|e| e.to_string())?;
        // Paksa data tertulis ke disk sebelum file asli dihapus.
        #[cfg(unix)]
        fs::File::open(dst)
            .and_then(|f| f.sync_all())
            .map_err(|e| e.to_string())?;
        let mut a = fs::File::open(src).map_err(|e| e.to_string())?;
        let mut b = fs::File::open(dst).map_err(|e| e.to_string())?;
        streams_equal(&mut a, &mut b)?;
        fs::remove_file(src).map_err(|e| e.to_string())
    })();
    // Gagal di tahap mana pun: buang salinan, file asli tetap ada.
    if result.is_err() && Path::new(src).exists() {
        let _ = fs::remove_file(dst);
    }
    result
}

// Bandingkan dua aliran data sampai habis. Err berisi alasan kalau berbeda.
fn streams_equal<A: std::io::Read, B: std::io::Read>(a: &mut A, b: &mut B) -> Result<(), String> {
    let mut ba = vec![0u8; 256 * 1024];
    let mut bb = vec![0u8; 256 * 1024];
    loop {
        let na = read_full(a, &mut ba)?;
        let nb = read_full(b, &mut bb)?;
        if na != nb || ba[..na] != bb[..nb] {
            return Err("isi berbeda dari file asli".into());
        }
        if na == 0 {
            return Ok(());
        }
    }
}

fn read_full<R: std::io::Read>(r: &mut R, buf: &mut [u8]) -> Result<usize, String> {
    let mut n = 0;
    while n < buf.len() {
        match r.read(&mut buf[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(n)
}

// Baca ulang ZIP dan cocokkan tiap entri dengan file aslinya (urutan sama dengan `moves`).
fn verify_zip(zip_path: &Path, moves: &[(String, String)]) -> Vec<Result<(), String>> {
    let fail_all = |msg: String| -> Vec<Result<(), String>> {
        moves.iter().map(|_| Err(msg.clone())).collect()
    };
    let file = match fs::File::open(zip_path) {
        Ok(f) => f,
        Err(e) => return fail_all(format!("ZIP tidak bisa dibuka: {}", e)),
    };
    let mut ar = match zip::ZipArchive::new(file) {
        Ok(a) => a,
        Err(e) => return fail_all(format!("ZIP tidak terbaca: {}", e)),
    };
    moves
        .iter()
        .map(|(src, entry_name)| -> Result<(), String> {
            let mut entry = ar
                .by_name(entry_name)
                .map_err(|e| format!("entri tidak ditemukan: {}", e))?;
            let want = fs::metadata(src).map_err(|e| e.to_string())?.len();
            if entry.size() != want {
                return Err(format!("ukuran berbeda ({} vs {})", entry.size(), want));
            }
            let mut orig = fs::File::open(src).map_err(|e| e.to_string())?;
            streams_equal(&mut entry, &mut orig)
        })
        .collect()
}

// Tolak nama yang bisa keluar dari folder tujuan atau membuat file tersembunyi.
fn check_export_name(name: &str, src: &str) -> Result<(), String> {
    let original = Path::new(src).file_name().and_then(|n| n.to_str());
    if name.trim().is_empty()
        || name.contains(['/', '\\', '\0'])
        || name == "."
        || name == ".."
        || (name.starts_with('.') && original != Some(name))
    {
        return Err("Nama file tidak valid".into());
    }
    Ok(())
}

// Foto/video sudah terkompresi: simpan apa adanya supaya cepat.
fn export_zip_options() -> zip::write::SimpleFileOptions {
    zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)
}

#[tauri::command(async)]
fn export_files(
    app: AppHandle,
    items: Vec<ExportItem>,
    dest_folder: String,
    new_folder: Option<String>,
    mode: String,
    zip_name: Option<String>,
) -> Result<ExportResult, String> {
    // Tujuan tidak boleh di dalam folder asal file (hasil export akan terbaca lagi).
    for it in &items {
        if let Some(dir) = Path::new(&it.path).parent() {
            if is_inside(Path::new(&dest_folder), dir) {
                return Err("Folder tujuan berada di dalam folder sumber. Pilih folder lain.".into());
            }
        }
    }
    let mut target = PathBuf::from(&dest_folder);
    if let Some(f) = new_folder.as_deref() {
        if !f.trim().is_empty() {
            target = target.join(safe_component(f)?);
        }
    }
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;

    let mut failed: Vec<String> = Vec::new();
    let mut ok = 0usize;
    let output: String;
    let mut moves: Vec<(String, String)> = Vec::new();
    let mut zip_out: Option<String> = None;
    let mut mtimes: Vec<u64> = Vec::new();

    if mode == "zip" {
        let base = match zip_name.as_deref().map(str::trim) {
            Some(n) if !n.is_empty() => safe_component(n)?,
            _ => "Selecta-export".to_string(),
        };
        let file_name = if base.to_lowercase().ends_with(".zip") {
            base
        } else {
            format!("{}.zip", base)
        };
        let zip_path = unique_path(&target, &file_name);
        let file = fs::File::create(&zip_path).map_err(|e| e.to_string())?;
        let mut writer = zip::ZipWriter::new(file);
        let opts = export_zip_options();
        let mut used: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut zipped: Vec<String> = Vec::new();
        for (i, it) in items.iter().enumerate() {
            let _ = app.emit("export-progress", (i + 1, items.len()));
            let mut aborted: Result<(), String> = Ok(());
            let res: Result<String, String> = (|| {
                check_export_name(&it.name, &it.path)?;
                // Buka file dulu, supaya kegagalan tidak meninggalkan entri kosong.
                let mut f = fs::File::open(&it.path).map_err(|e| e.to_string())?;
                let len = f.metadata().map_err(|e| e.to_string())?.len();
                let entry = unique_entry(&mut used, &it.name);
                writer
                    .start_file(entry.clone(), opts.large_file(len >= 0xF000_0000))
                    .map_err(|e| e.to_string())?;
                if let Err(e) = std::io::copy(&mut f, &mut writer) {
                    aborted = writer.abort_file().map_err(|a| a.to_string());
                    return Err(e.to_string());
                }
                Ok(entry)
            })();
            // Kalau entri rusak tidak bisa dibuang, hentikan sebelum file asli dihapus.
            aborted?;
            match res {
                Ok(entry) => {
                    ok += 1;
                    zipped.push(it.path.clone());
                    let secs = fs::metadata(&it.path)
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    mtimes.push(secs);
                    moves.push((it.path.clone(), entry));
                }
                Err(e) => failed.push(format!("{}: {}", it.name, e)),
            }
        }
        writer.finish().map_err(|e| e.to_string())?;
        // ZIP sudah jadi. Baca ulang dan bandingkan dengan file asli SEBELUM
        // menghapus apa pun; yang tidak lolos tetap dipertahankan.
        // 0 = semua file sudah masuk ZIP, sekarang diverifikasi.
        let _ = app.emit("export-progress", (0, items.len()));
        let verified = verify_zip(&zip_path, &moves);
        let safe: Vec<usize> = (0..moves.len()).filter(|&i| verified[i].is_ok()).collect();
        if !safe.is_empty() {
            let log = serde_json::json!({
                "mode": mode,
                "byName": true,
                "zip": zip_path.to_string_lossy(),
                "moves": safe.iter().map(|&i| &moves[i]).collect::<Vec<_>>(),
                "mtimes": safe.iter().map(|&i| mtimes[i]).collect::<Vec<_>>(),
            });
            write_export_log(&app, &log.to_string())?;
        }
        let mut keep: Vec<bool> = Vec::with_capacity(moves.len());
        for (i, (src, _)) in moves.iter().enumerate() {
            match &verified[i] {
                Ok(()) => {
                    keep.push(true);
                    if let Err(e) = fs::remove_file(src) {
                        failed.push(format!("{}: gagal menghapus asli: {}", src, e));
                    }
                }
                Err(e) => {
                    keep.push(false);
                    ok = ok.saturating_sub(1);
                    failed.push(format!(
                        "{}: verifikasi ZIP gagal, file asli dipertahankan ({})",
                        src, e
                    ));
                }
            }
        }
        // Yang tidak lolos tidak boleh masuk log undo.
        let mut idx = 0;
        moves.retain(|_| {
            let k = keep[idx];
            idx += 1;
            k
        });
        let mut idx = 0;
        mtimes.retain(|_| {
            let k = keep[idx];
            idx += 1;
            k
        });
        output = zip_path.to_string_lossy().to_string();
        zip_out = Some(output.clone());
    } else {
        for (i, it) in items.iter().enumerate() {
            let _ = app.emit("export-progress", (i + 1, items.len()));
            let res: Result<(), String> = (|| {
                check_export_name(&it.name, &it.path)?;
                let out = unique_path(&target, &it.name);
                move_file(&it.path, &out)?;
                moves.push((it.path.clone(), out.to_string_lossy().to_string()));
                let log = serde_json::json!({ "mode": mode, "byName": true, "zip": null, "moves": moves, "mtimes": [] });
                let _ = write_export_log(&app, &log.to_string());
                Ok(())
            })();
            match res {
                Ok(()) => ok += 1,
                Err(e) => failed.push(format!("{}: {}", it.name, e)),
            }
        }
        output = target.to_string_lossy().to_string();
    }

    if !moves.is_empty() {
        let log = serde_json::json!({
            "mode": mode,
            "byName": true,
            "zip": zip_out,
            "moves": moves,
            "mtimes": mtimes,
        });
        let _ = write_export_log(&app, &log.to_string());
    }
    Ok(ExportResult { output, ok, failed })
}

fn export_log_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = cache::cache_dir(app)?.join("export-logs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("last.json"))
}

fn write_export_log(app: &AppHandle, data: &str) -> Result<(), String> {
    write_atomic(&export_log_path(app)?, data)
}

// Tulis ke file sementara lalu rename, supaya log tidak pernah setengah jadi.
fn write_atomic(path: &Path, data: &str) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct UndoResult {
    restored: usize,
    failed: Vec<String>,
}

#[tauri::command]
fn has_export_log(app: AppHandle) -> bool {
    export_log_path(&app).map(|p| p.exists()).unwrap_or(false)
}

#[tauri::command]
fn undo_last_export(app: AppHandle) -> Result<UndoResult, String> {
    let lp = export_log_path(&app)?;
    let raw = fs::read_to_string(&lp).map_err(|_| "Tidak ada ekspor untuk dikembalikan".to_string())?;
    let v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let moves: Vec<(String, String)> = v["moves"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|m| Some((m[0].as_str()?.to_string(), m[1].as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default();
    let zip_path = v["zip"].as_str().map(|s| s.to_string());
    let mtimes: Vec<u64> = v["mtimes"]
        .as_array()
        .map(|a| a.iter().map(|x| x.as_u64().unwrap_or(0)).collect())
        .unwrap_or_default();
    let mut restored = 0usize;
    let mut failed: Vec<String> = Vec::new();

    let dest_for = |orig: &str| -> PathBuf {
        let o = Path::new(orig);
        let dir = o.parent().unwrap_or(Path::new("."));
        let name = o.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        unique_path(dir, &name)
    };

    if let Some(zp) = zip_path {
        match fs::File::open(&zp).map_err(|e| e.to_string()).and_then(|f| zip::ZipArchive::new(f).map_err(|e| e.to_string())) {
            Ok(mut ar) => {
                // entri ZIP berurutan sama dengan urutan moves
                for (i, (orig, dst)) in moves.iter().enumerate() {
                    let res: Result<(), String> = (|| {
                        // Log lama belum punya "byName", jadi tetap pakai urutan.
                        let mut entry = if v["byName"].as_bool().unwrap_or(false) {
                            ar.by_name(dst)
                        } else {
                            ar.by_index(i)
                        }
                        .map_err(|e| e.to_string())?;
                        let out = dest_for(orig);
                        let mut f = fs::File::create(&out).map_err(|e| e.to_string())?;
                        let want = entry.size();
                        let copied = match std::io::copy(&mut entry, &mut f) {
                            Ok(n) => n,
                            Err(e) => {
                                drop(f);
                                let _ = fs::remove_file(&out);
                                return Err(e.to_string());
                            }
                        };
                        if copied != want {
                            drop(f);
                            let _ = fs::remove_file(&out);
                            return Err("ukuran hasil pemulihan tidak cocok".into());
                        }
                        if let Some(&secs) = mtimes.get(i) {
                            if secs > 0 {
                                let _ = f.set_modified(
                                    UNIX_EPOCH + std::time::Duration::from_secs(secs),
                                );
                            }
                        }
                        Ok(())
                    })();
                    match res {
                        Ok(()) => restored += 1,
                        Err(e) => failed.push(format!("{}: {}", orig, e)),
                    }
                }
                if failed.is_empty() {
                    let _ = fs::remove_file(&zp);
                }
            }
            Err(e) => failed.push(format!("ZIP tidak bisa dibuka: {}", e)),
        }
    } else {
        for (orig, dst) in &moves {
            if !Path::new(dst).exists() {
                failed.push(format!("{}: file hasil sudah tidak ada", dst));
                continue;
            }
            match move_file(dst, &dest_for(orig)) {
                Ok(()) => restored += 1,
                Err(e) => failed.push(format!("{}: {}", dst, e)),
            }
        }
    }
    if failed.is_empty() {
        let _ = fs::remove_file(&lp);
    }
    Ok(UndoResult { restored, failed })
}

// 5. Gambar resolusi penuh untuk mode zoom (tanpa penurunan kualitas).
//    Format yang dipahami WebView dipakai langsung; selebihnya dikonversi
//    ke PNG lossless dan di-cache.
/// Versi "layar" untuk foto beresolusi tinggi: sisi terpanjang max 2560px,
/// disimpan di cache/screen. Foto yang sudah kecil memakai get_full_image.
/// File asli tidak pernah ditimpa (sips menulis ke --out).
#[tauri::command]
fn get_screen_image(path: String, app: AppHandle) -> Result<String, String> {
    // Kualitas maksimal: tanpa resize dan tanpa kompresi lossy.
    // JPG/PNG/WebP dipakai langsung; HEIC/RAW/TIFF jadi PNG lossless.
    get_full_image(path, app)
}

#[tauri::command]
fn get_full_image(path: String, app: AppHandle) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ["jpg", "jpeg", "png", "bmp", "gif", "webp"].contains(&ext.as_str()) {
        return Ok(path);
    }
    let meta = fs::metadata(p).map_err(|e| e.to_string())?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dir = cache::cache_dir(&app)?.join("full");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let out = dir.join(format!(
        "{}_{}_{}.png",
        cache::hash_path(&path),
        meta.len(),
        modified
    ));
    if out.exists() {
        return Ok(out.to_string_lossy().to_string());
    }
    #[cfg(target_os = "macos")]
    {
        let res = Command::new("sips")
            .args(["-s", "format", "png"])
            .arg(&path)
            .arg("--out")
            .arg(&out)
            .output()
            .map_err(|e| format!("Gagal menjalankan sips: {}", e))?;
        if !res.status.success() {
            let _ = fs::remove_file(&out);
            return Err(String::from_utf8_lossy(&res.stderr).to_string());
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        convert_to_png_portable(&path, &out).map_err(|e| {
            let _ = fs::remove_file(&out);
            e
        })?;
    }
    Ok(out.to_string_lossy().to_string())
}

#[cfg(windows)]
fn convert_to_png_portable(src: &str, out: &Path) -> Result<(), String> {
    use image::ImageReader;
    let img = ImageReader::open(src)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .decode()
        .map_err(|e| format!("Format tidak didukung: {}", e))?;
    img.save_with_format(out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())
}

#[cfg(all(not(target_os = "macos"), not(windows)))]
fn convert_to_png_portable(_src: &str, _out: &Path) -> Result<(), String> {
    Err("Konversi belum didukung di platform ini".to_string())
}

#[derive(Serialize)]
struct FileInfo {
    size: u64,
    modified: u64,
    width: Option<u64>,
    height: Option<u64>,
}

// Info singkat satu file: ukuran, tanggal ubah, dan resolusi (gambar saja).
#[tauri::command]
fn get_file_info(path: String) -> Result<FileInfo, String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let ext = Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mut width = None;
    let mut height = None;
    #[cfg(windows)]
    if kind_for_ext(&ext) == Some("image") {
        if let Ok((w, h)) = image::image_dimensions(&path) {
            width = Some(w as u64);
            height = Some(h as u64);
        }
    }
    #[cfg(target_os = "macos")]
    if kind_for_ext(&ext) == Some("image") {
        if let Ok(out) = Command::new("sips")
            .args(["-g", "pixelWidth", "-g", "pixelHeight"])
            .arg(&path)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            let read = |key: &str| -> Option<u64> {
                text.lines()
                    .find(|l| l.trim_start().starts_with(key))
                    .and_then(|l| l.split(':').nth(1))
                    .and_then(|v| v.trim().parse::<u64>().ok())
            };
            width = read("pixelWidth");
            height = read("pixelHeight");
        }
    }
    Ok(FileInfo { size: meta.len(), modified, width, height })
}

// Pangkas cache thumbnail ke batas ukuran (LRU). Berjalan di thread terpisah.
#[tauri::command]
async fn trim_cache(max_bytes: u64, app: AppHandle) -> Result<cache::TrimReport, String> {
    tauri::async_runtime::spawn_blocking(move || cache::trim_thumbs(&app, max_bytes))
        .await
        .map_err(|e| e.to_string())?
}

// Laporan ukuran cache (read-only), dipakai tombol "Bersihkan cache".
#[tauri::command]
fn get_cache_size(app: AppHandle) -> Result<cache::CacheSizeReport, String> {
    cache::size_report(&app)
}

// 6. Sesi: simpan / baca / hapus pilihan yang belum diekspor.
fn session_file(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    let dir = cache::cache_dir(app)?.join("sessions");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{}.json", cache::hash_path(key))))
}

#[tauri::command]
fn save_session(key: String, data: String, app: AppHandle) -> Result<(), String> {
    let f = session_file(&app, &key)?;
    let tmp = f.with_extension("tmp");
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_session(key: String, app: AppHandle) -> Result<Option<String>, String> {
    let f = session_file(&app, &key)?;
    Ok(fs::read_to_string(f).ok())
}

#[tauri::command]
fn clear_session(key: String, app: AppHandle) -> Result<(), String> {
    let f = session_file(&app, &key)?;
    let _ = fs::remove_file(f);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            list_photos,
            get_preview,
            get_video_thumbnail,
            move_photo,
            scan_media,
            export_files,
            dest_inside_source,
            has_export_log,
            undo_last_export,
            save_session,
            load_session,
            clear_session,
            get_full_image,
            get_screen_image,
            get_cache_size,
            trim_cache,
            get_file_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::io::{Read, Write};

    // Folder sementara yang dibersihkan otomatis.
    struct Tmp(PathBuf);
    impl Tmp {
        fn new(tag: &str) -> Tmp {
            let n = std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let p = std::env::temp_dir().join(format!(
                "selecta-test-{}-{}-{}",
                tag,
                std::process::id(),
                n
            ));
            fs::create_dir_all(&p).unwrap();
            Tmp(p)
        }
        fn file(&self, name: &str, data: &[u8]) -> String {
            let p = self.0.join(name);
            fs::write(&p, data).unwrap();
            p.to_string_lossy().to_string()
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn make_zip(zip_path: &Path, entries: &[(&str, &[u8])]) {
        let f = fs::File::create(zip_path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            w.start_file(*name, opts).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn pdf_is_no_longer_listed() {
        assert_eq!(kind_for_ext("pdf"), None);
        assert_eq!(kind_for_ext("jpg"), Some("image"));
        assert_eq!(kind_for_ext("mp4"), Some("video"));
    }

    #[test]
    fn video_thumbs_do_not_collide() {
        assert_ne!(video_thumb_name("/f/a.mp4"), video_thumb_name("/f/a.mov"));
        assert_ne!(video_thumb_name("/f/a.mp4"), video_thumb_name("/g/a.mp4"));
    }

    #[test]
    fn export_zip_stores_bytes_uncompressed() {
        let t = Tmp::new("stored");
        let zp = t.0.join("x.zip");
        let data = vec![7u8; 100_000];
        let mut w = zip::ZipWriter::new(fs::File::create(&zp).unwrap());
        w.start_file("a.jpg", export_zip_options()).unwrap();
        w.write_all(&data).unwrap();
        w.finish().unwrap();

        let mut ar = zip::ZipArchive::new(fs::File::open(&zp).unwrap()).unwrap();
        let mut entry = ar.by_name("a.jpg").unwrap();
        assert_eq!(entry.compressed_size(), data.len() as u64);
        let mut out = Vec::new();
        entry.read_to_end(&mut out).unwrap();
        assert_eq!(out, data);
    }

    #[test]
    fn write_atomic_replaces_and_leaves_no_temp() {
        let t = Tmp::new("atomic");
        let log = t.0.join("last.json");
        write_atomic(&log, "satu").unwrap();
        write_atomic(&log, "dua").unwrap();
        assert_eq!(fs::read_to_string(&log).unwrap(), "dua");
        assert!(!log.with_extension("tmp").exists());
    }

    #[test]
    fn media_files_respects_recursive_and_skips_hidden() {
        let t = Tmp::new("walk");
        t.file("a.jpg", b"1");
        for d in ["sub", ".hidden", "X.photoslibrary"] {
            fs::create_dir_all(t.0.join(d)).unwrap();
            fs::write(t.0.join(d).join("b.jpg"), b"2").unwrap();
        }
        let count = |r| media_files(&t.0, r).unwrap().iter().filter(|p| p.is_file()).count();
        assert_eq!(count(false), 1);
        assert_eq!(count(true), 2);
    }

    #[test]
    fn is_inside_detects_nesting_and_tricks() {
        let t = Tmp::new("inside");
        let sub = t.0.join("a").join("b");
        fs::create_dir_all(&sub).unwrap();
        let other = t.0.join("lain");
        fs::create_dir_all(&other).unwrap();
        assert!(is_inside(&sub, &t.0.join("a")));
        assert!(is_inside(&t.0.join("a"), &t.0.join("a")));
        assert!(is_inside(&sub.join("..").join("b"), &t.0.join("a")));
        assert!(!is_inside(&other, &t.0.join("a")));
        assert!(!is_inside(&t.0.join("a"), &sub));
        assert!(!is_inside(&t.0.join("tidak-ada"), &t.0.join("a")));
    }

    #[test]
    fn split_and_number_names() {
        assert_eq!(
            split_name("IMG_1.jpg"),
            ("IMG_1".to_string(), Some("jpg".to_string()))
        );
        assert_eq!(split_name("README"), ("README".to_string(), None));
        assert_eq!(numbered("a", &Some("jpg".to_string()), 2), "a_2.jpg");
        assert_eq!(numbered("a", &None, 2), "a_2");
    }

    #[test]
    fn unique_entry_never_repeats() {
        let mut used = HashSet::new();
        assert_eq!(unique_entry(&mut used, "a.jpg"), "a.jpg");
        assert_eq!(unique_entry(&mut used, "a.jpg"), "a_1.jpg");
        assert_eq!(unique_entry(&mut used, "a.jpg"), "a_2.jpg");
    }

    #[test]
    fn unique_path_does_not_overwrite() {
        let t = Tmp::new("uniq");
        t.file("a.jpg", b"1");
        assert_eq!(unique_path(&t.0, "a.jpg"), t.0.join("a_1.jpg"));
        assert_eq!(unique_path(&t.0, "b.jpg"), t.0.join("b.jpg"));
    }

    #[test]
    fn export_name_blocks_bad_names() {
        for bad in ["", "  ", ".", "..", "../x.jpg", "a/b.jpg", "a\\b.jpg", ".jpg"] {
            assert!(check_export_name(bad, "/f/IMG.jpg").is_err(), "{}", bad);
        }
    }

    #[test]
    fn export_name_allows_normal_and_original_names() {
        assert!(check_export_name("Liburan 1.jpg", "/f/IMG.jpg").is_ok());
        assert!(check_export_name("._IMG.jpg", "/f/._IMG.jpg").is_ok());
    }

    #[test]
    fn safe_component_blocks_traversal() {
        assert!(safe_component("../x").is_err());
        assert!(safe_component("..").is_err());
        assert!(safe_component("a/b").is_err());
        assert!(safe_component("a\\b").is_err());
        assert!(safe_component("   ").is_err());
        assert_eq!(safe_component(" ok ").unwrap(), "ok");
    }

    #[test]
    fn move_file_keeps_every_byte() {
        let t = Tmp::new("move");
        let data: Vec<u8> = (0..=255u8).cycle().take(300_000).collect();
        let src = t.file("a.bin", &data);
        let dst = t.0.join("b.bin");
        move_file(&src, &dst).unwrap();
        assert!(!Path::new(&src).exists());
        assert_eq!(fs::read(&dst).unwrap(), data);
    }

    #[test]
    fn copy_fallback_keeps_every_byte() {
        let t = Tmp::new("copy");
        let data: Vec<u8> = (0..=255u8).cycle().take(600_000).collect();
        let src = t.file("a.bin", &data);
        let dst = t.0.join("b.bin");
        copy_verified_then_remove(&src, &dst).unwrap();
        assert!(!Path::new(&src).exists());
        assert_eq!(fs::read(&dst).unwrap(), data);
    }

    #[test]
    fn move_never_overwrites() {
        let t = Tmp::new("nooverwrite");
        let src = t.file("a.jpg", b"baru");
        let dst = t.file("b.jpg", b"lama");
        assert!(move_file(&src, Path::new(&dst)).is_err());
        assert!(copy_verified_then_remove(&src, Path::new(&dst)).is_err());
        assert_eq!(fs::read(&src).unwrap(), b"baru");
        assert_eq!(fs::read(&dst).unwrap(), b"lama");
    }

    #[test]
    fn failed_copy_leaves_nothing_behind() {
        let t = Tmp::new("fail");
        let dst = t.0.join("b.jpg");
        let src = t.0.join("tidak-ada.jpg");
        assert!(copy_verified_then_remove(&src.to_string_lossy(), &dst).is_err());
        assert!(!dst.exists());
    }

    #[test]
    fn streams_equal_spots_one_changed_byte() {
        let a: Vec<u8> = (0..=255u8).cycle().take(600_000).collect();
        let mut b = a.clone();
        assert!(streams_equal(&mut &a[..], &mut &b[..]).is_ok());
        b[599_999] ^= 1;
        assert!(streams_equal(&mut &a[..], &mut &b[..]).is_err());
        b[599_999] ^= 1;
        b.pop();
        assert!(streams_equal(&mut &a[..], &mut &b[..]).is_err());
    }

    #[test]
    fn verify_zip_accepts_identical_files() {
        let t = Tmp::new("vok");
        let a = t.file("a.jpg", b"aaaa-aaaa");
        let b = t.file("b.jpg", b"bbbb");
        let zp = t.0.join("x.zip");
        make_zip(&zp, &[("a.jpg", &b"aaaa-aaaa"[..]), ("b.jpg", &b"bbbb"[..])]);
        let moves = vec![(a, "a.jpg".to_string()), (b, "b.jpg".to_string())];
        assert!(verify_zip(&zp, &moves).iter().all(|r| r.is_ok()));
    }

    #[test]
    fn verify_zip_flags_only_the_changed_file() {
        let t = Tmp::new("vbad");
        let a = t.file("a.jpg", b"aaaa");
        let b = t.file("b.jpg", b"bbbb");
        let zp = t.0.join("x.zip");
        make_zip(&zp, &[("a.jpg", &b"aaaa"[..]), ("b.jpg", &b"bbbb"[..])]);
        fs::write(&b, b"bbbX").unwrap(); // panjang sama, isi beda
        let moves = vec![(a, "a.jpg".to_string()), (b, "b.jpg".to_string())];
        let res = verify_zip(&zp, &moves);
        assert!(res[0].is_ok());
        assert!(res[1].is_err());
    }

    #[test]
    fn verify_zip_flags_size_mismatch_and_missing_entry() {
        let t = Tmp::new("vsize");
        let a = t.file("a.jpg", b"aaaa");
        let b = t.file("b.jpg", b"bbbb");
        let zp = t.0.join("x.zip");
        make_zip(&zp, &[("a.jpg", &b"aaaa"[..])]);
        fs::write(&a, b"aaaaaa").unwrap(); // ukuran beda
        let moves = vec![(a, "a.jpg".to_string()), (b, "b.jpg".to_string())];
        let res = verify_zip(&zp, &moves);
        assert!(res[0].is_err());
        assert!(res[1].is_err()); // entri b tidak ada di ZIP
    }

    #[test]
    fn verify_zip_fails_everything_when_zip_is_missing() {
        let t = Tmp::new("vnone");
        let a = t.file("a.jpg", b"aaaa");
        let moves = vec![(a, "a.jpg".to_string())];
        let res = verify_zip(&t.0.join("tidak-ada.zip"), &moves);
        assert!(res.iter().all(|r| r.is_err()));
    }

    // Menjaga asumsi di balik perbaikan bug undo: entri yang dibatalkan
    // tidak boleh menggeser nama entri sesudahnya.
    #[test]
    fn aborted_entry_does_not_shift_names() {
        let t = Tmp::new("abort");
        let zp = t.0.join("x.zip");
        let f = fs::File::create(&zp).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        w.start_file("a.jpg", opts).unwrap();
        w.write_all(b"AAA").unwrap();
        w.start_file("b.jpg", opts).unwrap();
        w.write_all(b"BB").unwrap();
        w.abort_file().unwrap();
        w.start_file("c.jpg", opts).unwrap();
        w.write_all(b"C").unwrap();
        w.finish().unwrap();

        let mut ar = zip::ZipArchive::new(fs::File::open(&zp).unwrap()).unwrap();
        assert_eq!(ar.len(), 2);
        assert!(ar.by_name("b.jpg").is_err());
        let mut s = String::new();
        ar.by_name("c.jpg").unwrap().read_to_string(&mut s).unwrap();
        assert_eq!(s, "C");
    }

    #[test]
    fn duplicate_names_restore_by_name() {
        let t = Tmp::new("dup");
        let mut used = HashSet::new();
        let n1 = unique_entry(&mut used, "IMG.jpg");
        let n2 = unique_entry(&mut used, "IMG.jpg");
        let zp = t.0.join("x.zip");
        make_zip(
            &zp,
            &[(n1.as_str(), &b"first"[..]), (n2.as_str(), &b"second"[..])],
        );
        let mut ar = zip::ZipArchive::new(fs::File::open(&zp).unwrap()).unwrap();
        let mut s = String::new();
        ar.by_name(&n2).unwrap().read_to_string(&mut s).unwrap();
        assert_eq!(s, "second");
    }
}

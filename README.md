# Selecta

Project gabut yang dibuat untuk memenuhi dan membantu jugak for idaman my kisah cewe gwej :3

Aplikasi desktop (Tauri + React) untuk menyortir foto dan video tanpa menurunkan kualitas file asli.

## Kebutuhan

- Node.js 22.12 atau lebih baru
- Rust (lewat rustup)
- macOS: Xcode Command Line Tools
- ffmpeg untuk thumbnail video (`brew install ffmpeg`)

## Menjalankan

```bash
npm install
npm run tauri dev     # mode pengembangan
npm run tauri build   # buat aplikasi
```

## Cara pakai

1. Pilih folder sumber.
2. Sortir: `←` lewati, `→` pilih, `⌫` batal, `F` layar penuh, `?` semua tombol.
3. Tinjau foto terpilih.
4. Ekspor dengan format asli atau ZIP.

## Keamanan file

- Ekspor **memindahkan** file dari folder sumber, baik format asli maupun ZIP.
- File tidak di-encode ulang. ZIP disimpan tanpa kompresi.
- Pindah antar disk dan isi ZIP diverifikasi per byte sebelum file asli dihapus.
- Ekspor terakhir bisa dikembalikan.
- Preview dan thumbnail hanya cache, bukan hasil ekspor.

## Platform

macOS adalah target utama. Di Windows, preview hanya untuk format umum (tanpa HEIC/RAW). Preview foto di Linux belum didukung.

## Tes

```bash
npm test
npx tsc --noEmit
cd src-tauri && cargo test
```

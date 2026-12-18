# Illustration Hero

Hero Home memakai satu lembar portofolio dua sisi di `frontend/src/features/experience/portfolio-sheet.tsx`. Sisi depan memuat nama dan grafis SVG. Sisi belakang memuat maksimal tiga proyek atau bidang kerja saat data proyek kosong. Klik, ketuk, Enter, atau Spasi untuk membalik lembar. Motion for React menghaluskan kemiringan saat mouse bergerak. Kemiringan awal lembar 5° ke kanan. CSS 3D membalik lembar tanpa WebGL. Saat reduced motion aktif, sisi berganti seketika.

Pratinjau WebKit sebelum perubahan arah kemiringan untuk [sampul terang](evidence/portfolio_sheet/front.png) dan [sisi belakang gelap tanpa data proyek](evidence/portfolio_sheet/reverse.png).

Latar kota di Home berjalan terpisah dari lembar tanpa karakter berjalan. Mobile tetap memakai skyline statis. Hero Blog memakai buku dua halaman di `frontend/src/app/blog/journal-book.tsx`. Tombol panah membalik lembar sesuai hasil pencarian dan kategori. Halaman kanan membuka artikel. [Ilustrasi ruang kerja](workstation_hero.md) adalah versi Home sebelumnya.

Riwayat Home: versi sebelumnya menampilkan karakter berjalan di depan kota/awan sesuai arah scroll. Lihat [Home walking scroll](walking_scroll.md) untuk aset, frame animasi, fallback, dan bukti terbaru. Deskripsi serta bukti di bawah mencatat implementasi ilustrasi sebelumnya; Ilustrasi portrait Blog berikut juga merupakan versi lama.

Home `/` dan daftar Blog `/blog` memakai ilustrasi manga halftone monokrom sebagai hero yang berubah menjadi latar saat di-scroll. Efek 2.5D memakai transform CSS; kedua hero tidak membuat canvas atau mengimpor renderer R3F. Detail artikel memakai sculpture yang sudah ada.

## Struktur dan perilaku

- `frontend/src/features/experience/illustration-hero.tsx`: gambar SSR, pointer tilt maksimal 2,5° dan offset pointer maksimal 5px khusus desktop.
- `frontend/src/features/experience/illustration-story.tsx`: satu pengendali scroll untuk transisi hero ke latar, perubahan komposisi per section, dan pengembalian ke hero saat reverse scroll.
- Background berupa pola titik CSS dan garis tipis. Gambar karakter memakai `object-contain`, sehingga rambut dan tangan tetap utuh.
- Mobile memakai transisi scroll dengan perpindahan lebih pendek, ukuran yang mengisi lebar viewport, rotasi lebih kecil, dan kontras lebih rendah. Pointer tilt memerlukan hover/fine pointer. Reduced motion, Save-Data, 2G/3G, dan offline memakai hero statis. Tab tersembunyi dan halaman offscreen menghentikan pembaruan. Perubahan kondisi saat sesi berjalan langsung diterapkan.
- RAF hanya dijadwalkan ketika pointer/scroll/ukuran berubah; ukuran section disimpan dan diukur ulang saat layout atau hasil pencarian berubah. Observer, listener, dan RAF dibersihkan saat unmount.
- `ProgressiveImage` memakai optimasi Next Image dengan ukuran responsif. Shimmer berhenti maksimal 8 detik; cached image, error, dan respons terlambat ditangani oleh komponen yang sama.
- Elemen gambar dan teks utama tersedia pada HTML server. Interaksi dekoratif tidak menambah tombol atau urutan fokus keyboard.

## Transisi per section

Scroll memakai aliran halaman yang sudah ada, tanpa snapping, hijacking, atau tambahan tinggi layar kosong. Ilustrasi melepas bingkai hero, membesar, lalu menurunkan kontras sebelum mencapai area baca. Setelah transisi, bagian bawah karakter menempel ke tepi bawah viewport melalui lapisan fixed. Posisi horizontal dan sudut berubah secara kontinu di antara komposisi; sebagian jarak scroll mempertahankan posisi agar tidak terus bergerak saat membaca.

Ukuran latar memakai ruang display penuh dengan batas horizontal 8px pada mobile / 16px desktop serta ruang kepala 72px / 96px. Margin putih asset dikompensasi menggunakan batas tinta dalam `illustration-story.tsx`, sehingga garis potong pinggang tersembunyi di tepi layar. Ukuran dan posisi juga memperhitungkan rotasi agar kepala serta tangan tetap utuh. Jangkar bawah tetap sama ketika footer masuk layar, saat resize, dan ketika VisualViewport berubah (misalnya keyboard atau orientasi perangkat).

| Bagian | Komposisi latar desktop |
| --- | --- |
| Hero → Projects / artikel utama | Ilustrasi membesar ke kanan, garis orbit mulai terlihat |
| About / kartu catatan berikutnya | Bergeser ke kiri, garis lingkaran lebih jelas |
| Tulisan / baris arsip berikutnya | Kembali ke kanan dengan skala besar yang tetap muat pada display |
| Experience | Komposisi kiri dengan kontras rendah |
| Contact | Menetap di kanan, sudut kembali lurus |

Dekorasi memakai salinan URL `currentSrc` yang sudah selesai dimuat pada hero. Tidak ada asset baru, resolusi unduhan tambahan, renderer, atau dependency tambahan. Salinan bersifat `aria-hidden` dan `pointer-events: none`, berada di belakang konten dan mengikuti viewport, termasuk saat footer terlihat. Seluruh konten tetap di atas dekorasi. Jika gambar belum selesai atau gagal, hero/fallback awal tetap tersedia.

Geometri diperbarui melalui ResizeObserver, perubahan isi hasil pencarian, pemuatan font, resize, dan pageshow. Scroll langsung ke anchor, reverse scroll, dan history restoration memakai posisi scroll aktual. Preferensi reduced motion mengembalikan hero statis sekaligus menyembunyikan seluruh latar bergerak.

Bukti transisi terkini: `docs/evidence/illustration_scroll/`, dibuat dengan `frontend/tests/browser/capture-illustration-story.mjs`. Screenshot pada folder `illustration_hero/` di bawah adalah baseline sebelum transisi per section.

- Rekaman: [Home](evidence/illustration_scroll/home-scroll.webm) dan [Blog](evidence/illustration_scroll/blog-scroll.webm).
- Transisi: [desktop](evidence/illustration_scroll/home-1440-light-transition.png) dan [mobile](evidence/illustration_scroll/home-390-light-transition.png).
- Komposisi per section: [Home dark](evidence/illustration_scroll/home-1440-dark-chapter.png), [Blog dark](evidence/illustration_scroll/blog-1440-dark-chapter.png), [kontak](evidence/illustration_scroll/home-1440-light-closing.png).
- Sebanyak 32 capture (dua route × desktop/mobile × light/dark × empat tahap) diperiksa: tidak ada overflow horizontal atau error browser. [Manifest capture](evidence/illustration_scroll/captures.json), [44 skenario browser](evidence/illustration_scroll/browser-tests.txt).

## Asset

File: [`manga-halftone.webp`](../frontend/public/illustrations/manga-halftone.webp), 1254×1254, 199.698 byte. Browser menerima ukuran lebih kecil melalui optimasi gambar Next.js. WebP dihasilkan dengan encoding kualitas 82 dari hasil imagegen; gambar asli hasil generasi tetap tersimpan di folder generated images lokal.

Gambar memiliki latar putih. Komposisi memakai CSS `multiply` pada light mode dan `screen` pada dark mode; gambar di dalamnya memakai `invert` khusus dark mode. Blending diterapkan di luar stacking context transform gambar agar latar persegi tidak terlihat. Filter hanya diterapkan pada ilustrasi ini.

Asset dibuat memakai **built-in imagegen**, dengan gambar referensi dari pengguna. Tulisan, emoji, bingkai layar, dan warna biru tidak dipakai. Prompt final:

```text
Edit this image into the final website asset. Preserve the manga character, face, hair, pose, outfit, crisp black ink and deliberate halftone shading. Replace ALL of the checkerboard background with perfectly flat, solid PURE WHITE (#FFFFFF), including all gaps around/between the arms and body. There must be NO checkerboard, grid, background texture, shadow, blue/color tint, text, or frame. White background is intentional; do not attempt to illustrate transparency. Give both fingertips a small white safety margin by fitting the whole character slightly inside the square canvas. Keep the figure large and centered, waist-up, both palms fully shown. Black and white editorial manga cutout on pristine white, not a mockup.
```

## Validasi

Suite `frontend/tests/browser/experience.spec.ts` menguji gambar Home/Blog serta mempertahankan pengujian R3F pada detail artikel. Capture terkini disimpan oleh `frontend/tests/browser/capture.mjs` ke `docs/evidence/illustration_hero/`; bukti redesign 3D sebelumnya tetap menjadi catatan historis.

| Pemeriksaan | Hasil |
| --- | --- |
| ESLint, TypeScript, production build | Lulus |
| Playwright Chromium | 44 skenario terverifikasi (36 regresi + 8 skenario scroll/viewport); satu capture diulang |
| Viewport | 360px, 390px, 768px, 1440px; landscape 844×390; light/dark |
| Interaksi | Pointer tilt/reset, keyboard, touch, reverse scroll, anchor dan history restoration |
| Ketahanan | Tanpa JavaScript, reduced motion, offline, Slow 3G, gambar 404/cached/terlambat dan batas shimmer 8 detik |
| Regresi Blog/artikel | Search, kategori tersimpan, cache, preview/share, TOC, copy kode, API timeout/503, slug hilang |
| Regresi scene artikel | WebGL tidak tersedia, chunk gagal/terlambat, context loss, resize dan reduced motion |
| Transisi section | Hero → latar → hero, perubahan komposisi, anchor langsung, resize, mobile, tab tersembunyi, filter Blog, dan history restoration |
| Jangkar viewport | Batas kepala/tangan dan ukuran besar pada lima ukuran layar; posisi bawah tetap saat pertengahan maupun akhir halaman |

Run produksi terakhir: 43 tes lulus langsung; tes Home 360px mengalami `Page.captureScreenshot: Unable to capture screenshot` dari Chromium. Tes yang sama dijalankan ulang secara terpisah dan lulus. Log run awal dan ulang disimpan bersama, tanpa mengubah assertion aplikasi.

Screenshot: [Home desktop](evidence/illustration_hero/home-opening.png), [Home mobile](evidence/illustration_hero/home-mobile.png), [Blog desktop](evidence/illustration_hero/blog-opening.png), [Blog dark](evidence/illustration_hero/blog-dark.png), [Blog mobile](evidence/illustration_hero/blog-mobile.png). Capture transisi dan akhir halaman tersedia di folder yang sama.

## Baseline transisi per section sebelum jangkar viewport

Production build, satu sampel per route dengan profil yang sama seperti baseline di bawah. [Data pengukuran](evidence/illustration_scroll/performance.json).

| Route | LCP | CLS | Interaksi sampel | JavaScript awal gzip | Tambahan dari hero sebelumnya |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 980ms | 0 | 128ms | 397.507 byte | +2.394 byte |
| Blog | 872ms | 0 | 80ms | 349.372 byte | +2.219 byte |
| Detail artikel | 1.172ms | 0 | 40ms | 457.951 byte | −146 byte |

Tidak ada dependency atau asset publik baru untuk transisi. Nilai interaksi ini merupakan sampel Event Timing, bukan INP lapangan. Capture dan rekaman membuktikan perilaku visual pada browser pengujian; pengujian GPU/baterai perangkat fisik belum dilakukan.

## Baseline build sebelum transisi per section

Satu sampel Chromium headless, viewport 390×844, CPU throttle 4×, latency 80ms, download 500.000 byte/detik, upload 125.000 byte/detik. Data lengkap: [performance.json](evidence/illustration_hero/performance.json), [scene-budgets.json](evidence/illustration_hero/scene-budgets.json), dan [log Playwright](evidence/illustration_hero/browser-tests.txt).

| Route | LCP | CLS | Interaksi sampel | JavaScript awal gzip | Selisih dari redesign 3D |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 908ms | 0 | 120ms | 395.113 byte | −1.888 byte |
| Blog | 856ms | 0 | 88ms | 347.153 byte | −1.359 byte |
| Detail artikel | 1.196ms | 0 | 32ms | 458.097 byte | −442 byte |

Home/Blog masing-masing memiliki 0 canvas dan 0 byte chunk renderer 3D. Ilustrasi yang dikirim pada capture desktop 1440px/DPR 1 berukuran 51.829 byte; ukuran unduhan dapat berbeda sesuai viewport/DPR. Detail artikel tetap memiliki satu canvas, 7 draw call, 900 triangle, dan chunk tertunda 240.968 byte gzip.

Perbandingan JavaScript memakai bukti redesign 3D terdahulu dengan profil pengujian yang sama. Durasi interaksi adalah sampel Event Timing (Search pada Home/Blog, kontrol lapisan pada artikel), bukan INP lapangan. Angka lab satu sampel tidak menjamin performa setiap koneksi atau perangkat.

Pengujian memakai fixture backend lokal, bukan isi CMS production. Perangkat fisik, GPU/baterai perangkat, dan CMS production belum termasuk validasi.

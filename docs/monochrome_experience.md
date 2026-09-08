# Monochrome Experience

Pembaruan: Home dan daftar Blog kini memakai [Illustration Hero](illustration_hero.md). Deskripsi dan bukti 3D Home/Blog di bawah merupakan baseline sebelumnya; sculpture pada detail artikel tetap berlaku.

Home, Blog, dan artikel memakai technical sculpture monochrome. Gambar konten tetap mempertahankan warna aslinya. Implementasi berada di `frontend/src/features/experience/`.

## Struktur

- Container 1152px hanya di `SiteShell` varian `experience`; isi artikel maksimal 72ch.
- R3F 9 + Three.js, geometri lokal dan instancing. Tidak ada scene Spline eksternal, model, HDR, atau font 3D yang perlu diunduh.
- CSS perspective adalah komposisi awal permanen; renderer dimuat setelah halaman siap dan scene terlihat. Native scroll mengendalikan pemisahan lapisan.
- Render on demand; berhenti ketika scene di luar viewport/tab tersembunyi. Kamera, listener, timer, dan resource GPU dibersihkan saat unmount.
- Label scramble 420ms; nama, judul, dan paragraf tetap berupa teks asli. Reduced motion berlaku saat sesi berjalan.
- Tombol lapisan/reset baru aktif setelah hydration agar sentuhan pertama pada jaringan lambat tidak terabaikan.
- Avatar memakai optimasi Next Image. Cover, thumbnail, dan gambar artikel memakai ruang tetap serta shimmer maksimal 8 detik. Gambar terlambat tetap dapat muncul setelah shimmer berhenti.

## Batas waktu dan pemulihan

| Bagian | Kebijakan |
| --- | --- |
| Server fetch | 2,5 detik, termasuk body respons |
| Client fetch | 8 detik, mengikuti pembatalan query; satu retry untuk kegagalan sementara |
| Cache | 60 detik; data valid tidak direfetch saat mount, konten bertahan saat pembaruan gagal |
| Inisialisasi 3D | 6 detik; hasil terlambat diabaikan setelah fallback |
| Kualitas | DPR maksimal 1,5 desktop / 1 mobile; mulai rendah jika informasi jaringan tidak tersedia |
| Jaringan terbatas | Save-Data, 2G/3G, offline, WebGL tidak tersedia, atau reduced motion memakai komposisi statis |
| Kinerja rendah | Rata-rata frame di atas 33ms selama interaksi dua detik menurunkan DPR; kejadian berikutnya memakai fallback |

Proxy frontend Home/Blog mengembalikan 503 dengan `Cache-Control: no-store` untuk kegagalan upstream. Hasil kosong yang valid tetap dibedakan dari kegagalan jaringan. Backend belum diubah: bila backend sendiri menelan error database menjadi `null` atau array kosong, frontend tidak memiliki sinyal untuk membedakannya dari hasil kosong yang sah.

## Keputusan render

Konten utama memakai SSR dengan fetch yang dibatasi waktu. Boundary `loading.tsx` Blog dan Suspense Home tidak dipakai karena pengujian membuktikan boundary tersebut menyembunyikan isi artikel tanpa JavaScript. Indikator navigasi yang sudah ada dan skeleton pada query lokal tetap menangani penantian. JavaScript, gambar, dan WebGL bukan prasyarat membaca konten server yang tersedia.

Tidak ada service worker atau jaminan kunjungan pertama saat offline. Data yang sudah tersedia tetap terbaca ketika koneksi terputus.

## Menjalankan validasi

```bash
pnpm --dir frontend install --frozen-lockfile
pnpm --dir backend install --frozen-lockfile
pnpm --dir frontend lint
pnpm --dir frontend exec tsc --noEmit
pnpm --dir frontend build
node --experimental-strip-types --experimental-test-coverage --test frontend/tests/experience-policy.test.mjs
pnpm --dir frontend exec playwright install chromium
pnpm --dir frontend exec playwright test
```

Playwright menjalankan fixture backend lokal pada port 4002, membuat build production, lalu menjalankan frontend pada 3100. Port yang sudah terpakai ditolak agar suite tidak memakai aplikasi/backend lain. Fixture hanya untuk pengujian; aplikasi tidak mengimpor data fixture. Untuk menguji build production yang telah berjalan, set `PLAYWRIGHT_BASE_URL` dan jalankan fixture secara terpisah. Hentikan server lain yang memakai output `.next` sebelum menjalankan suite otomatis ini.

Pengukuran: `frontend/tests/browser/measure.mjs`, Chromium 390×844, CPU throttle 4×, latency 80ms, download 500000 byte/detik, upload 125000 byte/detik. Baseline dan hasil akhir harus memakai kondisi yang sama. Pengukuran lokal adalah sampel laboratorium, bukan metrik pengunjung production atau bukti GPU/baterai perangkat fisik.

Jangan build ke output `.next` yang masih dipakai server production aktif: ISR server lama dapat menulis kembali HTML lama ketika chunk baru sudah dibuat. Hentikan server pengujian sebelum rebuild.

## Hasil validasi — 8 September 2026

| Pemeriksaan | Hasil |
| --- | --- |
| ESLint, TypeScript, production build | Lulus |
| Playwright production | 31 tes lulus; pengujian gambar 404 juga diulang secara khusus setelah mempertegas respons fixture |
| Unit policy dan fetch | 5 tes lulus; line coverage 100% pada dua helper yang diuji, branch coverage fetch 94,12% |
| Layout dan akses | Home, Blog, artikel pada 360/390/768/1440px, light/dark; keyboard dan touch emulasi |
| Ketahanan | JavaScript mati, Save-Data, Slow 3G, WebGL tidak tersedia, chunk gagal/terlambat, context loss, reduced motion berubah saat sesi berjalan |
| Data dan interaksi | API 503/timeout, retry, hasil kosong, slug tidak ditemukan, kategori tersimpan, pencarian, cache saat kembali, offline reading, share/copy link, copy kode, preview, TOC, anchor langsung, reverse scroll, resize, scroll restoration |
| Gambar | Gagal/404, cached, terlambat melewati 8 detik lalu berhasil tampil |
| Perangkat fisik | Belum diuji; hasil headless bukan bukti GPU atau baterai perangkat nyata |

Sampel menggunakan backend fixture lokal, bukan CMS production. Baseline tersedia satu pengukuran; hasil akhir tiga pengukuran dengan profil yang sama. Angka berikut memakai median LCP dan respons interaksi maksimum yang teramati. Respons interaksi ini bukan nilai INP lapangan.

| Route | LCP baseline | LCP akhir median (rentang) | CLS baseline → akhir | Interaksi baseline → akhir maksimum |
| --- | --- | --- | --- | --- |
| Home | 2.572ms | 952ms (880–2.700ms) | 0,0173 → 0 | 144 → 88ms |
| Blog | 740ms | 724ms (716–736ms) | 0 → 0 | 88 → 16ms |
| Artikel | 836ms | 1.188ms (1.180–1.196ms) | 0 → 0 | 160 → 56ms |

Median memenuhi target LCP 2,5 detik, tetapi satu sampel Home mencapai 2,7 detik. Target tersebut belum konsisten pada setiap sampel. Validasi dengan CMS production dan perangkat fisik masih diperlukan. Semua sampel memenuhi CLS ≤0,1 dan respons interaksi representatif ≤200ms.

| Budget | Terukur | Batas |
| --- | --- | --- |
| Tambahan JS awal Home | +2.241 byte gzip | +30.000 byte |
| Tambahan JS awal Blog | +1.616 byte gzip | +30.000 byte |
| Perubahan JS awal artikel | −5.459 byte gzip | +30.000 byte |
| Total chunk renderer tertunda | 240.968 byte gzip | 400.000 byte |
| Draw calls Home / Journal | 4 / 7 | 40 |
| Triangle Home / Journal | 864 / 900 | 20.000 mobile / 60.000 desktop |
| Canvas per halaman | 1 | 1 |

JS awal dihitung dari total gzip seluruh script `src` pada HTML production. Chunk renderer dihitung dari empat chunk async yang benar-benar diunduh setelah scene aktif. JavaScript awal aplikasi yang sudah ada masih sekitar 348–459KB gzip; budget di atas membatasi **tambahan** akibat redesign.

Data lengkap: [pengukuran performa](evidence/monochrome_experience/performance.json), [budget scene](evidence/monochrome_experience/scene-budgets.json), [hasil browser](evidence/monochrome_experience/browser-tests.txt), [hasil unit](evidence/monochrome_experience/unit-tests.txt), dan [hasil build](evidence/monochrome_experience/build.txt).

## Bukti visual

| Halaman | Pembuka | Lapisan terbuka | Akhir | Mobile | Dark |
| --- | --- | --- | --- | --- | --- |
| Home | [Lihat](evidence/monochrome_experience/home-opening.png) | [Lihat](evidence/monochrome_experience/home-layers.png) | [Lihat](evidence/monochrome_experience/home-end.png) | [Lihat](evidence/monochrome_experience/home-mobile-fallback.png) | [Lihat](evidence/monochrome_experience/home-dark-fallback.png) |
| Blog | [Lihat](evidence/monochrome_experience/blog-opening.png) | [Lihat](evidence/monochrome_experience/blog-layers.png) | [Lihat](evidence/monochrome_experience/blog-end.png) | [Lihat](evidence/monochrome_experience/blog-mobile-fallback.png) | [Lihat](evidence/monochrome_experience/blog-dark-fallback.png) |
| Artikel | [Lihat](evidence/monochrome_experience/article-opening.png) | [Lihat](evidence/monochrome_experience/article-layers.png) | [Lihat](evidence/monochrome_experience/article-end.png) | [Lihat](evidence/monochrome_experience/article-mobile-fallback.png) | [Lihat](evidence/monochrome_experience/article-dark-fallback.png) |

Mobile dan dark pada tabel menampilkan fallback dengan reduced motion. Pembuka desktop dan lapisan terbuka memakai WebGL. Screenshot baseline mobile disimpan di folder yang sama dengan akhiran `baseline-mobile.png`.

Untuk membuat ulang screenshot dan pengukuran pada server fixture production yang sudah berjalan:

```bash
cd frontend
PLAYWRIGHT_BASE_URL=http://localhost:3102 node tests/browser/capture.mjs
PLAYWRIGHT_BASE_URL=http://localhost:3102 MEASURE_LABEL=final node tests/browser/measure.mjs
```

Sesudah pengujian, hentikan server frontend dan fixture. Hapus output build pengujian sebelum build aplikasi dengan backend sebenarnya agar HTML fixture tidak ikut terpakai.

## Acuan implementasi

Pemisahan renderer memakai dynamic import pada client boundary, sesuai [panduan lazy loading Next.js](https://nextjs.org/docs/app/guides/lazy-loading). Scene memakai `frameloop="demand"` dan invalidasi ketika interaksi berubah, sesuai [panduan scaling performance R3F](https://r3f.docs.pmnd.rs/advanced/scaling-performance).

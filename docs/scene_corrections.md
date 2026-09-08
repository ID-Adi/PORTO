# Koreksi gait, handoff hero, dan proyeksi layar

Perbaikan Home mengganti atlas berjalan, menghilangkan celah opacity saat hero berpindah ke viewport, dan memetakan isi dua monitor serta MacBook ke sudut kaca pada ilustrasi. Gambar kota, awan, workstation, dan portrait Blog tidak diubah.

## Perubahan

- Atlas **v3** memakai warna dan material celana hitam yang sama pada kedua kaki. Baris pertama dimulai dengan kaki kanan di depan; pose kelima memakai kaki kiri di depan dengan tumpang tindih paha yang berlawanan. Identitas kaki dibedakan lewat kontur dan lipatan, bukan warna celana. Pose passing di paruh kedua ikut dikoreksi. Scroll naik membalik karakter saja; urutan frame tetap maju. Posisi telapak tiap frame diukur pada kedua ukuran WebP dan diselaraskan dengan lantai. Nama file baru mencegah pemakaian atlas lama dari cache immutable.
- Handoff menunggu `image.decode()` pada salinan sumber responsif. Gambar hero dan pengganti bertukar visibilitas pada pembaruan scroll yang sama. Opacity sudah diinterpolasi berdasarkan scroll sehingga tidak memakai fade CSS tambahan. Background hero tetap sama selama perpindahan. Sebelum koreksi, pengukuran mencatat opacity hero **0**, sementara pengganti baru **0,097**.
- Isi monitor yang sedang terlihat disalin sebagai properti visual statis saat handoff. Ini mempertahankan frame debug, chart, pipeline, dan cursor tanpa menjalankan animasi pada backdrop. Aturan CSS running sekarang hanya berlaku pada fase hero; animasi berhenti saat transisi dimulai meskipun gambar lama masih berada di viewport.
- Proyeksi layar menggunakan homografi empat sudut, kemudian mesh SVG **6×6 sel / 72 segitiga per layar**. Sumber SVG didefinisikan sekali dan dirujuk melalui `use`. Koordinat dihitung sekali ketika modul dimuat, tanpa loop JavaScript, canvas, video, model, atau dependency tambahan. Overlap 0,2px pada clip internal menutup celah antialias; clip luar mempertahankan batas kaca.
- Pemakaian SVG native dipilih setelah pengujian menemukan proyeksi CSS `matrix3d` dapat mempunyai bounding box benar tetapi hasil paint salah di WebKit. Ada [laporan WebKit mengenai perbedaan paint dan geometri transform](https://bugs.webkit.org/show_bug.cgi?id=278898); kasus tersebut bukan bukti bahwa bug upstream yang sama menyebabkan temuan lokal ini.
- Animasi debug/pipeline memakai pembaruan diskret; garis chart memakai delapan langkah pada rentang reveal. Pembaruan ini mengurangi repaint mesh saat isi data berubah, dengan kontrol pause/resume tetap aktif.
- Pipeline dirapatkan agar tiga tahap tetap terlihat di area yang tidak tertutup laptop. Clip kaca monitor kanan menjaga layering laptop di depannya.

## Registrasi layar

Koordinat pada gambar sumber **1254×1254**, dengan urutan kiri atas → kanan atas → kanan bawah → kiri bawah. Sudut berada di dalam bezel.

| Layar | Bidang SVG lokal | Empat sudut gambar |
| --- | --- | --- |
| Debug | 320×220 | (495,331), (815,318), (815,557), (495,532) |
| Market | 352×260 | (836,319), (1190,292), (1190,596), (836,561) |
| MacBook | 144×132 | (1077,523), (1220,528), (1170,694), (1024,663) |

Tes memeriksa transform segitiga pada semua sudut di 360, 390, 768, 1440px dan landscape 844×390. Galat interior mesh terhadap homografi eksak dibatasi **<0,5px** pada ukuran hero 540px; sudut batas dipetakan langsung. Ini batas matematis terhadap titik registrasi, bukan klaim pengukuran bezel tanpa galat.

## Aset

| Aset | Ukuran | Byte | Sebelumnya |
| --- | --- | ---: | ---: |
| `manga-walk-atlas-v3.webp` | 1600×800 | 71726 | 104624 |
| `manga-walk-atlas-v3-mobile.webp` | 1024×512 | 38304 | 48434 |

Pasangan atlas+kota sekarang **213722 byte desktop / 106276 byte mobile**, dimuat hanya setelah pengguna mendekati adegan berjalan. Loading, pembatalan, timeout delapan detik, Save-Data, reduced motion, offline, dan cleanup tetap diuji.

Mode aset: **built-in imagegen / edit**, kemudian resize dan encoding WebP kualitas 82. Revisi v3 menggantikan percobaan v2 yang masih membedakan warna kedua kaki. Iterasi pertama menyamakan warna; iterasi kedua memperbaiki overlap dan pose baris bawah. Hasil final: `exec-13b1a1e2-30d3-47f1-b176-a360233305f4.png`; referensi edit final: `exec-41d33955-f95c-425e-b36d-cf332a5036a2.png`.

Prompt final:

```text
Correct this animation sheet with a precise localized drawing edit. Same 4x2 atlas, white background, eight characters facing right, same scale and common foot baseline. Both legs wear MATCHING BLACK PANTS with identical dense black halftone fill, no lighter leg, no gray leg panel, no two-tone fabric. Keep upper bodies, head and clothes design. THE PROBLEM: bottom row currently copies the first row's leg overlap so it reads as the same step again. FIX BOTTOM ROW using the following exact visible geometry. BOTTOM ROW FIRST: the leg nearest the viewer (the one with the visible outer trouser seam connected to the near hip at image right) must extend BACKWARD diagonally down-left, toe at left, heel raised. Its complete outline crosses IN FRONT of and occludes the other thigh at the crotch. The FAR leg begins behind that near thigh and extends FORWARD diagonally down-right to a heel-first shoe at the rightmost position. Thus the near trouser seam points down-LEFT in this fifth cell; in top-left it points down-RIGHT. Do not repeat top-left's same near-leg-forward overlap! BOTTOM ROW SECOND: far leg vertically planted under hips, near leg lifting behind with bent knee, near leg contour overlaps far leg at crotch. BOTTOM ROW THIRD: far leg planted straight down; near knee bent and raised FORWARD image right with near thigh crossing IN FRONT of planted far thigh. BOTTOM ROW FOURTH: near knee extends forward image right, far leg trails backward, completing the cycle. Preserve top row. All eight figures have matching BLACK pants on both legs, same dark ink density; limb identity comes only from contour overlap. No text, labels, annotations, cell borders. This must be a real opposite-legged second half cycle.
```

Posisi telapak v3 diukur kembali pada masing-masing WebP: desktop **370, 371, 371, 370, 365, 368, 367, 364**, mobile **236, 237, 237, 236, 233, 235, 235, 233**. Titik ini memakai koordinat piksel mulai nol, dengan ambang RGB <64. Rentang horizontal figur mencapai sekitar 15–84% sel; margin gerak diperbesar menjadi 35% ukuran sel +12px agar langkah dan hasil flip tetap utuh. [Pengukuran aset](evidence/scene_corrections/gait_revision/atlas.json).

## Validasi sebelumnya: layar, handoff, dan atlas v2

Hasil berikut diperoleh sebelum revisi warna/pose v3. Validasi v3 dicatat terpisah di bawah.

Backend memakai fixture terisolasi di `127.0.0.1:4102`, frontend produksi di `localhost:3102`. Port 4002 milik project lain tidak disentuh. WebKit membutuhkan `libevent` tambahan; paket diekstrak di `/tmp` dan dipakai melalui `LD_PRELOAD`, tanpa instalasi paket sistem.

| Pemeriksaan final | Hasil |
| --- | --- |
| Lint, TypeScript, production build | Lulus |
| Playwright Chromium | **66 lulus** |
| Playwright WebKit | **11 lulus** untuk proyeksi, handoff, layar, dan fallback |
| Viewport | 360, 390, 768, 1440px serta landscape; light/dark, touch/keyboard |
| JavaScript awal Home | **402076 byte gzip**, bertambah **1149 byte** dari baseline workstation |
| Sampel frame mobile, CPU throttle 4× | Rata-rata **29,7ms**, p95 **50ms**, 120 interval rAF |
| Jeda layar → frame kedua | **171,4ms** pada sampel yang sama |
| Error runtime/hydration pada sampel | Tidak ditemukan |

Percobaan dengan animasi kontinu mencatat rata-rata 58,2ms dan p95 83,4ms; pembaruan diskret mengurangi repaint. Sampel ini diagnosis pada mesin lokal, bukan benchmark LCP/CLS atau perangkat fisik. [Data frame](evidence/scene_corrections/frame-sample.json) dapat diulang dengan [measure-scene-frames.mjs](../frontend/tests/browser/measure-scene-frames.mjs).

Bukti utama: [tes Chromium](evidence/scene_corrections/chromium-tests.txt), [tes WebKit](evidence/scene_corrections/webkit-tests.txt), [monitor desktop](evidence/scene_corrections/chromium-1440-light-screens.png), [handoff mobile](evidence/scene_corrections/chromium-390-light-handoff-after.png), [langkah pertama](evidence/scene_corrections/chromium-390-light-step-0.png), [kaki bergantian](evidence/scene_corrections/chromium-390-light-step-4.png), dan [video scroll dua arah](evidence/scene_corrections/mobile-scroll-both-directions.webm).

Hasil final dan screenshot disimpan di [evidence/scene_corrections](evidence/scene_corrections). Tes khusus berada di [scene-corrections.spec.ts](../frontend/tests/browser/scene-corrections.spec.ts), capture di [capture-scene-corrections.mjs](../frontend/tests/browser/capture-scene-corrections.mjs).

Pengujian perangkat fisik, Safari iOS asli, GPU/baterai, dan CMS produksi belum dilakukan. Headless Chromium/WebKit tidak membuktikan performa perangkat fisik. Angka LCP/CLS dari dokumen sebelumnya tidak dianggap pengukuran ulang perubahan ini.

## Validasi revisi atlas v3

- **Lint, TypeScript, dan production build lulus** setelah penggantian atlas, registrasi telapak, dan penyesuaian margin gerak.
- **11 tes Chromium lulus (47,9 detik)**: delapan frame, scroll balik, idle, viewport 360/390/768/1440px dan landscape, light/dark, touch, reduced motion, Save-Data, 3G, offline, 404, timeout, respons terlambat, pembatalan, dan cleanup. [Log](evidence/scene_corrections/gait_revision/browser-tests.txt).
- **28 screenshot produksi dan satu rekaman** diambil pada 390/1440px, light/dark: pembuka, layar, handoff, pose pertama/kelima, dan scroll balik. Tidak ditemukan overflow atau runtime error pada capture. [Hasil capture](evidence/scene_corrections/gait_revision/chromium-captures.json).
- Inspeksi visual dilakukan pada atlas hasil encoding, pose kelima mobile, dan scroll balik desktop dark. Kedua kaki memakai material hitam; pose kelima memiliki overlap paha berlawanan dengan pose pertama. Sepatu tetap di dalam viewport.

Bukti v3: [atlas desktop](../frontend/public/illustrations/manga-walk-atlas-v3.webp), [atlas mobile](../frontend/public/illustrations/manga-walk-atlas-v3-mobile.webp), [pose kelima mobile](evidence/scene_corrections/gait_revision/chromium-390-light-step-4.png), [scroll balik desktop](evidence/scene_corrections/gait_revision/chromium-1440-dark-reverse.png), dan [rekaman scroll dua arah](evidence/scene_corrections/gait_revision/mobile-scroll-both-directions.webm).

WebKit, benchmark performa, dan perangkat fisik tidak diuji ulang untuk revisi aset v3. Hasil 66 tes Chromium/11 WebKit di bagian sebelumnya merupakan validasi versi sebelumnya, bukan pengujian ulang v3.

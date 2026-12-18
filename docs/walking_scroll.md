# Home walking scroll

Implementasi terkini: karakter berjalan telah dihilangkan. Home desktop hanya memuat kota dan mempertahankan fade/parallax saat scroll; mobile memakai skyline statis. Deskripsi atlas dan bukti lama di bawah bersifat historis.

Koreksi terbaru: [gait bergantian, handoff tanpa flash, dan proyeksi layar](scene_corrections.md). Bagian validasi di bawah merupakan hasil historis sebelum koreksi tersebut.

Hero sebelum adegan berjalan kini memakai [ruang kerja dengan animasi monitor](workstation_hero.md). Atlas berjalan, kota, dan arah scroll di dokumen ini tetap dipakai.

Home mempertahankan hero sebelumnya, lalu melakukan crossfade ke karakter hoodie yang berjalan di depan kota, awan, bulan, dan pagar dari referensi pengguna. Seluruh aset monokrom; teks dan balon percakapan referensi dihilangkan. Blog dan detail artikel mempertahankan pengalaman sebelumnya.

## Perilaku

- Delapan gambar pose berbeda disimpan dalam satu atlas 4 kolom × 2 baris. Transform atlas menampilkan satu frame setiap saat, tanpa video, canvas, WebGL, atau dependency baru.
- Scroll turun menggerakkan karakter ke kanan. Scroll naik membalik karakter dengan `scaleX(-1)` dan menggerakkannya ke kiri. Urutan gait tetap maju pada kedua arah agar karakter tidak terlihat berjalan mundur. Kota tidak ikut dibalik.
- Jarak scroll menentukan frame: 28px/frame desktop, 22px/frame mobile. Saat scroll berhenti, frame berhenti. Tidak ada interval atau loop animasi yang terus hidup.
- Adegan masuk setelah ilustrasi hero membesar menjadi latar; crossfade mengikuti scroll dengan pelembutan opacity 280ms. Scroll ke atas mengembalikan ilustrasi awal ke hero.
- Kepala, tangan, dan sepatu utuh; kaki berada sekitar 5px dari bawah viewport, termasuk landscape. Margin putih atlas dikompensasi. Latar mengikuti VisualViewport, bukan footer.
- Kota memakai perpindahan horizontal pendek. Karakter bergerak dari kiri ke kanan sepanjang halaman. Teks dan kontrol tetap diam dan berada di atas dekorasi yang `aria-hidden` serta `pointer-events: none`.

## Loading dan ketahanan

Aset baru tidak diunduh pada hero awal. Pengunduhan dimulai setelah pengguna melakukan scroll dan mendekati adegan berikutnya, setelah gambar hero siap. Kedua WebP di-fetch bersamaan dan di-decode sebelum crossfade diaktifkan. Mobile/perangkat sentuh serta browser tanpa informasi koneksi menggunakan aset kecil; ukuran yang sudah dipilih tidak diunduh ulang saat resize.

Save-Data, 2G/3G, offline, dan reduced motion mempertahankan ilustrasi hero statis tanpa request aset tambahan. Perubahan preferensi saat sesi berjalan langsung menghentikan pembaruan. Tab tersembunyi atau halaman offscreen juga menghentikan kerja. Fetch yang sedang berlangsung dibatalkan saat kebijakan tersebut berubah.

Batas pengunduhan/decode 8 detik. HTTP error, decode error, atau timeout mempertahankan ilustrasi sebelumnya dan menonaktifkan adegan baru selama instance halaman itu. Respons terlambat tidak boleh mengaktifkannya kembali. Tidak ada loader dekoratif yang menutupi konten. URL blob, request, timer, listener, dan observer dibersihkan saat navigasi.

## File

| File | Fungsi |
| --- | --- |
| `frontend/src/features/experience/walking-scene.tsx` | Markup, loader aset, frame gait, orientasi dan gerak karakter |
| `frontend/src/features/experience/illustration-story.tsx` | Satu pengendali scroll, transisi dan kebijakan motion yang sudah dipakai Home/Blog |
| `frontend/src/features/experience/experience.css` | Crop atlas, blending monokrom, crossfade dan komposisi responsif |
| `frontend/tests/browser/walking-scene.spec.ts` | Pengujian perilaku, viewport, loading, fallback dan teardown |
| `frontend/tests/browser/capture-walking-scene.mjs` | Capture route Home dan rekaman scroll turun/naik |

## Aset dan prompt

Built-in **imagegen** digunakan dengan gambar referensi pengguna. Hasilnya di-resize dan di-encode sebagai WebP kualitas 82; tidak ada kredensial/API CLI atau model eksternal tambahan. Atlas memiliki latar putih yang dihilangkan secara visual dengan blending `multiply`; dark mode memakai `invert` dan `screen`. `image-rendering: pixelated` menjaga karakter raster saat diperbesar.

| File dalam `frontend/public/illustrations/` | Dimensi | Byte |
| --- | --- | ---: |
| `manga-walk-atlas-v3.webp` | 1600 × 800; delapan frame 400 × 400 | 71726 |
| `manga-walk-atlas-v3-mobile.webp` | 1024 × 512; delapan frame 256 × 256 | 38304 |
| `manga-city.webp` | 1600 × 800 | 141996 |
| `manga-city-mobile.webp` | 960 × 480 | 67972 |

Total aset yang dipilih: **213722 byte desktop / 106276 byte mobile**. Browser hanya meminta salah satu pasangan; keduanya dimuat setelah interaksi, terpisah dari unduhan hero awal.

Prompt atlas awal (revisi warna dan pose v3 memakai [prompt koreksi](scene_corrections.md#aset)):

```text
Use case: illustration-story. Asset type: production 8-frame walking sprite sheet for a scroll-driven monochrome portfolio. Input image: character/style reference only. Create ONE precisely aligned sprite sheet, 4 equal columns by 2 equal rows, each cell square, on perfectly solid pure WHITE background. Exactly EIGHT full-body drawings of the SAME young man from reference: tousled dark hair, profile/back three-quarter view, hoodie hood down, dark loose trousers and simple sneakers. EVERY drawing faces RIGHT and walks RIGHT in place, same scale and camera, same head position, same ground baseline within its cell; full head, hands, feet visible with margins. Sequential row-major eight phases of one continuous natural walk cycle: 1 left heel contact forward/right toe back; 2 weight down; 3 legs passing; 4 rising; 5 right heel contact forward/left toe back; 6 weight down opposite; 7 legs passing opposite; 8 rising opposite. Arms alternate naturally with legs, hoodie subtle fold changes. Clear distinct limb positions between frames, consistent anatomy and character identity. Crisp black-and-white manga ink and coarse halftone pixels like reference. Black, white and gray only, absolutely NO blue. No city, clouds, speech bubble, words, notes, numbers, grid lines, borders, watermark, or shadows beneath feet. This is a usable uniform animation atlas, not a comic. White blank background intentionally, not checkerboard. Give each of the eight cells exactly equal dimensions and center each character at the same cell coordinates. Desired overall canvas landscape 2:1.
```

Prompt kota:

```text
Use case: precise-object-edit. Asset type: wide seamless-looking city backdrop for a monochrome manga website scroll animation. Edit the reference: remove the entire speech bubble, ALL writing, quote marks, target icon, AND the person. Preserve the distinctive pixel/halftone manga CITY SKYLINE, small scattered CLOUDS, crescent MOON, and thin promenade RAILING from the bottom of reference, extending/reconstructing the skyline naturally behind the removed person. Convert blue to pure white, navy to black: grayscale monochrome ink only. Landscape composition 2:1, open pure WHITE sky occupying upper half, a few small stippled clouds and crescent moon in sky, varied blocky skyscrapers with small white lit windows occupying lower third, fence/railing and thin level walkway at bottom. Crisp black manga pixel halftone, no gradients, no paper texture, no blue or color, no text or signs, no speech bubble outline, no characters, no border. Wide horizontal production background asset on white, not a screenshot or mockup. Keep rooftop architectural silhouettes and atmospheric clouds faithful to reference.
```

## Validasi

Pengujian memakai production build dengan backend fixture lokal.

| Pemeriksaan | Hasil |
| --- | --- |
| Lint, TypeScript, production build | Lulus |
| Playwright Chromium | **55 lulus**: 44 regresi dan 11 pengujian adegan berjalan |
| Viewport adegan baru | 360×800, 390×844, 768×900, 1440×1000, 844×390; light/dark |
| Gait | Delapan frame, arah turun/naik, skyline tidak terbalik, diam saat scroll berhenti |
| Ketahanan | Save-Data, 3G, reduced motion, offline, 404, timeout 8 detik, respons terlambat, pembatalan dan pembersihan URL blob |
| Regresi | Tanpa JavaScript, anchor, history restoration, keyboard/touch, pencarian Blog, preview/share dan scene artikel |
| JavaScript awal Home | 398857 byte gzip dari script yang tercantum di HTML produksi |
| Capture produksi | 24 screenshot dan satu rekaman scroll dua arah; tidak ada overflow atau runtime error |

Bukti: [log tes](evidence/walking_scroll/browser-tests.txt), [ukuran bundle/aset](evidence/walking_scroll/bundle.json), [rekaman scroll dua arah](evidence/walking_scroll/home-walking-scroll.webm), [desktop dark](evidence/walking_scroll/home-1440-dark-walk-right.png), [mobile scroll naik](evidence/walking_scroll/home-390-light-walk-left.png). Script capture memverifikasi tema aktual pada root HTML, overflow, dan runtime error.

Pengujian perangkat fisik, GPU/baterai, dan kondisi CMS produksi belum dilakukan. Angka LCP/CLS pada dokumen ilustrasi sebelumnya tetap merupakan baseline historis, bukan pengukuran fitur berjalan ini.

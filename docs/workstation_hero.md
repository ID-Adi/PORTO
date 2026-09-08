# Workstation hero Home

Koreksi terbaru: [gait bergantian, handoff tanpa flash, dan proyeksi layar](scene_corrections.md). Bagian validasi di bawah merupakan hasil historis sebelum koreksi tersebut.

Hero awal **Home** memakai karakter manga duduk di kursi kerja, rak buku rapi, dua monitor desktop, serta MacBook terbuka di atas stand. Wajah, rambut bergelombang, blazer, dan gaya tinta/halftone mengikuti referensi pengguna. **Blog tetap memakai `manga-halftone.webp`**; asset tersebut tidak ditimpa.

## Gambar dan layar

- [`frontend/public/illustrations/manga-workstation.webp`](../frontend/public/illustrations/manga-workstation.webp): **1254×1254, 255198 byte**, WebP kualitas 82. Next Image memilih ukuran responsif. Hero tetap mempunyai ukuran yang dicadangkan, shimmer delapan detik, fallback error, serta dukungan cached/late image.
- [`workstation-display.tsx`](../frontend/src/features/experience/workstation-display.tsx): isi layar berupa SVG yang dipetakan ke koordinat gambar. Tidak ada video, WebGL, unduhan font, koneksi market, atau dependency baru untuk layar.
- Monitor kiri menjalankan siklus ilustratif **trace exception → apply patch → verify build**, dengan cursor terminal. Monitor kanan menampilkan candlestick, garis analisis, serta alur **ingest → analyze → signal**. Label `REPLAY` menandai visual market ilustratif; tidak memakai harga langsung. MacBook menampilkan ringkasan diff.
- Ukuran SVG, `viewBox`, dan `object-contain` gambar memakai rasio yang sama. Transform pointer diterapkan bersama agar isi layar tetap menempel pada monitor saat resize, mobile, atau tilt.
- Light/dark mengikuti blending monokrom pada ilustrasi sebelumnya. Layar dan animasi bersifat dekoratif/`aria-hidden`; informasi gambar tersedia lewat alt.

## Motion dan transisi

Animasi hanya berupa perubahan transform, opacity, dan stroke pada area monitor. Tombol **Jeda layar / Lanjutkan layar** menyediakan kontrol keyboard dan sentuhan. Kontrol berukuran minimal 44px.

Tombol ditempatkan pada ruang kosong kanan atas ilustrasi agar tidak menutupi kursi, meja, atau stand laptop pada mobile.

Reduced motion, Save-Data, 2G/3G, offline, tab tersembunyi, dan hero di luar viewport menghentikan animasi. Layar tidak muncul di atas placeholder sebelum gambar berhasil dimuat. Gambar gagal tidak meninggalkan UI layar melayang atau tombol aktif.

Saat scroll meninggalkan hero, isi layar berhenti. Salinan SVG statis menyertai gambar ruang kerja ketika menjadi latar, kemudian crossfade ke [karakter berjalan dan kota](walking_scroll.md). Batas tinta gambar ruang kerja diukur terpisah dari portrait Blog, sehingga kursi, rak dan meja tidak dipotong oleh aturan portrait. Scroll kembali ke atas mengembalikan hero dan menghormati pilihan jeda pengguna.

## Generasi aset

Menggunakan **built-in imagegen**, dengan attachment pengguna sebagai sumber identitas. Hasil PNG dipindahkan ke asset repository melalui encoding WebP; tidak menggunakan CLI/API key. Latar checkerboard diganti putih dan menyatu melalui blending.

Prompt final:

```text
Use case: identity-preserve. Asset type: monochrome manga illustration for a portfolio homepage hero, square canvas. Edit the referenced man into a seated workstation scene. Preserve his identity, wavy black hair, face, black blazer and white shirt, crisp manga black ink and halftone style. Remove the entire checkerboard background. He now sits naturally in a modern ergonomic WORK CHAIR at a desk, hands using keyboard/mouse, body angled toward the computers but face turned three-quarter toward the viewer, relaxed attentive expression. Behind him is one neat BOOKSHELF with orderly rows of books. Exactly TWO separate external desktop MONITORS side by side on the desk, plus exactly ONE open silver MacBook on a small raised laptop STAND, keyboard and trackpad visible. Compose the seated man/chair in left-lower third, bookshelf upper-left/back, both external monitors across the middle-right above desk and laptop below them at front-right. Entire chair, feet, shelf, desk, monitors, laptop safely inside canvas with 5% pure white margins. The two monitor screen interiors must be large, unobstructed, nearly front-facing flat BLACK rectangles with thin straight bezels, no reflections or text, easy to map animated web UI onto; keep character's head to their left, do not occlude screens. Laptop open black screen also visible, not its back. Desk and devices form one coherent perspective drawing, not isolated stickers. Pure white background, pure black/white halftone illustration only. No blue, no color, no gradients, no logos, no text, no speech bubbles, no captions, no checkerboard or simulated transparency. This is the final illustration asset, not a web page mockup. Deliberate pixel/halftone manga detail, clear silhouette readable at 500px.
```

## Validasi

`frontend/tests/browser/workstation.spec.ts` memeriksa pemisahan Home/Blog, animasi layar dan pause/resume, registrasi SVG/gambar pada empat viewport, fallback gambar, serta penghentian ketika kondisi berubah. Suite ilustrasi dan walking-scroll tetap dijalankan sebagai regresi. Screenshot serta video dibuat oleh `frontend/tests/browser/capture-workstation.mjs` ke `docs/evidence/workstation_hero/`.

| Pemeriksaan | Hasil |
| --- | --- |
| ESLint, TypeScript, production build | Lulus |
| Playwright Chromium pada build produksi | **60 lulus**: lima skenario workstation dan 55 regresi |
| Pemeriksaan ulang kontrol final | Lima tes workstation lulus setelah penempatan tombol dirapikan |
| Gambar Blog | Hash sama dengan asset pada HEAD; tidak meminta asset workstation |
| JavaScript awal Home | **400927 byte gzip**, tambahan **2070 byte** dari build walking-scroll sebelumnya |

Bukti: [log tes](evidence/workstation_hero/browser-tests.txt), [ukuran bundle](evidence/workstation_hero/bundle.json), [Home desktop](evidence/workstation_hero/home-1440-light-opening.png), [Home mobile](evidence/workstation_hero/home-390-light-opening.png), [animasi layar](evidence/workstation_hero/home-studio-screens.webm), dan [Blog tetap](evidence/workstation_hero/blog-1440-light-unchanged.png).

Capture mencakup 20 screenshot Home/Blog pada desktop/mobile, light/dark, serta rekaman animasi monitor. Script memeriksa overflow dan error runtime. Pengujian memakai backend fixture lokal. Perangkat fisik, GPU/baterai, dan CMS produksi belum diuji.

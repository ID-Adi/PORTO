# Strategi pengujian

[Spesifikasi](master_specification.md) · [Progres](development_progress.md)

## Persiapan

Cocokkan skrip package.json, versi pnpm, dependensi, konfigurasi Playwright, port dan layanan sebelum menjalankan perintah dari root. Gunakan database uji terisolasi dan fixture sintetis. Hentikan jika target database tidak dapat dipastikan. Gunakan transport mock, penampung email dan kredensial uji. Pisahkan smoke test sandbox atau baca nyata yang diizinkan dari automated tests.

Jalankan baseline sebelum perubahan, tes relevan per kelompok dan seluruh matriks saat audit akhir. Jalankan build dalam salinan terisolasi bila berpotensi mengubah file pengguna. Catat perbedaan lingkungan dan path. Jangan mengubah skrip untuk menyembunyikan kegagalan.

```bash
pnpm --dir backend typecheck
pnpm --dir backend test
pnpm --dir backend build

pnpm --dir frontend exec tsc --noEmit
pnpm --dir frontend lint
pnpm --dir frontend build

pnpm --dir shop typecheck
pnpm --dir shop lint
pnpm --dir shop test
pnpm --dir shop test:browser
pnpm --dir shop build

git diff --check
git diff --cached --check
git status --short
```

Saat spesifikasi ditulis, backend test menargetkan src/shop/tests/*.test.ts. Shop test mencakup catalog, account dan billing. Storefront memakai test:browser terpisah. Siapkan server Shop sesuai [konfigurasi Playwright](../../shop/playwright.config.ts) pada localhost port 3001 dan layanan pendukung. Jalankan pula tes baru di luar glob atau daftar eksplisit serta regresi admin dan portfolio yang relevan. Periksa file untracked secara terpisah.

## Skenario terpadu

| Cakupan | Bukti minimum |
|---|---|
| Supplier hingga katalog | Transport valid dan invalid, 401, 429, timeout, sinkronisasi gagal atau parsial, produk hilang, harga berubah, stok kosong, impor ganda dan publikasi |
| Harga sampai checkout | Empat strategi, kurs berubah atau usang, margin negatif, pembulatan, fee, diskon, snapshot tetap, cart tamu, wishlist dan konfirmasi harga ulang |
| Pembayaran | Sukses, gagal, kedaluwarsa, salah nominal atau mata uang, tanda tangan invalid, replay, callback konkuren, terlambat, pembayaran ganda dan refund parsial |
| Worker | Dua koneksi PostgreSQL nyata, crash sebelum dan sesudah HTTP tiruan, job kedaluwarsa, saldo kurang, harga naik, aktivasi tertunda, pengiriman sebagian dan akses bukan pemilik |
| Keuangan | Top up, pengakuan pendapatan dan HPP, beban, refund, reversal, koreksi, rekonsiliasi, settlement sebagian, laporan lintas tengah malam dan ekspor |
| Migrasi | Instalasi kosong dan upgrade dari data uji versi lama. Bandingkan relasi, histori dan fungsi portfolio |
| Ujung ke ujung | Impor → publikasi → beli → bayar mock → worker → akses produk → jurnal → settlement → laporan. Ulangi dengan timeout dan tinjauan manual |

Tambahkan tes otomatis per fitur dan perbaikan bug. Uji locking, isolasi transaksi dan recovery pada PostgreSQL terisolasi meskipun unit test memakai database ringan. Verifikasi efek akhir di database dan jumlah panggilan supplier, bukan hanya status HTTP.

## Browser

Uji 360 × 800, 390 × 844, 768 × 1024 dan 1440 × 900 dalam tema terang dan gelap. Periksa grid dua kolom, scroll kategori, overflow, sentuhan, keyboard, dialog, drawer, validasi formulir, skeleton, kosong, galat, retry, stok habis, refresh, maju dan mundur, filter URL, console dan request gagal. Uji alur admin serta pelanggan. Simpan tangkapan layar tersanitasi untuk perubahan signifikan. Catat viewport dan hasil aktual.

Untuk setiap perintah simpan status keluar, jumlah tes lulus, gagal atau dilewati bila tersedia, lingkungan, keterbatasan dan lokasi bukti. Laporkan perintah yang tidak dapat dijalankan beserta sebabnya.

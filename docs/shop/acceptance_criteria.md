# Penerimaan dan laporan akhir

[Spesifikasi](master_specification.md) · [Progres](development_progress.md) · [Tes](testing_strategy.md)

Gunakan bukti pada masing-masing ID tugas sebagai kriteria rinci. Checklist progres menjadi satu-satunya tempat menyimpan status aktual.

## Syarat penutupan fase

- Kode, migrasi, API, UI dan dokumentasi terkait terhubung sesuai cakupan. Setiap tugas memiliki bukti penerimaan dan catatan implementasi atau alasan terhambat.
- Otorisasi, integritas, kondisi galat, loading dan kosong diuji bila relevan. UI dinamis menerima data backend. Mock dan simulasi ditandai jelas.
- Tes baru dan regresi, typecheck, lint dan build yang relevan berhasil. Kegagalan lama dilaporkan terpisah. Tes yang dilewati tidak dihitung lulus.
- Tinjau diff, file baru, rahasia, kompatibilitas data dan regresi portfolio. Pastikan tidak ada tugas internal tertinggal sebelum menyatakan fase selesai.

## Pemeriksaan akhir

| Area | Bukti yang harus tersedia |
|---|---|
| Supplier dan produk | Adapter, saldo, histori sinkronisasi, impor, kategori, varian, pemetaan dan pengelolaan produk |
| Toko dan harga | Data dinamis, cart, wishlist, stok, proteksi laba, quote dan snapshot |
| Transaksi | Gateway dan checkout, webhook idempoten, refund, worker tahan restart, pencegahan pembelian ganda dan delivery terotorisasi |
| Keuangan | Jurnal seimbang, rekonsiliasi supplier dan settlement, laporan dinamis, ekspor dan peringatan |
| Operasi | Migrasi tervalidasi, portfolio berfungsi, matriks uji, pemantauan dan hambatan terdokumentasi |

Perbarui panduan arsitektur, supplier, manajemen produk, harga, akun, pembayaran, fulfillment, keuangan, admin, lingkungan dan pengujian sesuai implementasi aktual. Gunakan dokumen existing atau tambah panduan topikal bila diperlukan. Sertakan relasi database, konfigurasi tanpa secret, cara menjalankan lokal, migrasi dan pemulihan, worker, impor, webhook, refund, rumus, diagnosis dan prasyarat produksi.

## Klasifikasi bukti

Labeli setiap integrasi dengan bukti yang ada, misalnya IMPLEMENTED, LOCALLY_TESTED, MOCK_VERIFIED, SANDBOX_VERIFIED, READ_ONLY_VERIFIED atau EXTERNALLY_BLOCKED. Pisahkan hasil transport tiruan dari hasil provider resmi.

Gunakan IN_PROGRESS jika masih ada pekerjaan internal. Gunakan IMPLEMENTATION_COMPLETE_WITH_EXTERNAL_BLOCKERS hanya jika semua bagian internal yang memungkinkan telah diverifikasi dan sisa hambatan sepenuhnya eksternal. Gunakan IMPLEMENTATION_COMPLETE bila seluruh kriteria implementasi terpenuhi. Jangan menyatakan PRODUCTION_READY atau PRODUCTION_VERIFIED dari pekerjaan lokal ini.

## Format laporan akhir

1. Ringkasan eksekutif dan status keseluruhan.
2. Status fase 0–8 dan ID yang belum ditutup.
3. Fitur selesai beserta bukti.
4. Fitur mock dan batasannya.
5. Hasil sandbox dan API baca nyata secara terpisah.
6. Perubahan skema dan dampak data.
7. Migrasi, urutan upgrade dan pemulihan.
8. Endpoint atau prosedur API baru dan hak akses.
9. Halaman admin dan rute baru.
10. Nama variabel lingkungan, fungsi dan mode yang memerlukan.
11. Hasil test, typecheck, lint, build dan browser termasuk kegagalan atau tes terlewat.
12. Bug, perbaikan dan regresi.
13. Risiko serta keterbatasan tersisa.
14. Keputusan owner dan akses yang diperlukan melalui konfigurasi aman.
15. Cara menjalankan lokal beserta worker dan layanan pendukung.
16. Checklist kesiapan produksi dan bukti yang belum tersedia.

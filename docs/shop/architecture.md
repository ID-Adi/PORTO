# Arsitektur dan antarmuka

[Spesifikasi](master_specification.md) · [Status transaksi](transaction_states.md)

## Peta repository

| Area | Titik masuk audit | Tanggung jawab |
|---|---|---|
| Portfolio | [Admin](../../frontend/src/features/admin/shop/) | Antarmuka /admin/shop dan navigasi admin existing |
| Marketplace | [Shop](../../shop/src/) | Next.js independen, katalog, akun, checkout dan pesanan |
| API bersama | [Router Shop](../../backend/src/trpc/routers/shop.ts), [domain](../../backend/src/shop/) | Hono, tRPC, Better Auth, otorisasi dan keputusan bisnis |
| Supplier | [Providers](../../backend/src/shop/providers/) | Kontrak, klien server, registri baca, demo dan kuota |
| Billing | [Billing](../../backend/src/shop/billing/) | Invoice, payment, webhook, refund dan rekonsiliasi |
| Operasi | [Worker](../../backend/src/scripts/shop-worker.ts), [admin](../../backend/src/shop/admin/) | Antrean, fulfillment dan keuangan |
| Data | [Skema](../../backend/src/db/schema/shop.ts), [migrasi](../../backend/src/db/migrations/) | PostgreSQL dan Drizzle |

Konfirmasi versi dan penggunaan aktual Next.js App Router, React, TypeScript strict, Tailwind, shadcn/ui, Radix, Lucide dan TanStack Query sebelum memilih pola. Pisahkan komponen, klien API, layanan domain, adapter eksternal dan akses data. Pakai Zod pada input dan respons eksternal. Hindari any tanpa alasan terdokumentasi. Gunakan kembali kontrak, helper dan komponen. Semua harga, stok, pembayaran dan otorisasi diputuskan di backend.

## Navigasi admin

| Area | Tujuan |
|---|---|
| Ringkasan | KPI, aktivitas, peringatan dan tindakan |
| Pesanan | Semua, menunggu pembayaran, diproses, perlu tinjauan, refund |
| Produk | Daftar, tambah, kategori, varian, harga |
| Supplier | Ringkasan, katalog, impor, pemetaan, sinkronisasi, rekonsiliasi |
| Pembayaran | Transaksi, metode, settlement, refund |
| Keuangan | Ringkasan, buku besar, pemasukan, pengeluaran, top up, kurs USDT, laba rugi, arus kas, laporan |
| Pengaturan | Toko, aturan harga, supplier, gateway, notifikasi, audit log |

Gunakan URL langsung yang tahan refresh dan navigasi maju atau mundur. Simpan filter yang aman di query parameter. Gunakan tampilan bersama untuk refund dan pengaturan yang diakses dari beberapa menu. Pisahkan komponen berdasarkan tanggung jawab.

Ikuti [tema](../catatan1.md), [detail visual](../detail_visual.md) dan [stack](../techstack.md) dengan skill porto-design-system serta shadcn bila relevan. Gunakan grid tegas, garis tipis, kontras terukur, spasi konsisten, angka sejajar, status berlabel dan gerakan ringan. Pertahankan tema terang dan gelap, navigasi keyboard dan tabel responsif. Hindari animasi dekoratif pada transaksi.

## Migrasi dan kompatibilitas

- Audit relasi sebelum menambah tabel. Bedakan produk supplier, produk toko, varian dan pemetaan. Pisahkan identitas supplier pada constraint. Gunakan FK, indeks komposit sesuai pola query, paginasi, timestamp konsisten dan arsip aman untuk entitas berhistori.
- Catat isolation level, constraint unik event dan referensi, urutan penguncian serta mekanisme konflik. Pisahkan snapshot historis dan data berjalan.
- Gunakan SQL migrasi Drizzle yang dapat ditinjau. Tambah struktur kompatibel, isi data lama secara bertahap, validasi sebelum memperketat constraint. Jangan hapus migrasi lama, reset database atau menjalankan db push ke produksi.
- Uji jalur database kosong dan upgrade berisi data sintetis. Periksa jumlah dan relasi data sebelum dan sesudah termasuk tabel portfolio. Dokumentasikan backup, urutan rilis, kompatibilitas versi lama, rollback aplikasi dan koreksi maju yang menjaga data.

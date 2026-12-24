# Progres pengembangan PAWA Shop

[Spesifikasi](master_specification.md) · [Aturan status](execution_rules.md) · [Pengujian](testing_strategy.md)

## Checkpoint aktif

- **Status** — IMPLEMENTATION_COMPLETE_WITH_EXTERNAL_BLOCKERS. 53 tugas COMPLETED, 2 BLOCKED.
- **Terhambat** — [P1-005](#p1-005-bukti) menunggu kunci baca ProdSeller. [P5-002](#p5-002-bukti) menunggu akun dan key sandbox DOKU.
- **Berikutnya** — Sediakan salah satu akses di atas. Tidak ada pekerjaan internal yang tertunda dari 55 tugas ini.
- **Kondisi kerja** — Perubahan belum di-commit. HEAD tetap `9fdf895`.

## [0 · Audit dan fondasi](phases/00_foundation.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P0-001](phases/00_foundation.md#p0-001) | Audit repository | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p0-001-bukti) |
| [P0-002](phases/00_foundation.md#p0-002) | Baseline | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p0-002-bukti) |
| [P0-003](phases/00_foundation.md#p0-003) | Kontrak lintas modul | P0 | COMPLETED | IMPLEMENTED · [bukti](#p0-003-bukti) |
| [P0-004](phases/00_foundation.md#p0-004) | Fondasi data | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p0-004-bukti) |
| [P0-005](phases/00_foundation.md#p0-005) | Isolasi lingkungan | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p0-005-bukti) |

## [1 · Integrasi supplier](phases/01_supplier.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P1-001](phases/01_supplier.md#p1-001) | Kontrak ProdSeller | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p1-001-bukti) |
| [P1-002](phases/01_supplier.md#p1-002) | Klien server | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p1-002-bukti) |
| [P1-003](phases/01_supplier.md#p1-003) | Kuota dan retry | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p1-003-bukti) |
| [P1-004](phases/01_supplier.md#p1-004) | Dashboard supplier | P1 | COMPLETED | MOCK_VERIFIED · [bukti](#p1-004-bukti) |
| [P1-005](phases/01_supplier.md#p1-005) | Verifikasi baca | P1 | BLOCKED | EXTERNALLY_BLOCKED · [bukti](#p1-005-bukti) |

## [2 · Katalog dan manajemen produk](phases/02_product_management.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P2-001](phases/02_product_management.md#p2-001) | Model produk | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p2-001-bukti) |
| [P2-002](phases/02_product_management.md#p2-002) | Katalog admin | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p2-002-bukti) |
| [P2-003](phases/02_product_management.md#p2-003) | Impor | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p2-003-bukti) |
| [P2-004](phases/02_product_management.md#p2-004) | CRUD produk | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p2-004-bukti) |
| [P2-005](phases/02_product_management.md#p2-005) | Kategori | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p2-005-bukti) |
| [P2-006](phases/02_product_management.md#p2-006) | Sinkronisasi aman | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p2-006-bukti) |
| [P2-007](phases/02_product_management.md#p2-007) | Penjadwalan | P2 | COMPLETED | MOCK_VERIFIED · [bukti](#p2-007-bukti) |

## [3 · Harga dan proteksi laba](phases/03_pricing.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P3-001](phases/03_pricing.md#p3-001) | Strategi harga | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p3-001-bukti) |
| [P3-002](phases/03_pricing.md#p3-002) | Simulator dan pratinjau | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p3-002-bukti) |
| [P3-003](phases/03_pricing.md#p3-003) | Kurs | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p3-003-bukti) |
| [P3-004](phases/03_pricing.md#p3-004) | Batas laba | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p3-004-bukti) |
| [P3-005](phases/03_pricing.md#p3-005) | Snapshot | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p3-005-bukti) |

## [4 · Storefront dinamis](phases/04_storefront.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P4-001](phases/04_storefront.md#p4-001) | Katalog publik | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-001-bukti) |
| [P4-002](phases/04_storefront.md#p4-002) | Detail produk | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-002-bukti) |
| [P4-003](phases/04_storefront.md#p4-003) | Keranjang | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-003-bukti) |
| [P4-004](phases/04_storefront.md#p4-004) | Wishlist | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-004-bukti) |
| [P4-005](phases/04_storefront.md#p4-005) | Akun dan checkout | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-005-bukti) |
| [P4-006](phases/04_storefront.md#p4-006) | Keadaan UI | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p4-006-bukti) |

## [5 · Pembayaran dan refund](phases/05_payment.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P5-001](phases/05_payment.md#p5-001) | Kontrak gateway | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p5-001-bukti) |
| [P5-002](phases/05_payment.md#p5-002) | Sandbox eksternal | P1 | BLOCKED | EXTERNALLY_BLOCKED · [bukti](#p5-002-bukti) |
| [P5-003](phases/05_payment.md#p5-003) | Metode pembayaran | P1 | COMPLETED | MOCK_VERIFIED · [bukti](#p5-003-bukti) |
| [P5-004](phases/05_payment.md#p5-004) | Checkout final | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p5-004-bukti) |
| [P5-005](phases/05_payment.md#p5-005) | Webhook dan rekonsiliasi | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p5-005-bukti) |
| [P5-006](phases/05_payment.md#p5-006) | Operasi pembayaran | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p5-006-bukti) |
| [P5-007](phases/05_payment.md#p5-007) | Refund | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p5-007-bukti) |

## [6 · Fulfillment dan pengiriman digital](phases/06_fulfillment.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P6-001](phases/06_fulfillment.md#p6-001) | Worker tahan gangguan | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p6-001-bukti) |
| [P6-002](phases/06_fulfillment.md#p6-002) | Pra-pembelian | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p6-002-bukti) |
| [P6-003](phases/06_fulfillment.md#p6-003) | Pembelian ambigu | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p6-003-bukti) |
| [P6-004](phases/06_fulfillment.md#p6-004) | Unit dan aktivasi | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p6-004-bukti) |
| [P6-005](phases/06_fulfillment.md#p6-005) | Penyimpanan dan akses | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p6-005-bukti) |
| [P6-006](phases/06_fulfillment.md#p6-006) | Halaman pesanan | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p6-006-bukti) |
| [P6-007](phases/06_fulfillment.md#p6-007) | Notifikasi | P2 | COMPLETED | LOCALLY_TESTED · [bukti](#p6-007-bukti) |

## [7 · Keuangan dan rekonsiliasi](phases/07_finance.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P7-001](phases/07_finance.md#p7-001) | Jurnal | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-001-bukti) |
| [P7-002](phases/07_finance.md#p7-002) | Saldo supplier | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-002-bukti) |
| [P7-003](phases/07_finance.md#p7-003) | Rekonsiliasi supplier | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p7-003-bukti) |
| [P7-004](phases/07_finance.md#p7-004) | Beban operasional | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-004-bukti) |
| [P7-005](phases/07_finance.md#p7-005) | Settlement | P0 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-005-bukti) |
| [P7-006](phases/07_finance.md#p7-006) | Ringkasan | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-006-bukti) |
| [P7-007](phases/07_finance.md#p7-007) | Laporan dan ekspor | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-007-bukti) |
| [P7-008](phases/07_finance.md#p7-008) | Grafik | P2 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-008-bukti) |
| [P7-009](phases/07_finance.md#p7-009) | Peringatan | P2 | COMPLETED | LOCALLY_TESTED · [bukti](#p7-009-bukti) |

## [8 · Validasi terpadu dan audit akhir](phases/08_hardening.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P8-001](phases/08_hardening.md#p8-001) | Integritas terpadu | P0 | COMPLETED | MOCK_VERIFIED · [bukti](#p8-001-bukti) |
| [P8-002](phases/08_hardening.md#p8-002) | Operasional | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p8-002-bukti) |
| [P8-003](phases/08_hardening.md#p8-003) | Regresi dan UI | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p8-003-bukti) |
| [P8-004](phases/08_hardening.md#p8-004) | Serah terima | P1 | COMPLETED | LOCALLY_TESTED · [bukti](#p8-004-bukti) |

## Klasifikasi awal

Kondisi pada HEAD `9fdf895` sebelum perubahan.

| Fitur | Klasifikasi | Kekurangan utama |
|---|---|---|
| Akun dan OTP | IMPLEMENTED | — |
| Adapter ProdSeller | PARTIALLY_IMPLEMENTED | Tanpa circuit breaker, POST ambigu diulang |
| Sinkronisasi katalog | PARTIALLY_IMPLEMENTED | Tanpa histori harga, jadwal dan deteksi katalog parsial |
| Manajemen produk admin | PARTIALLY_IMPLEMENTED | Hanya harga dan aktivasi varian |
| Harga | PARTIALLY_IMPLEMENTED | Tanpa target margin, batas laba dan quote |
| Etalase, keranjang, wishlist | MOCK_ONLY | Data statis di `shop/src/data/products.ts` |
| Pembayaran dan webhook | MOCK_ONLY | Refund langsung disetujui |
| Fulfillment | MOCK_ONLY | Tanpa niat beli dan resolusi tinjauan |
| Keuangan | PARTIALLY_IMPLEMENTED | Tanpa jurnal, settlement dan ekspor Excel atau PDF |
| Peringatan dan pemantauan | NOT_IMPLEMENTED | — |

## Baseline

2026-12-24, HEAD `9fdf895`, Linux, Node 24.13.0, pnpm 10.29.2.

| Proyek | Sebelum | Sesudah |
|---|---|---|
| Backend typecheck dan build | berhasil | berhasil |
| Backend test, PGlite | 33/33 | 61/61, 0 dilewati |
| Backend test, PostgreSQL 16 | tidak dijalankan | 61/61, 0 dilewati |
| Shop typecheck, lint, build | berhasil | berhasil |
| Shop test | berhasil | 5/5 |
| Shop `storefront.spec.ts` | tidak dijalankan | 8/8 |
| Panel `admin.spec.ts` | tidak ada | 8/8 |
| Frontend tsc, lint, build | berhasil | berhasil |

Tes impor massal dijalankan terpisah karena memerlukan lebih dari 25 produk supplier. Pada jalan lengkap tes itu dilewati, jadi hasil 8/8 adalah gabungan 7 dan 1.

`backend/tests/blog-public-list-red.test.mjs` gagal. Berkas itu milik pekerjaan blog yang belum di-commit, di luar Shop, dan memang ditulis untuk selalu gagal. Delapan tes portfolio di `frontend/tests` lulus.

## Bug yang ditemukan

| Bug | Dampak | Perbaikan |
|---|---|---|
| Biaya pembelian salah saat pekerjaan diperiksa ulang | HPP terlalu besar dan akun 1310 tidak kembali ke nol | Subquery di `journal.ts` diperbaiki. Tes regresi gagal pada kode lama dan lulus pada kode baru |
| Draf tidak menampilkan harga | Admin tidak dapat memeriksa laba sebelum tayang | `draftOffer` di `checkout.ts`, dengan tes |
| Batas 120 permintaan per menit untuk panel | Panel terkunci saat berpindah halaman cepat | Batas panel 300, mutasi tetap 30 |
| Grafik tidak menyusut saat layar mengecil | Halaman bergeser horizontal | `charts.tsx` |

Dua bug pertama berasal dari kode baru dalam siklus ini, bukan dari versi sebelumnya.

## Catatan bukti

Semua entri: 2026-12-24, HEAD `9fdf895` dengan perubahan lokal, Linux, Node 24.13.0. Tes tanpa nama berkas berada di `backend/src/shop/tests/`. Perintah ada di [operasional](../shop_operations.md#pengujian) dan [README Shop](../../shop/README.md#pemeriksaan). Tangkapan layar terpilih ada di [`docs/evidence/shop/`](../evidence/shop/).

### P0-001 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Peta awal fitur ada di bagian [Klasifikasi awal](#klasifikasi-awal). Empat panduan Shop, skrip dan migrasi dibaca sebelum perubahan.
- **Bukti** — `git status`, `git log`, pembacaan kode

### P0-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Node 24.13.0, pnpm 10.29.2, HEAD `9fdf895`. Lihat [Baseline](#baseline).
- **Bukti** — Backend 33/33, seluruh typecheck, lint dan build berhasil sebelum perubahan
- **Batas** — Proyek meminta pnpm 10.22.0 dan Node 22. Instalasi 10.22.0 di mesin ini rusak, jadi dipakai 10.29.2

### P0-003 bukti

COMPLETED · IMPLEMENTED

- **Implementasi** — [`docs/shop_operations.md`](../shop_operations.md): pemilik data, alur checkout hingga settlement, kegagalan setelah pembayaran, jurnal dan keputusan terbuka.
- **Bukti** — Alur ditelusuri lewat tes `P8 one correlation ID links checkout to every journal`
- **Batas** — Keputusan akuntansi menunggu pemilik

### P0-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Migrasi `0030_shop_platform.sql`: 17 tabel, constraint, indeks dan trigger jurnal. Skema di `backend/src/db/schema/shop.ts`.
- **Bukti** — Tes `P0-004 upgrade keeps legacy orders`, instalasi kosong di PGlite dan PostgreSQL 16, `drizzle-kit check`. Tidak ada tabel di luar `shop_` yang disentuh
- **Batas** — Belum diuji pada salinan database produksi

### P0-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/config.ts`, `backend/src/shop/permissions.ts`. Mode diperiksa saat startup dan sebelum setiap efek.
- **Bukti** — Tes `P0-005 unsafe environment combinations`, `P0-005 a job from another origin`, `permissions separate staff duties`

### P1-001 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/providers/contract.ts`, `prodseller.ts`. Enam kapabilitas dicocokkan dengan dokumentasi resmi pada 24 Desember 2026.
- **Bukti** — `provider.test.ts` 6 tes dengan transport tiruan
- **Batas** — Idempotensi `POST /orders` tidak dijamin dokumentasi, sehingga `replaySafe=false`

### P1-002 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Origin terkunci, redirect mati, Zod, timeout dan galat tersanitasi.
- **Bukti** — Tes `documented endpoints`, `errors redact supplier responses` untuk 400 sampai 500, jaringan dan respons rusak

### P1-003 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Kuota bersama di database, `Retry-After`, backoff dengan jitter, circuit breaker 5 kegagalan.
- **Bukti** — Tes `P1-003`, `shared budget rejects request 301`, `P6-003`
- **Batas** — Circuit breaker per proses, kuota lintas replika

### P1-004 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/admin/supplier.ts`, `frontend/src/features/admin/shop/supplier.tsx`. Saldo gagal tampil sebagai belum dicek.
- **Bukti** — `admin.spec.ts` saldo dan sinkronisasi. Tes `P7-003`

### P1-005 bukti

BLOCKED · EXTERNALLY_BLOCKED

- **Implementasi** — Klien baca, panel dan `SHOP_ALLOW_SUPPLIER_READ` siap.
- **Bukti** — Hanya transport tiruan. Tidak ada permintaan ke akun ProdSeller
- **Batas** — **Pemilik:** owner toko. **Perlu:** `PRODSELLER_API_KEY` berizin baca di `backend/.env`. **Dampak:** bentuk respons nyata dan saldo belum terbukti

### P2-001 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Produk supplier, produk, varian dan pemetaan terpisah. ID eksternal unik per supplier, SKU unik.
- **Bukti** — Tes `P2-003 import is idempotent`, `migration and seed are repeatable`

### P2-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `GET /supplies`, `frontend/src/features/admin/shop/supplier.tsx`.
- **Bukti** — `admin.spec.ts` impor massal: pilihan bertahan lintas halaman. Tes `P2-002/004/005`

### P2-003 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `POST /import/preview`, `POST /import`. Hasil per baris.
- **Bukti** — Tes `P2-003`, `admin.spec.ts` impor massal

### P2-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/catalog.ts`, `frontend/src/features/admin/shop/products.tsx`. Pemetaan status di [panduan admin](../shop_admin.md#produk-dan-impor).
- **Bukti** — Tes `P2-002/004/005`, `P2-004 a draft shows its price`, `admin.spec.ts` draf sampai arsip
- **Batas** — Gambar berupa URL atau path. Belum ada unggah berkas di panel

### P2-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Rute `/categories`. Kategori terpakai tidak dapat diarsipkan.
- **Bukti** — Tes `P2-002/004/005`

### P2-006 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/sync.ts`: kunci per supplier, histori harga, penolakan katalog kosong atau hilang lebih dari separuh.
- **Bukti** — Tes `P2-006/007`, `migration and seed`. Penolakan juga terlihat di uji browser saat 40 produk hilang

### P2-007 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `SHOP_SCHEDULED_SYNC`, `SHOP_SYNC_INTERVAL_MINUTES`, durasi dan jumlah perubahan di log.
- **Bukti** — Tes `P2-006/007 two schedulers run one sync, stale results lose`
- **Batas** — Default mati

### P3-001 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/pricing.ts` sebagai satu kalkulator.
- **Bukti** — Tes `P3-001 strategies match the reference figures`, `all pricing policies`

### P3-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `POST /pricing/simulate`, pratinjau impor dan checkout memakai fungsi yang sama.
- **Bukti** — `admin.spec.ts` simulator, tes `P3-001` dan `P2-003`

### P3-003 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Kurs manual, waktu efektif, buffer dan umur maksimum. Kurs otomatis tiap jam dari Indodax dengan cadangan CoinGecko (`backend/src/shop/rates.ts`), berjalan di proses API.
- **Bukti** — Tes `P3-003/004 rates expire` dan `P3-003 automatic rate`
- **Batas** — Lonjakan di atas 5% ditahan sampai admin mengisi kurs

### P3-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Urutan produk, kategori, global. Pengecualian bertanggal dan masuk audit.
- **Bukti** — Tes `P3-003/004`, `P7-009`

### P3-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `shop_quotes`, `pricing_snapshot`, `discount_share`, `fee_share`.
- **Bukti** — Tes `P3-005/P5-004`

### P4-001 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/store.ts`, `shop/src/components/storefront.tsx`. `products.ts` statis dihapus.
- **Bukti** — `storefront.spec.ts`: dua kolom di delapan lebar, kategori satu baris, filter URL, API mati tanpa dummy

### P4-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `shop/src/components/product/product-view.tsx`.
- **Bukti** — `storefront.spec.ts` varian dan jumlah. Tes `P4 public responses carry no internal fields`

### P4-003 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `shop_cart_items`, `shop/src/context/shop.tsx`.
- **Bukti** — Tes `P4-003/004`, `storefront.spec.ts` tamu ke akun dan perubahan harga

### P4-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `shop_wishlist_items`, `/api/shop/wishlist`.
- **Bukti** — Tes `P4-003/004`, `storefront.spec.ts` perangkat kedua

### P4-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Better Auth dipertahankan. Email aktivasi per unit di checkout.
- **Bukti** — `auth.test.ts` 3 tes, `storefront.spec.ts` OTP lewat penampung SMTP, tes `real Better Auth cookie`
- **Batas** — Reset kata sandi memakai alur PORTO yang sudah ada

### P4-006 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Skeleton, kosong, galat, coba lagi dan stok habis.
- **Bukti** — 32 tangkapan layar di empat viewport, terang dan gelap, tanpa overflow atau galat console

### P5-001 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/billing/gateway.ts` dengan kapabilitas eksplisit.
- **Bukti** — Tes `timeouts, retries and cancellation`, `P5-007`

### P5-002 bukti

BLOCKED · EXTERNALLY_BLOCKED

- **Implementasi** — Adapter DOKU Checkout sandbox di `backend/src/shop/billing/doku.ts`. Pembayaran di halaman DOKU, notifikasi bertanda tangan, dan cek status lewat server.
- **Bukti** — `backend/src/shop/tests/doku.test.ts` dengan server DOKU tiruan yang memeriksa tanda tangan menurut dokumentasi
- **Batas** — **Pemilik:** owner toko. **Perlu:** QRIS aktif di akun sandbox dan Notification URL yang dapat dijangkau DOKU. Sandbox asli sudah diuji pada 2026-12-24 dengan VA BRI: buat pembayaran, bayar di simulator, status lunas lewat cek status, dan pesanan demo terkirim. Belum terbukti: QRIS (`PAYMENT CHANNEL IS INACTIVE`) dan notifikasi asli dari DOKU. Refund dan pembatalan lewat API tidak didukung adapter ini. Gateway live `doku-live` (khusus VA) sudah ada, mati secara default, dan baru diuji dengan DOKU tiruan
- **Webhook** — `POST /api/shop/payments/webhooks/doku`. Path ini ikut ditandatangani dan harus sama dengan Notification URL di dashboard. Live memakai `/api/shop/payments/webhooks/doku-live`
- **Menyalakan live** — Isi `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `SHOP_STOREFRONT_URL=https://shop.pawa.my.id` dan `SHOP_ALLOW_PAYMENT=true` di `backend/.env` production, mulai ulang backend, lalu aktifkan bank di Admin > Shop > Pengaturan > Metode bayar. Semua bank mulai nonaktif
- **Bank live** — Bank harus muncul di DOKU Settings > Checkout Appearance > Payment Methods Settings. Status ACTIVE di menu Service saja belum cukup. Pada 2026-12-25 hanya Sinarmas yang muncul dan diterima `/checkout/v1/payment`. BRI ditolak dengan `PAYMENT CHANNEL IS INACTIVE` dan menunggu DOKU
- **Mematikan live** — `SHOP_ALLOW_PAYMENT=false` menutup pembayaran baru. Biarkan key tetap terisi sampai pembayaran yang terbuka selesai diperiksa
- **Setelah lunas** — Pesanan asli berhenti di MANUAL_REVIEW. Admin membeli sendiri di supplier, lalu mengisi hasil dan modalnya di detail pesanan (aksi DELIVER). Refund dan pencatatannya masih di luar aplikasi
- **Syarat sebelum live** — SMTP di `backend/.env` production masih kosong. Tanpa itu kode pendaftaran pembeli dan email pesanan tidak terkirim. Sesudah diisi, `SHOP_SEND_EMAILS=true` menyalakan email pesanan dari proses API

### P5-003 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — QRIS, virtual account, e-wallet, transfer dan retail sebagai metode mock.
- **Bukti** — Tes `IDR fee rounding`, `P3-005/P5-004`
- **Batas** — Tarif seed hanya ilustrasi

### P5-004 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/billing/checkout.ts`. Payment dibuat setelah commit.
- **Bukti** — Tes `authenticated checkout`, `P3-005/P5-004`, `timeouts, retries and cancellation`

### P5-005 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Inbox webhook, HMAC mock, rekonsiliasi server.
- **Bukti** — Tes `signature, timestamp, amount`, `expiry sweep`, `missed event reconciles`, `late verified payment`
- **Batas** — Tanda tangan provider nyata menunggu P5-002

### P5-006 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `frontend/src/features/admin/shop/payments.tsx`, `frontend/src/features/admin/shop/orders.tsx`.
- **Bukti** — `admin.spec.ts`, tes `permissions separate staff duties`

### P5-007 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/billing/refunds.ts`, `shop_refund_lines`.
- **Bukti** — Tes `P5-007`, `partial and full refunds`, `admin.spec.ts` pengajuan sampai selesai

### P6-001 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `backend/src/shop/fulfillment.ts`: row lock, token, sewa 90 detik, backoff.
- **Bukti** — Tes `P6-001/003`, `timeout retries stable key`. Dua worker nyata berjalan selama uji browser

### P6-002 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Mode, pemetaan, stok, harga, margin dan saldo diperiksa sebelum niat beli.
- **Bukti** — Tes `P6-002`
- **Batas** — Pembelian produksi mati

### P6-003 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `purchase_started_at`, `payload_hash`, resolusi admin.
- **Bukti** — Tes `P6-003`, `P6-001/003`, `supplier conflict goes to review`

### P6-004 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Unit per pengiriman, satu email per unit.
- **Bukti** — Tes `Kasus wajib: five licences`, `paid activation polls`

### P6-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — AES-256-GCM, reveal dengan audit, `no-store`.
- **Bukti** — Tes `permissions separate staff duties and protect delivery contents`, `paid activation`
- **Batas** — Rotasi kunci belum tersedia

### P6-006 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `shop/src/components/billing/orders.tsx`, `/orders/[invoiceNumber]`.
- **Bukti** — `storefront.spec.ts`, 16 tangkapan layar pesanan

### P6-007 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/billing/notices.ts`: antrean dan deduplikasi.
- **Bukti** — Tes billing dengan pengirim tiruan dan retry. 40 email transaksi diterima penampung SMTP lokal selama uji browser
- **Batas** — SMTP tidak menjamin tepat satu pengiriman

### P7-001 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/journal.ts` dan trigger database.
- **Bukti** — Tes `P7-001` dua kasus, `P0-004`. Pada data uji browser, jurnal tidak seimbang = 0
- **Batas** — Lihat [Bug](#bug-yang-ditemukan)

### P7-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — Rata-rata tertimbang per supplier.
- **Bukti** — Tes `P7-002`

### P7-003 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — `shop_supplier_balances` dengan resolusi teraudit.
- **Bukti** — Tes `P7-003`

### P7-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/recurring.ts`, `backend/src/shop/admin/finance.ts`.
- **Bukti** — Tes `P7-004`, `admin.spec.ts` beban dan pembalikan
- **Batas** — Bukti berupa URL, bukan unggahan

### P7-005 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/settlement.ts`.
- **Bukti** — Tes `P7-005`, `admin.spec.ts` batch sampai rekonsiliasi
- **Batas** — Pencocokan otomatis menunggu gateway nyata

### P7-006 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/report.ts`, `frontend/src/features/admin/shop/dashboard.tsx`. Setiap KPI menuju jurnal.
- **Bukti** — Tes `admin report separates receipts`, `P7-007`, `admin.spec.ts`

### P7-007 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/export.ts`: 12 laporan.
- **Bukti** — Tes `P7-007`, `admin.spec.ts` mengunduh CSV, Excel dan PDF
- **Batas** — PDF hanya laba rugi dan arus kas

### P7-008 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `frontend/src/features/admin/shop/charts.tsx`, SVG tanpa dependensi baru, tooltip, keyboard dan tabel.
- **Bukti** — `admin.spec.ts` empat viewport, tinjauan tangkapan layar

### P7-009 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/alerts.ts`.
- **Bukti** — Tes `P7-009`
- **Batas** — Tampil di panel, tidak dikirim lewat email

### P8-001 bukti

COMPLETED · MOCK_VERIFIED

- **Implementasi** — Seluruh alur impor sampai laporan.
- **Bukti** — 61/61 di PGlite dan 61/61 di PostgreSQL 16, 16/16 uji browser
- **Batas** — Sandbox dan baca nyata belum ada

### P8-002 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `backend/src/shop/admin/operations.ts`, `GET /api/shop/health`.
- **Bukti** — Tes `P8 one correlation ID`, respons health `ready`
- **Batas** — Metrik per proses. Belum ada uji beban

### P8-003 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `operations.tsx` lama dan katalog statis dihapus.
- **Bukti** — Matriks akhir di bawah. Sembilan rute portfolio merespons 200 tanpa galat halaman
- **Batas** — Panel admin memakai tema terang tetap seperti sebelumnya

### P8-004 bukti

COMPLETED · LOCALLY_TESTED

- **Implementasi** — `docs/shop_*.md`, `shop/README.md`, `backend/.env.example`.
- **Bukti** — Klaim dicocokkan dengan kode
- **Batas** — Checklist produksi masih terbuka

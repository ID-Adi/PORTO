# Progres pengembangan PAWA Shop

[Spesifikasi](master_specification.md) · [Aturan status](execution_rules.md) · [Pengujian](testing_strategy.md)

## Checkpoint aktif

- **Berikutnya** — P0-001. Verifikasi HEAD dan kondisi kerja sebelum mengubah kode.
- **Cakupan** — 55 tugas. TODO berarti belum dinilai terhadap spesifikasi ini. Sebagian fungsi sudah ada.
- **Baseline aplikasi** — Belum dicatat untuk siklus implementasi ini. Jalankan P0-002.
- **Keputusan eksternal** — Konfirmasi gateway sandbox dan kebijakan akuntansi sebelum menutup bagian terkait. Pekerjaan mock dapat berjalan.

## [0 · Audit dan fondasi](phases/00_foundation.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P0-001](phases/00_foundation.md#p0-001) | Audit repository | P0 | TODO | — |
| [P0-002](phases/00_foundation.md#p0-002) | Baseline | P0 | TODO | — |
| [P0-003](phases/00_foundation.md#p0-003) | Kontrak lintas modul | P0 | TODO | — |
| [P0-004](phases/00_foundation.md#p0-004) | Fondasi data | P0 | TODO | — |
| [P0-005](phases/00_foundation.md#p0-005) | Isolasi lingkungan | P0 | TODO | — |

## [1 · Integrasi supplier](phases/01_supplier.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P1-001](phases/01_supplier.md#p1-001) | Kontrak ProdSeller | P0 | TODO | — |
| [P1-002](phases/01_supplier.md#p1-002) | Klien server | P0 | TODO | — |
| [P1-003](phases/01_supplier.md#p1-003) | Kuota dan retry | P0 | TODO | — |
| [P1-004](phases/01_supplier.md#p1-004) | Dashboard supplier | P1 | TODO | — |
| [P1-005](phases/01_supplier.md#p1-005) | Verifikasi baca | P1 | TODO | — |

## [2 · Katalog dan manajemen produk](phases/02_product_management.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P2-001](phases/02_product_management.md#p2-001) | Model produk | P1 | TODO | — |
| [P2-002](phases/02_product_management.md#p2-002) | Katalog admin | P1 | TODO | — |
| [P2-003](phases/02_product_management.md#p2-003) | Impor | P1 | TODO | — |
| [P2-004](phases/02_product_management.md#p2-004) | CRUD produk | P1 | TODO | — |
| [P2-005](phases/02_product_management.md#p2-005) | Kategori | P1 | TODO | — |
| [P2-006](phases/02_product_management.md#p2-006) | Sinkronisasi aman | P0 | TODO | — |
| [P2-007](phases/02_product_management.md#p2-007) | Penjadwalan | P2 | TODO | — |

## [3 · Harga dan proteksi laba](phases/03_pricing.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P3-001](phases/03_pricing.md#p3-001) | Strategi harga | P0 | TODO | — |
| [P3-002](phases/03_pricing.md#p3-002) | Simulator dan pratinjau | P1 | TODO | — |
| [P3-003](phases/03_pricing.md#p3-003) | Kurs | P0 | TODO | — |
| [P3-004](phases/03_pricing.md#p3-004) | Batas laba | P0 | TODO | — |
| [P3-005](phases/03_pricing.md#p3-005) | Snapshot | P0 | TODO | — |

## [4 · Storefront dinamis](phases/04_storefront.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P4-001](phases/04_storefront.md#p4-001) | Katalog publik | P1 | TODO | — |
| [P4-002](phases/04_storefront.md#p4-002) | Detail produk | P1 | TODO | — |
| [P4-003](phases/04_storefront.md#p4-003) | Keranjang | P1 | TODO | — |
| [P4-004](phases/04_storefront.md#p4-004) | Wishlist | P1 | TODO | — |
| [P4-005](phases/04_storefront.md#p4-005) | Akun dan checkout | P0 | TODO | — |
| [P4-006](phases/04_storefront.md#p4-006) | Keadaan UI | P1 | TODO | — |

## [5 · Pembayaran dan refund](phases/05_payment.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P5-001](phases/05_payment.md#p5-001) | Kontrak gateway | P0 | TODO | — |
| [P5-002](phases/05_payment.md#p5-002) | Sandbox eksternal | P1 | TODO | — |
| [P5-003](phases/05_payment.md#p5-003) | Metode pembayaran | P1 | TODO | — |
| [P5-004](phases/05_payment.md#p5-004) | Checkout final | P0 | TODO | — |
| [P5-005](phases/05_payment.md#p5-005) | Webhook dan rekonsiliasi | P0 | TODO | — |
| [P5-006](phases/05_payment.md#p5-006) | Operasi pembayaran | P1 | TODO | — |
| [P5-007](phases/05_payment.md#p5-007) | Refund | P0 | TODO | — |

## [6 · Fulfillment dan pengiriman digital](phases/06_fulfillment.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P6-001](phases/06_fulfillment.md#p6-001) | Worker tahan gangguan | P0 | TODO | — |
| [P6-002](phases/06_fulfillment.md#p6-002) | Pra-pembelian | P0 | TODO | — |
| [P6-003](phases/06_fulfillment.md#p6-003) | Pembelian ambigu | P0 | TODO | — |
| [P6-004](phases/06_fulfillment.md#p6-004) | Unit dan aktivasi | P0 | TODO | — |
| [P6-005](phases/06_fulfillment.md#p6-005) | Penyimpanan dan akses | P0 | TODO | — |
| [P6-006](phases/06_fulfillment.md#p6-006) | Halaman pesanan | P1 | TODO | — |
| [P6-007](phases/06_fulfillment.md#p6-007) | Notifikasi | P2 | TODO | — |

## [7 · Keuangan dan rekonsiliasi](phases/07_finance.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P7-001](phases/07_finance.md#p7-001) | Jurnal | P0 | TODO | — |
| [P7-002](phases/07_finance.md#p7-002) | Saldo supplier | P0 | TODO | — |
| [P7-003](phases/07_finance.md#p7-003) | Rekonsiliasi supplier | P0 | TODO | — |
| [P7-004](phases/07_finance.md#p7-004) | Beban operasional | P1 | TODO | — |
| [P7-005](phases/07_finance.md#p7-005) | Settlement | P0 | TODO | — |
| [P7-006](phases/07_finance.md#p7-006) | Ringkasan | P1 | TODO | — |
| [P7-007](phases/07_finance.md#p7-007) | Laporan dan ekspor | P1 | TODO | — |
| [P7-008](phases/07_finance.md#p7-008) | Grafik | P2 | TODO | — |
| [P7-009](phases/07_finance.md#p7-009) | Peringatan | P2 | TODO | — |

## [8 · Validasi terpadu dan audit akhir](phases/08_hardening.md)

| ID | Tugas | Prioritas | Status | Bukti atau hambatan |
|---|---|---|---|---|
| [P8-001](phases/08_hardening.md#p8-001) | Integritas terpadu | P0 | TODO | — |
| [P8-002](phases/08_hardening.md#p8-002) | Operasional | P1 | TODO | — |
| [P8-003](phases/08_hardening.md#p8-003) | Regresi dan UI | P1 | TODO | — |
| [P8-004](phases/08_hardening.md#p8-004) | Serah terima | P1 | TODO | — |

## Catatan bukti

Tambahkan entri per ID dan tautkan dari kolom bukti. Gunakan satu entri baru saat hasil berubah. Jangan menimpa riwayat kegagalan.

```text
ID / tanggal / HEAD / lingkungan / status
Prasyarat, klasifikasi awal dan kriteria yang diperiksa
Implementasi, file, endpoint dan migrasi
Perintah, cakupan tes, hasil, jumlah lulus/gagal/dilewati, lokasi bukti
Keterbatasan, keputusan, hambatan dan syarat untuk melanjutkan
Langkah berikutnya
```

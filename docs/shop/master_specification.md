# PAWA Shop — Spesifikasi induk

PAWA Shop menjual produk digital melalui supplier reseller. Pembeli memilih varian, mengonfirmasi harga, membayar dan menerima produk secara aman. Admin mengelola katalog, risiko harga, pemenuhan pesanan dan pencatatan keuangan dari **/admin/shop**.

**Mulai sesi** — Salin [prompt eksekusi](execution_prompt.md). Baca [aturan kerja](execution_rules.md), buka [checklist](development_progress.md) dan pilih tugas berikutnya. Membaca dokumen ini saja tidak memberi izin menjalankan transaksi.

## Peta fase

| Spesifikasi dan bukti penerimaan | Prasyarat fase | Tugas |
|---|---|---:|
| [**0 · Audit dan fondasi**](phases/00_foundation.md) | — | 5 |
| [**1 · Integrasi supplier**](phases/01_supplier.md) | 0 | 5 |
| [**2 · Katalog dan manajemen produk**](phases/02_product_management.md) | 1 | 7 |
| [**3 · Harga dan proteksi laba**](phases/03_pricing.md) | 2 | 5 |
| [**4 · Storefront dinamis**](phases/04_storefront.md) | 3 | 6 |
| [**5 · Pembayaran dan refund**](phases/05_payment.md) | 3, 4 | 7 |
| [**6 · Fulfillment dan pengiriman digital**](phases/06_fulfillment.md) | 5 | 7 |
| [**7 · Keuangan dan rekonsiliasi**](phases/07_finance.md) | 3, 5, 6 | 9 |
| [**8 · Validasi terpadu dan audit akhir**](phases/08_hardening.md) | 0–7 | 4 |

Nomor fase pada tabel berlaku untuk seluruh dokumen ini. Pricing mendahului storefront. Fase 0 menyiapkan kontrak jurnal sebelum pembayaran, fase 7 menyelesaikan pencatatan dan laporan. P2-003 dapat dikembangkan lebih dahulu dan ditutup setelah P3-002. Hambatan eksternal hanya menahan pekerjaan yang benar-benar bergantung padanya.

## Kontrak bersama

| Acuan | Keputusan yang dicari |
|---|---|
| [Arsitektur](architecture.md) | Pemilik data, rute, UI, migrasi dan batas modul |
| [Status transaksi](transaction_states.md) | Transisi, efek samping, antrean dan pemulihan |
| [Aturan keuangan](financial_rules.md) | Rumus, jurnal, pembulatan dan KPI |
| [Keamanan](security_requirements.md) | Izin, lingkungan, data sensitif dan integrasi |
| [Strategi uji](testing_strategy.md) | Perintah, skenario, viewport dan bukti |
| [Penerimaan](acceptance_criteria.md) | Kriteria selesai dan laporan akhir |

## Sumber implementasi

Gunakan [akun](../shop_auth.md), [reseller](../shop_reseller.md), [pembayaran](../shop_payments.md) dan [admin](../shop_admin.md) sebagai panduan implementasi sebelumnya. Konfirmasi kondisi aktual melalui kode, migrasi dan tes. Spesifikasi fase mendeskripsikan target. Catat gap saat kode berbeda. Jika panduan lama menyarankan retry pembelian yang hasilnya ambigu, ikuti aturan aman di kontrak transaksi sampai jaminan supplier terverifikasi.

Domain yang direncanakan adalah **pawa.my.id** dan **shop.pawa.my.id**. Supplier utama ProdSeller menggunakan USDT, toko menggunakan IDR dan zona bisnis **Asia/Makassar**. Penetapan gateway dan kebijakan akuntansi produksi memerlukan keputusan owner. Jangan menyimpulkan kesiapan operasional dari kelengkapan checklist saja.

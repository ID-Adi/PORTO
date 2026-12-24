# Fase 1 — Integrasi supplier

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../security_requirements.md)

**Fase prasyarat** 0. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P1-001

**Kontrak ProdSeller · P0**

Audit providers/contract.ts, prodseller.ts, index.ts, demo.ts dan budget.ts. Cocokkan saldo, daftar dan detail produk, buat order, riwayat dan status order dengan [dokumentasi resmi](https://prodseller.com/api-docs/). Catat tanggal, metode, skema, paginasi, batas, galat dan jaminan idempotensi.

**Bukti penerimaan** — Uji enam kapabilitas lewat transport tiruan dan fixture tersanitasi. Tandai perilaku tanpa bukti sebagai belum terverifikasi. Jangan mengarang endpoint.

## P1-002

**Klien server · P0**

Verifikasi origin https://prodseller.com/v1 dan header X-API-Key dari PRODSELLER_API_KEY di backend. Kunci tujuan dan redirect. Gunakan Zod, timeout, error tersanitasi, pemantauan dan pemeriksaan kesehatan.

**Bukti penerimaan** — Uji sukses, key salah, respons invalid, timeout, 429 dan 5xx. Pastikan log dan respons bebas rahasia.

## P1-003

**Kuota dan retry · P0**

Bagikan anggaran request antarreplika dan worker. Hormati Retry-After, batasi retry aman dengan exponential backoff dan jitter. Evaluasi circuit breaker. Pisahkan akses baca dari pembelian.

**Bukti penerimaan** — Uji kuota paralel, jeda dan pemulihan. Timeout POST tanpa jaminan terverifikasi masuk tinjauan tanpa pembelian kedua.

## P1-004

**Dashboard supplier · P1**

Di /admin/shop tampilkan nama, status aktif, konfigurasi, koneksi terakhir yang berhasil, saldo aktual USDT, estimasi IDR, saldo buku dan selisih, waktu sinkronisasi terakhir, jumlah total, tersedia, habis serta galat.

**Bukti penerimaan** — Admin dapat tes koneksi, refresh saldo, aktif/nonaktif, sinkronisasi, lihat histori dan ulangi sinkronisasi gagal. Render berulang memakai cache bertanda waktu. Data gagal tidak tampil sebagai saldo nol.

## P1-005

**Verifikasi baca · P1**

Hanya jika izin baca dan kredensial tersedia, validasi saldo dan katalog melalui klien baca. Jika tidak, gunakan mock dan catat hambatan eksternal.

**Bukti penerimaan** — Pisahkan bukti mock dan baca nyata. Tidak ada POST pembelian atau paparan data sensitif.

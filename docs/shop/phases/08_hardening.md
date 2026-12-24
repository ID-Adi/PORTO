# Fase 8 — Validasi terpadu dan audit akhir

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../acceptance_criteria.md)

**Fase prasyarat** 0–7. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P8-001

**Integritas terpadu · P0**

Jalankan alur impor hingga laporan dan skenario gagal dari matriks uji. Audit status, locking, otorisasi, idempotensi, jurnal, privasi dan pencocokan seluruh unit.

**Bukti penerimaan** — Lampirkan bukti regresi, pemulihan setelah crash, rekonsiliasi dan isolasi antarlingkungan. Pisahkan mock, sandbox dan baca nyata.

## P8-002

**Operasional · P1**

Pantau latensi dan error API, kuota, sinkronisasi gagal, usia pembayaran, webhook gagal, heartbeat worker, panjang antrean, job tertua, dead-letter, durasi fulfillment, tinjauan manual, posting gagal dan selisih settlement.

**Bukti penerimaan** — Telusuri checkout hingga jurnal melalui correlation ID tersanitasi. Uji health dan readiness bila relevan. Dokumentasikan pemulihan serta batas performa.

## P8-003

**Regresi dan UI · P1**

Audit arsitektur, query, indeks, paginasi, kode mati, galat, env, navigasi admin, aksesibilitas, responsivitas dan fungsi portfolio di luar Shop.

**Bukti penerimaan** — Jalankan seluruh matriks uji, bandingkan baseline dan periksa diff termasuk file baru. Laporkan setiap tes gagal atau dilewati.

## P8-004

**Serah terima · P1**

Perbarui panduan dan .env.example tanpa rahasia, checklist dan laporan. Tinjau langkah upgrade, pemulihan, worker, troubleshooting dan kesiapan produksi.

**Bukti penerimaan** — Setiap klaim memiliki bukti. Nyatakan keputusan eksternal yang tertunda dan pekerjaan internal tersisa secara terpisah.

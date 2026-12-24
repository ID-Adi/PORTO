# Fase 3 — Harga dan proteksi laba

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../financial_rules.md)

**Fase prasyarat** 2. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P3-001

**Strategi harga · P0**

Pusatkan FIXED_PRICE, PERCENTAGE_MARKUP, FIXED_MARKUP dan TARGET_MARGIN pada backend. Terapkan presisi, urutan diskon dan biaya, pembulatan dan proteksi pembagi nol.

**Bukti penerimaan** — Uji contoh acuan, batas margin, pecahan, biaya tetap dan persen, harga impas, pembulatan dan laba negatif.

## P3-002

**Simulator dan pratinjau · P1**

Sediakan input harga supplier, kurs, markup atau target margin, biaya pembayaran, diskon, biaya lain dan pembulatan. Kembalikan modal, rekomendasi, laba kotor dan bersih estimasi, markup, margin dan harga impas.

**Bukti penerimaan** — Bandingkan simulator, pratinjau impor P2-003 dan checkout dengan input sama. Selisih harus dapat dijelaskan oleh versi aturan atau waktu.

## P3-003

**Kurs · P0**

Kelola kurs manual, histori, waktu efektif, buffer, umur maksimum, fallback terbatas ke kurs sah dan sumber otomatis opsional.

**Bukti penerimaan** — Uji kurs hilang, masa depan, kedaluwarsa dan berubah. Histori transaksi selesai tetap sama.

## P3-004

**Batas laba · P0**

Atur minimum laba IDR global, margin global, kategori dan produk, kenaikan maksimum harga supplier, pembulatan, repricing otomatis dan override manual. Dokumentasikan prioritas aturan.

**Bukti penerimaan** — Tandai margin rendah, beri peringatan admin dan blokir sesuai kebijakan. Override tercatat dan tidak melewati proteksi rugi tanpa otorisasi.

## P3-005

**Snapshot · P0**

Simpan versi aturan, harga supplier, kurs, harga jual, diskon, alokasi biaya, biaya dan laba estimasi per item. Catat biaya aktual dan laba realisasi sebagai hasil terpisah setelah fulfillment.

**Bukti penerimaan** — Uji perubahan harga setelah invoice, jumlah alokasi tepat dan perhitungan ulang histori tanpa kurs terbaru.

# Fase 7 — Keuangan dan rekonsiliasi

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../financial_rules.md)

**Fase prasyarat** 3, 5, 6. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P7-001

**Jurnal · P0**

Hubungkan setiap event ke jurnal berpasangan, debit dan kredit IDR seimbang, referensi unik, histori, reversal dan kunci idempotensi. Rancang saldo awal serta transisi data lama tanpa posting ganda.

**Bukti penerimaan** — Uji posting berulang dan paralel, transaksi tidak seimbang, koreksi, refund, pembayaran kedua, histori dan migrasi ledger.

## P7-002

**Saldo supplier · P0**

Catat tanggal top up, USDT diterima, IDR dibayar, biaya, kurs efektif, sumber, referensi, catatan, bukti jika tersedia, pembuat dan reversal. Bedakan biaya akuisisi dan harga pengganti.

**Bukti penerimaan** — Uji beberapa top up dengan kurs berbeda, pembelian dan pengembalian saldo. Top up tidak langsung masuk HPP.

## P7-003

**Rekonsiliasi supplier · P0**

Bandingkan saldo API dengan saldo awal, top up, pembelian, refund supplier dan penyesuaian. Tampilkan selisih USDT dan IDR, kurs, waktu, histori dan selisih terbuka.

**Bukti penerimaan** — Uji pembacaan gagal, transaksi dalam proses dan selisih. Koreksi memerlukan otorisasi, alasan dan jejak audit. Tidak ada adjustment otomatis.

## P7-004

**Beban operasional · P1**

Kelola kategori, tanggal, nominal, sumber, deskripsi, referensi, pengulangan, lampiran bila tersedia, pembuat dan histori koreksi. Kategori awal meliputi domain, hosting, server, pemasaran, langganan, operasional, transaksi dan lainnya.

**Bukti penerimaan** — Uji beban berulang, koreksi lewat reversal dan cegah duplikasi biaya otomatis.

## P7-005

**Settlement · P0**

Catat pembayaran bruto, fee, piutang neto, tanggal, referensi, status, nominal diterima, selisih dan sisa. Dukung rekonsiliasi manual, otomatis bila tersedia, pembayaran parsial, adjustment dan rekonsiliasi refund.

**Bukti penerimaan** — Uji settlement parsial dan berulang, fee dipotong di sumber, refund sebelum dan sesudah pencairan. Tidak ada pengakuan penjualan kedua.

## P7-006

**Ringkasan · P1**

Sajikan semua KPI sesuai kamus keuangan, sumber angka, periode, waktu data terakhir dan penelusuran ke transaksi.

**Bukti penerimaan** — Cocokkan pendapatan, HPP, laba, kas, kewajiban dan saldo dengan jurnal pada periode yang sama.

## P7-007

**Laporan dan ekspor · P1**

Sediakan harian, mingguan, bulanan dan rentang khusus. Laporan laba rugi, arus kas, penjualan per produk dan kategori, laba per produk, biaya supplier, performa metode bayar, refund, beban, saldo supplier dan settlement.

**Bukti penerimaan** — CSV dan Excel mengikuti seluruh filter termasuk data lintas halaman. PDF untuk laporan utama minimal laba rugi dan arus kas. Uji zona waktu, total, karakter khusus dan teks yang menyerupai formula.

## P7-008

**Grafik · P2**

Gunakan pustaka yang tersedia jika sesuai. Buat grafik interaktif pendapatan vs laba, penjualan harian, laba bulanan, distribusi beban dan metode bayar, produk teratas, belanja supplier, tren refund dan histori saldo.

**Bukti penerimaan** — Filter waktu sinkron dengan laporan, angka konsisten, label terbaca di mobile dan data kosong ditangani.

## P7-009

**Peringatan · P2**

Atur ambang saldo rendah, margin negatif, kenaikan harga, kurs usang, selisih saldo, settlement terlambat, rasio refund tinggi, fulfillment macet dan selisih transaksi tak wajar.

**Bukti penerimaan** — Uji batas ambang, hak admin, deduplikasi dan pemulihan kondisi tanpa spam.

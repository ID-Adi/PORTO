# Aturan harga dan keuangan internal

[Spesifikasi](master_specification.md) · [Pricing](phases/03_pricing.md) · [Keuangan](phases/07_finance.md)

## Harga dan presisi

Gunakan satu modul moneter backend. Tetapkan skala IDR, USDT, kurs, markup, margin, biaya dan biaya rata-rata setelah audit skema. Gunakan decimal atau satuan minor yang sesuai. Kirim nilai presisi sebagai string desimal atau satuan minor yang aman. Jangan ubah ke JavaScript Number untuk kalkulasi bisnis.

Misalkan C adalah modal supplier dalam IDR termasuk biaya langsung yang belum tercakup, P harga sebelum diskon, D diskon tetap, S = P − D, F biaya tetap merchant, A biaya lain per unit dan f tarif gateway atas S. Gunakan pecahan untuk tarif. Contoh berikut berlaku bila basis fee adalah S dan merchant menanggungnya.

| Ukuran | Perhitungan |
|---|---|
| Harga tetap | P sesuai nilai admin yang lolos proteksi |
| Markup tetap atau persen | P = C + tambahan atau C × (1 + markup) |
| Markup aktual | (S − C) / C |
| Margin kotor | (S − C) / S |
| Estimasi laba setelah biaya | S × (1 − f) − C − F − A |
| Target margin setelah biaya m | P minimum = D + (C + F + A) / (1 − f − m) |
| Harga impas | Rumus target dengan m = 0 |

Tolak penyebut tidak positif untuk target. Tampilkan rasio tidak terdefinisi bila basis nol. Untuk diskon persentase, biaya bertingkat atau fee pembeli, gunakan basis kontrak aktual dan uji ulang hasil akhir. Atur mode, tahap dan kelipatan pembulatan. Bulatkan rekomendasi ke atas sesuai kelipatan lalu periksa ulang profit. Alokasikan sisa diskon, biaya dan refund secara deterministik dengan pemecah seri berupa ID stabil. Jumlah alokasi harus identik dengan total dokumen.

**Uji acuan** — 5 USDT × Rp16.500 = Rp82.500. Tanpa biaya dan diskon, markup 20% menghasilkan Rp99.000 dengan margin kotor sekitar 16,67%. Target margin 20% menghasilkan Rp103.125 sebelum pembulatan kelipatan.

## Quote dan histori

Simpan ID quote, versi aturan, waktu hitung dan kedaluwarsa, varian, jumlah, kurs, modal, diskon dan biaya. Validasi ulang sebelum konfirmasi. Setelah metode dan biaya final disetujui, bekukan snapshot dan invoice. Perubahan supplier berikutnya hanya mengubah evaluasi kelayakan fulfillment. Jangan menagih tambahan diam-diam. Simpan realisasi terpisah dari estimasi.

## Kebijakan dan jurnal

Gunakan double-entry untuk ledger internal dengan IDR sebagai mata uang pembukuan. Contoh di bawah mengasumsikan penjualan bruto sebagai prinsipal dan pengakuan saat unit diserahkan. Konfirmasi peran prinsipal atau agen, perlakuan biaya, kebijakan refund, kurs dan pengakuan dengan owner sebelum penggunaan produksi. Jangan menyamakan contoh dengan kebijakan akuntansi yang sudah disetujui.

| Event | Debit | Kredit |
|---|---|---|
| Top up | Aset saldo supplier | Bank |
| Pembayaran tervalidasi | Piutang gateway | Kewajiban pelanggan |
| Unit diserahkan | Kewajiban pelanggan | Penjualan |
| Modal unit diserahkan | HPP | Saldo supplier atau aset dalam proses |
| Fee merchant | Beban gateway | Piutang gateway |
| Settlement diterima | Bank | Piutang gateway |
| Beban operasional dibayar | Beban operasional | Bank |
| Refund disetujui | Kewajiban pelanggan atau retur sesuai pengakuan sebelumnya | Utang refund |
| Refund dibayarkan | Utang refund | Bank atau piutang gateway |

Jika supplier mendebit sebelum penyerahan, pindahkan biaya ke aset dalam proses dan keluarkan ke HPP sekali saat penyerahan. Pisahkan refund supplier, biaya yang tidak dikembalikan dan selisih kurs terealisasi. Setiap jurnal memakai referensi unik, jenis transaksi, entitas dan ID sumber, kunci idempotensi, aktor, waktu, uraian, mata uang dan nilai asli, kurs bila relevan, akun serta debit dan kredit IDR. Tolak jurnal tidak seimbang. Jurnal terposting hanya dikoreksi dengan reversal tertaut dan entri pengganti.

Evaluasi rata-rata tertimbang per saldo supplier. Biaya unit baru = (nilai buku IDR sebelumnya + biaya perolehan top up) / (USDT sebelumnya + USDT bersih diterima). Hindari menghitung fee top up dua kali. Dokumentasikan pilihan dan penanganan saldo nol. Bedakan kurs perolehan, kurs berjalan, kurs jual dengan buffer, realisasi dan biaya pengganti.

## Kamus KPI

| KPI | Definisi internal pada model contoh |
|---|---|
| Penjualan bruto dan neto | Nilai unit diserahkan sebelum diskon, lalu dikurangi diskon dan retur atas penjualan yang sudah diakui |
| HPP dan laba kotor | Modal aktual unit diserahkan. Laba kotor = penjualan neto − HPP |
| Beban dan laba operasi | Kurangi laba kotor dengan beban operasi, gateway dan supplier yang belum masuk HPP. Pisahkan setiap kategori |
| Margin operasi | Laba operasi / penjualan neto bila basis positif |
| Pembayaran dan refund | Arus pelanggan yang terverifikasi dan pengembalian selesai, terpisah dari penjualan dan settlement |
| Kas diterima dan tersedia | Mutasi kas masuk aktual dan saldo bank atau kas setelah mutasi serta pembatasan. Jangan tambahkan piutang gateway |
| Pending settlement | Sisa piutang gateway setelah fee, refund, koreksi dan pencairan terkait |
| Kewajiban fulfillment | Pembayaran untuk unit belum dipenuhi yang belum dialihkan ke utang refund |
| Saldo supplier | Aktual API bertanda waktu dibanding buku awal + top up + refund supplier − pembelian ± koreksi. Selisih = aktual − buku |

Gunakan satu layanan laporan untuk dashboard, grafik dan ekspor. Simpan waktu absolut dan gunakan interval awal inklusif hingga akhir eksklusif dalam Asia/Makassar. Dokumentasikan tanggal pengakuan setiap metrik dan batas minggu. Pisahkan arus kas dari laba serta estimasi dari realisasi.

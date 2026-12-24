# Fase 6 — Fulfillment dan pengiriman digital

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../transaction_states.md)

**Fase prasyarat** 5. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P6-001

**Worker tahan gangguan · P0**

Gunakan antrean persisten, klaim melalui row lock, token dan masa sewa, batas konkurensi, retry aman dengan backoff, batas percobaan, dead-letter, pemantauan dan pemulihan job macet.

**Bukti penerimaan** — Simulasikan dua worker, restart setelah klaim, job duplikat, lease kedaluwarsa dan worker lama kembali. Tidak ada efek ganda.

## P6-002

**Pra-pembelian · P0**

Sesudah PAID valid, cek mode, mapping, harga terkini, stok, saldo dan batas laba. Buat intensi pembelian persisten sebelum HTTP, kirim ke mock atau sandbox dan pantau status.

**Bukti penerimaan** — Uji saldo kurang, stok habis, kenaikan harga, mapping invalid dan maintenance. Pembelian produksi tetap mati.

## P6-003

**Pembelian ambigu · P0**

Gunakan constraint unik, kunci stabil, payload tetap dan referensi supplier. Rekonsiliasi sebelum retry manual atau otomatis. Jika hasil tidak pasti dan idempotensi tidak dijamin, hentikan di MANUAL_REVIEW.

**Bukti penerimaan** — Uji timeout sesudah supplier menerima, respons invalid, crash sebelum penyimpanan hasil dan referensi duplikat. Tidak ada pembelian ulang buta atau perpindahan supplier.

## P6-004

**Unit dan aktivasi · P0**

Petakan batch ke unit internal. Dukung kode instan, lisensi, akun, aktivasi email, tautan, instruksi khusus atau manual hanya sesuai kontrak. Validasi dan konfirmasi satu email per unit jika diperlukan.

**Bukti penerimaan** — Uji jumlah email salah, aktivasi tertunda atau gagal dan pengiriman sebagian. Unit berhasil tidak dibeli ulang. Alokasi biaya dan refund dapat ditelusuri.

## P6-005

**Penyimpanan dan akses · P0**

Enkripsi payload sensitif saat tersimpan, dekripsi di server setelah otorisasi, masking, aksi lihat dan salin, audit akses dan larangan shared cache. Admin tidak melihat rahasia secara default.

**Bukti penerimaan** — Uji pemilik, pelanggan lain, admin tanpa izin dan sesi kedaluwarsa. Tidak ada konten sensitif pada log, cache bersama, email atau respons daftar.

## P6-006

**Halaman pesanan · P1**

Tampilkan invoice, detail produk dan pembayaran, status terpisah, timeline, instruksi aktivasi, akses aman, dukungan dan refund. Tandai selesai setelah pengiriman terkonfirmasi dan terbitkan event keuangan.

**Bukti penerimaan** — Uji sukses, parsial dan tinjauan manual. Pembayaran tetap PAID saat fulfillment gagal. Pelanggan dan admin mendapat informasi yang sesuai tanpa refund prematur.

## P6-007

**Notifikasi · P2**

Pakai infrastruktur SMTP existing melalui antrean dan deduplikasi untuk invoice dibuat, pembayaran diterima atau kedaluwarsa, proses, terkirim, selesai, tinjauan manual, refund diproses dan selesai.

**Bukti penerimaan** — Uji retry dan duplikat dengan penampung email lokal. Kegagalan kirim tidak membatalkan transaksi atau mengirim pesan sungguhan.

# Fase 5 — Pembayaran dan refund

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../transaction_states.md)

**Fase prasyarat** 3, 4. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P5-001

**Kontrak gateway · P0**

Pertahankan mock. Abstraksikan buat dan cek pembayaran, verifikasi dan normalisasi webhook, metode, rekonsiliasi settlement, pembatalan, permintaan dan cek refund sesuai kapabilitas.

**Bukti penerimaan** — Uji kontrak mock dan penolakan kapabilitas tak tersedia. Siapkan konfigurasi, skema dan UI tanpa mengunci pilihan provider.

## P5-002

**Sandbox eksternal · P1**

Gunakan hanya provider pilihan owner, dokumentasi resmi terkini dan kredensial sandbox di backend. Catat versi kontrak, callback, cara verifikasi dan status yang didukung.

**Bukti penerimaan** — Buktikan alur sandbox atau tandai BLOCKED dengan kebutuhan provider, akses sandbox dan URL callback. Jangan mengarang algoritma atau meminta secret lewat chat.

## P5-003

**Metode pembayaran · P1**

Siapkan QRIS, virtual account, e-wallet, transfer bank dan retail sesuai dukungan. Atur aktif, biaya tetap dan persen, penanggung biaya, minimum, maksimum, durasi kedaluwarsa dan urutan.

**Bukti penerimaan** — Uji batas nominal, metode nonaktif dan perbedaan biaya merchant dengan pembeli. Tampilkan hanya metode yang tersedia.

## P5-004

**Checkout final · P0**

Validasi stok dan harga, buat quote, pilih metode, hitung biaya, konfirmasi pembeli, bekukan snapshot dan buat invoice. Buat payment dengan referensi stabil di luar transaksi DB lalu tampilkan instruksi.

**Bukti penerimaan** — Uji klik ganda, timeout pembuatan payment, quote kedaluwarsa dan nominal yang dimanipulasi. Redirect pembeli tidak mengubah status menjadi PAID.

## P5-005

**Webhook dan rekonsiliasi · P0**

Verifikasi tanda tangan sesuai kontrak, replay, identitas merchant, invoice, referensi, nominal dan mata uang. Rekam event, pembayaran dan job secara atomik. Rekonsiliasi status melalui server.

**Bukti penerimaan** — Uji sukses, gagal, kedaluwarsa, terlambat, duplikat, pembayaran kedua berbeda, nominal salah, webhook invalid, paralel dan terbalik. Satu fulfillment untuk satu hak pembelian.

## P5-006

**Operasi pembayaran · P1**

Admin dapat mencari invoice, filter status, melihat detail, metode, referensi, biaya pembayaran dan merchant, timeline, status settlement serta cek ulang.

**Bukti penerimaan** — Cek ulang berulang tidak menggandakan jurnal. Uji akses admin dan penolakan pelanggan.

## P5-007

**Refund · P0**

Pisahkan permintaan, persetujuan, pengiriman dan rekonsiliasi refund. Catat aktor, alasan, referensi dan histori. Batasi nilai kumulatif sesuai sisa hak.

**Bukti penerimaan** — Uji refund penuh dan parsial, penolakan, approval paralel, status tidak pasti, duplikasi dan alokasi per unit. Tidak ada refund nyata.

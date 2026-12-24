# Siklus transaksi dan pemulihan

[Spesifikasi](master_specification.md) · [Keuangan](financial_rules.md) · [Keamanan](security_requirements.md)

Nama berikut merupakan model target. Petakan ke skema aktual sebelum menambah status. Semua transisi di luar daftar ditolak sampai ada aturan dan tes eksplisit. Catat status lama dan baru, sumber, event, waktu, aktor, alasan dan correlation ID. Gunakan pemeriksaan versi atau row lock. Jangan sediakan endpoint perubahan status bebas.

| Domain dan aktor | Transisi yang diizinkan | Syarat dan dampak |
|---|---|---|
| Order · checkout | PENDING_PAYMENT → CANCELLED atau PAID | Batalkan hanya jika belum dibayar. Pembayaran terverifikasi memicu antrean |
| Order · worker | PAID → PROCESSING → PARTIALLY_COMPLETED atau COMPLETED | Selesai setelah seluruh unit terpenuhi. PARTIALLY_COMPLETED → COMPLETED saat sisa terkirim |
| Order · sistem dan peninjau | Status terbuka → MANUAL_REVIEW → status sah sesuai bukti | Rekonsiliasi sebelum lanjut. Dokumentasikan resolusi parsial dan hak refund |
| Payment · gateway terverifikasi | PENDING → PAID, FAILED, EXPIRED atau CANCELLED | Cocokkan referensi, merchant, nilai dan mata uang. Event lama tidak menurunkan PAID |
| Payment · rekonsiliasi | EXPIRED, FAILED atau CANCELLED → PAID hanya dengan konfirmasi pembayaran terlambat | Catat dana dan tahan order untuk tinjauan. Jangan mulai fulfillment otomatis |
| Payment · layanan refund | PAID → PARTIALLY_REFUNDED atau REFUNDED | Hanya refund selesai mengubah total. Refund parsial berikutnya tidak boleh melampaui pembayaran |
| Fulfillment · worker | NOT_STARTED → QUEUED → PROCESSING → AWAITING_SUPPLIER, PARTIALLY_DELIVERED atau DELIVERED | Hanya hak pembayaran sah. AWAITING_SUPPLIER → PARTIALLY_DELIVERED atau DELIVERED berdasarkan hasil supplier |
| Fulfillment · worker dan peninjau | PARTIALLY_DELIVERED → DELIVERED, tahap aktif → FAILED atau MANUAL_REVIEW | FAILED → MANUAL_REVIEW. Kembali ke QUEUED hanya untuk unit yang terbukti belum dibeli. Hasil terkonfirmasi dapat langsung dicatat sesuai bukti |
| Refund · pemohon, penyetuju dan gateway | REQUESTED → REJECTED atau APPROVED → PROCESSING → COMPLETED atau FAILED | Cek kewenangan dan sisa alokasi. Tahan hasil ambigu untuk rekonsiliasi sebelum percobaan berikutnya |
| Settlement · keuangan | PENDING → PARTIALLY_SETTLED atau SETTLED → RECONCILED | Parsial dapat berlanjut sampai lunas. Selisih → DISPUTED, kembali ke keadaan terbukti setelah koreksi diaudit |

## Jaminan pemrosesan

1. Validasi webhook sesuai kontrak. Dalam satu transaksi, deduplikasi inbox berdasarkan provider, lingkungan dan event ID, kunci pembayaran, cocokkan jumlah serta referensi, catat histori lalu buat job atau outbox. Kirim respons sukses setelah commit. Event berbeda untuk pembayaran sama tidak boleh menggandakan efek. Dana kedua yang benar-benar masuk dicatat terpisah dan ditinjau.
2. Gunakan antrean persisten dengan pengiriman minimal sekali dan efek bisnis idempoten. Terapkan pola yang sama untuk fulfillment dan event jurnal, refund dan reversal, serta status dan notifikasi. Simpan ID unik, histori percobaan, waktu retry dan antrean gagal.
3. Klaim job lewat transaksi singkat. Simpan intensi, kunci stabil dan sidik payload sebelum HTTP. Jangan menahan transaksi selama HTTP. Tolak hasil worker dengan token usang. Setelah crash, periksa hasil sebelumnya sebelum klaim baru melakukan pembelian.
4. Jika ID eksternal diketahui, periksa status. Jika hasil belum pasti, rekonsiliasi melalui referensi resmi. Jangan mengandalkan keberadaan header Idempotency-Key sebagai bukti jaminan. Retry POST hanya bila kontrak menjamin deduplikasi untuk kunci, isi dan jendela waktu tersebut. Jika tidak, masuk MANUAL_REVIEW tanpa membeli ulang, mengganti supplier atau refund otomatis.
5. Lacak jumlah dipesan, dibeli, terkirim, gagal, tertunda dan direfund per item. Simpan referensi unit, batch, email aktivasi, status, payload terenkripsi, biaya aktual dan alokasi refund. Pembelian, pengiriman dan refund merupakan dimensi berbeda. Jangan menjumlahkan status yang tumpang tindih.

**Kasus wajib** — Lima lisensi masing-masing Rp100.000 sudah dibayar. Tiga terkirim, dua belum pasti. Catat tiga unit terpenuhi dan Rp200.000 belum terpenuhi tanpa mengulang batch. Pertahankan PAID. Tinjau dua unit tersisa sebelum menentukan pengiriman atau refund.

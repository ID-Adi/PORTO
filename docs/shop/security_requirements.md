# Keamanan dan isolasi lingkungan

[Spesifikasi](master_specification.md) · [Transaksi](transaction_states.md)

## Batas operasi

| Lingkungan | Pembayaran | Supplier |
|---|---|---|
| Development | Mock | Mock. Baca nyata terpisah hanya dengan izin |
| Test otomatis | Mock | Mock tanpa kredensial produksi |
| Sandbox | Sandbox resmi | Mock atau sandbox resmi |
| Produksi baca | Nonaktif | Baca sesuai izin |
| Produksi live | Kapabilitas masa depan | Di luar mandat eksekusi ini |

Validasi konfigurasi terpusat dengan Zod. Pisahkan flag akses baca, pembelian, pembuatan payment, refund, fulfillment otomatis, repricing dan sinkronisasi terjadwal. Matikan efek nyata secara default. Tolak kombinasi tidak aman saat startup dan sebelum melakukan efek samping. Ikat asal transaksi pada order, event dan job. Mock atau sandbox tidak boleh memicu supplier live. Demo tidak dapat mengesahkan transaksi live. Produksi tidak boleh memuat simulator atau fallback katalog dummy.

## Otorisasi

- Pertahankan Better Auth. Validasi sesi, role, permission dan kepemilikan pada server untuk setiap resource. Gunakan cookie HttpOnly, Secure dan SameSite sesuai lingkungan, CSRF, allowlist origin CORS yang sempit dan rate limit. Uji akses lintas subdomain dan akun.
- Petakan izin berikut ke mekanisme existing tanpa mengubah hak portfolio secara global. Pisahkan pengajuan dan persetujuan refund. Catat aktor, alasan, waktu, target dan hasil tindakan sensitif.

| Kelompok | Contoh izin target |
|---|---|
| Katalog dan harga | shop.product.manage, shop.supplier.sync, shop.pricing.manage |
| Operasi | shop.order.review, shop.refund.request, shop.refund.approve |
| Keuangan | shop.finance.view, shop.finance.post, shop.finance.reverse |
| Akses khusus | shop.delivery.reveal, shop.settings.manage |

Admin bawaan boleh membuka lagi isi dan lampiran yang dikirim manual tanpa shop.delivery.reveal. Isi dari supplier tetap membutuhkan izin itu. Keduanya tercatat di audit.

## Data sensitif

- Rahasia hanya di konfigurasi server terlindungi. Jangan gunakan NEXT_PUBLIC, localStorage, source code, contoh env, dokumentasi, chat, log aplikasi atau database, pesan error maupun bundle klien untuk token sesi atau kunci privat.
- Gunakan pustaka enkripsi teruji untuk penyimpanan delivery. Pisahkan kunci dari data, simpan versi kunci, dokumentasikan rotasi dan pemulihan. Dekripsi setelah otorisasi, batasi akses admin, audit reveal dan gunakan respons privat tanpa cache. Jangan sertakan payload pada notifikasi.
- Validasi input dan respons provider dengan Zod, sanitasi keluaran dan galat, batasi unggahan berdasarkan ukuran, isi, tipe dan hak akses. Gunakan DTO publik dengan daftar field eksplisit. Lindungi ekspor dari interpretasi teks sebagai formula.
- Verifikasi webhook sesuai format resmi termasuk raw body bila diperlukan. Terapkan deduplikasi dan pemeriksaan replay sesuai kontrak. Jangan mencatat payload mentah atau mengirim rahasia ke URL yang dapat diatur pengguna.

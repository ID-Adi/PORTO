# Akun PAWA Shop

Shop menggunakan database dan sesi Better Auth milik PORTO. Akun pelanggan baru mendapat peran `user`. Alamat `ADMIN_EMAIL` dicadangkan untuk proses seed. Login akun yang sudah ada tetap memakai kredensial PORTO.

## Menjalankan di lokal

1. Siapkan `backend/.env` dari `backend/.env.example` jika belum ada. Isi `DATABASE_URL`, `BETTER_AUTH_SECRET` acak, `BETTER_AUTH_URL=http://localhost:4002` dan `FRONTEND_URL` untuk situs PORTO. Jangan mengganti secret aktif saat menambahkan Shop.
2. Konfigurasikan `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` dan `SMTP_FROM` di backend. Gunakan kotak uji SMTP selama pengembangan. Hindari menyimpan kredensial di Git.
3. Jalankan `pnpm --dir backend install`, `pnpm --dir backend db:migrate` dan `pnpm --dir backend dev` dari root PORTO. Kode verifikasi memakai tabel Better Auth yang sudah tersedia.
4. Jalankan `pnpm install:shop` dan `pnpm dev:shop` di terminal lain. Buka [Shop lokal](http://localhost:3001). Gunakan hostname localhost untuk keduanya.

## Produksi

Tetapkan `NEXT_PUBLIC_BACKEND_URL` ke origin HTTPS API PORTO sebelum build Next.js. Gunakan domain API satu situs dengan [Shop](https://shop.pawa.my.id). Sesuaikan `BETTER_AUTH_URL` pada server dan jalankan dengan `NODE_ENV=production`. Tanpa URL API, toko menampilkan galat dan tidak memakai data contoh. Cookie khusus host API cukup untuk permintaan Shop yang memakai kredensial. Pertahankan konfigurasi domain cookie yang sudah diperlukan PORTO.

## Alur akun

Semua rute berikut berada di `/api/shop/auth`. Permintaan POST menggunakan JSON dan memerlukan Origin Shop yang diizinkan.

| Rute | Fungsi |
| --- | --- |
| POST /register-code | Mengirim kode ke email baru. Respons untuk email terdaftar sama tanpa pengiriman ulang. |
| POST /register | Memeriksa kode, membuat akun dari email dan kata sandi, menandai email terverifikasi dan membuka sesi. |
| POST /login | Memeriksa email dan kata sandi, lalu mengirim cookie HttpOnly persisten. |
| GET /session | Memvalidasi cookie saat halaman dimuat atau kembali fokus. Mengembalikan email atau user kosong. |
| POST /change-code | Memeriksa sesi dan kata sandi saat ini. Kode dikirim ke alamat dalam sesi. |
| POST /change-password | Memeriksa kode yang terikat pada sesi dan kata sandi lama. Mengganti kata sandi, mencabut sesi lama dan membuat sesi baru. |
| POST /logout | Mencabut sesi aktif dan menghapus cookie. |

Kode enam digit berlaku sepuluh menit dan disimpan sebagai HMAC. Permintaan ulang memiliki jeda satu menit. Kode terakhir hangus setelah lima percobaan salah atau satu penggunaan berhasil. Batas tiga pengiriman per lima menit per alamat atau akun dan batas total 60 email per menit berlaku per proses API. Untuk beberapa replika, gunakan juga pembatasan bersama di gateway.

React menyimpan profil di memori. Kata sandi dan kode hanya ada di formulir selama alur berlangsung. Web Storage digunakan untuk tema serta keranjang dan wishlist tamu. Keduanya digabungkan ke akun satu kali saat login, lalu salinan lokal dihapus. Cookie sesi mengikuti kebijakan Better Auth PORTO. Endpoint HTTP Better Auth bersama untuk sign-up/email, change-password dan set-password dinonaktifkan agar verifikasi wajib. Seed admin masih dapat menggunakan API internal.

## Pengujian

Jalankan `pnpm --dir backend test` untuk integrasi Hono, Better Auth dan PGlite dengan pengirim email tiruan. Jalankan `pnpm --dir shop test` untuk kontrak klien dan katalog. Uji browser memakai `pnpm --dir shop test:browser` saat Shop lokal aktif dan Chromium tersedia. Uji pengiriman ke kotak uji sebelum membuka pendaftaran publik.

# PAWA Shop

Frontend toko produk digital untuk `shop.pawa.my.id`. Folder `shop/` sejajar dengan `frontend/` dan `backend/` di repositori PORTO. Setiap aplikasi memiliki dependensi dan proses build sendiri. Katalog, keranjang, akun dan transaksi memakai backend PORTO. Tanpa API, toko menampilkan galat dan tombol coba lagi. Lihat [pengaturan akun dan SMTP](../docs/shop_auth.md).

## Pengembangan lokal

Gunakan Node.js 22 dan pnpm 10.22.0. Dari root PORTO, jalankan perintah berikut.

```sh
pnpm install:shop
pnpm dev:shop
```

Buka [localhost:3001](http://localhost:3001). Portofolio tetap memakai port 3000.

## Struktur frontend

Next.js App Router memakai React, TypeScript dengan mode strict, dan Tailwind CSS 4 melalui PostCSS. Komponen memakai utility Tailwind secara langsung. Tema mengikuti kelas `dark` dari next-themes.

| Lokasi | Tanggung jawab |
|---|---|
| `src/app/` | Halaman katalog, produk, checkout, pembayaran dan pesanan |
| `src/context/shop.tsx` | Keranjang dan wishlist tamu atau akun, termasuk penggabungan saat login |
| `src/components/catalog/` | Pencarian, filter, sampul, ikon kategori dan kartu produk |
| `src/components/product/` | Detail produk, varian dan jumlah |
| `src/components/cart/` | Panel keranjang |
| `src/components/billing/` | Checkout, pembayaran, riwayat dan detail transaksi |
| `src/components/account/` | Masuk, daftar, verifikasi email dan ganti kata sandi |
| `src/lib/` | Klien API katalog, transaksi dan akun |

Katalog memakai dua kolom pada semua ukuran layar. Breakpoint khusus toko berada di `src/app/globals.css`.

## Data dan interaksi

- Kelola produk dan harga di [panel admin](../docs/shop_admin.md). Sampul demo berada di `public/covers/`.
- Tombol `/` membuka pencarian. Kategori, urutan dan kata kunci tersimpan di URL.
- Harga dan stok diperiksa ulang di server. Perubahan harga harus disetujui pembeli sebelum checkout.
- Ikuti [panduan demo pembayaran](../docs/shop_payments.md) untuk database, mock gateway, worker dan SMTP uji.

## Pemeriksaan

```sh
pnpm --dir shop typecheck
pnpm lint:shop
pnpm test:shop
pnpm build:shop
```

Uji browser memerlukan backend demo yang sudah di-seed, worker, penampung SMTP dan server Shop. Pasang Chromium satu kali.

```sh
pnpm --dir shop exec playwright install chromium
pnpm --dir shop test:browser
```

| Variabel uji | Fungsi |
|---|---|
| `SHOP_TEST_PORT` | Port Shop bila 3001 terisi. Browser tetap melihat origin `localhost:3001` |
| `SHOP_TEST_MAIL` | Folder berisi email dari penampung SMTP. Tes OTP membacanya dari sini |
| `SHOP_TEST_ADMIN` | `email:sandi` admin uji untuk `tests/admin.spec.ts`. Tanpa ini tes admin dilewati |
| `SHOP_TEST_PANEL` | Origin panel admin, default `http://localhost:3000` |
| `SHOP_TEST_BUYERS` | Tiga akun uji `email:sandi` dipisah koma untuk `tests/chat-live.spec.ts`, belum punya percakapan. Tes ini juga memakai `SHOP_TEST_ADMIN` |

Jalankan tes admin setelah `test:browser`, karena tes refund memerlukan pesanan demo yang sudah selesai.

```sh
pnpm --dir shop exec playwright test tests/admin.spec.ts
```

## Chat

- Tamu dikenali lewat cookie HttpOnly berisi token acak. Server hanya menyimpan hash-nya.
- Setelah masuk, percakapan tamu ditautkan ke akun dari sesi server. Bila akun sudah punya percakapan, pesannya digabung menurut waktu.
- Token yang sudah ditautkan tidak berlaku lagi. Setelah keluar, browser mulai sebagai tamu baru dan percakapan akun tidak tampil.
- Admin membalas di panel Shop, tab Chat, dengan izin `shop.chat.manage`.
- Pemberitahuan langsung berlaku dalam satu proses API. Bila API dijalankan lebih dari satu proses, `ChatFeed` di `backend/src/shop/chat.ts` perlu saluran bersama.

## Publikasi mendatang

Shop memakai Next.js dengan halaman dinamis per invoice. Setelah build, gunakan `pnpm --dir shop start` untuk menjalankan versi lokal. Direktori `out/` dari versi statis lama sudah tidak digunakan. Domain masih berupa metadata dan indeks mesin pencari dinonaktifkan. Pembayaran dan supplier live belum diaktifkan.

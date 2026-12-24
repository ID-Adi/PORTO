# PAWA Shop

Frontend toko produk digital untuk `shop.pawa.my.id`. Folder `shop/` sejajar dengan `frontend/` dan `backend/` di repositori PORTO. Setiap aplikasi memiliki dependensi dan proses build sendiri. Katalog demo tetap dapat digunakan tanpa API. Fitur akun memakai backend PORTO. Lihat [pengaturan akun dan SMTP](../docs/shop_auth.md).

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
| `src/app/` | Halaman, metadata, tema, token Tailwind dan pola latar PAWA |
| `src/components/storefront.tsx` | Mengatur state halaman dan menghubungkan komponen |
| `src/components/catalog/` | Pencarian, filter, sampul, ikon kategori dan kartu produk |
| `src/components/cart/` | Ringkasan keranjang dan simulasi produk gratis |
| `src/components/billing/` | Checkout, pembayaran, riwayat dan detail transaksi |
| `src/components/account/` | Masuk, daftar, verifikasi email dan ganti kata sandi |
| `src/lib/shop-auth.ts` | Permintaan API akun dengan cookie sesi |
| `src/components/ui/` | Komponen umum seperti tombol |
| `src/hooks/` | State koleksi dan sinkronisasi penyimpanan browser |
| `src/data/` | Tipe produk, data contoh, pencarian dan pengurutan |

Breakpoint khusus toko berada di `src/app/globals.css`. Katalog menggunakan dua kolom pada semua ukuran layar. Di layar hingga 600 px, format file tersedia di detail produk agar kartu tetap ringkas.

## Data dan interaksi

- Ubah sembilan produk contoh di `src/data/products.ts` dan sampul di `public/covers/`.
- Gunakan tombol `/` untuk mencari berdasarkan judul, kategori, atau format. Katalog juga dapat diurutkan berdasarkan jumlah penjualan, tanggal, dan harga.
- Kuantitas, varian dan email aktivasi ditentukan di checkout. Status pembayaran selalu diambil dari backend.
- Ikuti [panduan demo pembayaran](../docs/shop_payments.md) untuk menyiapkan database, mock gateway, worker dan SMTP uji. Produk gratis menggunakan simulasi lokal terpisah.

## Pemeriksaan

```sh
pnpm --dir shop typecheck
pnpm lint:shop
pnpm test:shop
pnpm build:shop
```

Untuk menguji tampilan dan interaksi, jalankan server pengembangan di port 3001. Buka terminal lain dari root PORTO dan jalankan perintah berikut.

```sh
pnpm --dir shop exec playwright install chromium
pnpm --dir shop test:browser
```

## Publikasi mendatang

Shop memakai Next.js dengan halaman dinamis per invoice. Setelah build, gunakan `pnpm --dir shop start` untuk menjalankan versi lokal. Direktori `out/` dari versi statis lama sudah tidak digunakan. Domain masih berupa metadata dan indeks mesin pencari dinonaktifkan. Pembayaran dan supplier live belum diaktifkan.

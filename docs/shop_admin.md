# Admin PAWA Shop

Panel berada di [`/admin/shop`](http://localhost:3000/admin/shop) pada aplikasi `frontend`. Semua angka berasal dari API backend. Arsitektur, upgrade dan pemulihan ada di [operasional Shop](shop_operations.md).

## Persiapan

1. Siapkan [akun](shop_auth.md) dan [demo pembayaran](shop_payments.md) pada database pengembangan.
2. Dari root, jalankan `pnpm --dir backend db:migrate`, `pnpm --dir backend db:seed:admin` dan `pnpm --dir backend db:seed:shop`.
3. Jalankan `pnpm --dir backend dev`, `pnpm --dir backend shop:work`, `pnpm dev:frontend` dan `pnpm dev:shop` di terminal terpisah. `predev` milik frontend menghentikan proses lain di port 3000.
4. Masuk sebagai admin. Gunakan profil browser lain untuk pembeli.

## Bagian panel

Tab, tampilan, filter, tanggal dan dialog tersimpan di URL, jadi muat ulang serta tombol kembali tetap bekerja.

| Tab | Isi |
|---|---|
| Ringkasan | KPI per periode dengan tautan ke jurnal, grafik, peringatan dan pesanan terakhir |
| Pesanan | Cari invoice atau email, status, unit, riwayat, resolusi tinjauan, refund dan buka isi pengiriman bila berizin |
| Produk | Produk, varian, harga, kategori, simulator dan kurs |
| Supplier | Koneksi, saldo aktual dan buku, riwayat saldo, log sinkronisasi, katalog dan impor massal |
| Pembayaran | Transaksi, refund, metode dan webhook |
| Keuangan | Laba rugi, arus kas, buku besar, beban dan top up, settlement serta ekspor |
| Pengaturan | Batas laba, kurs, peringatan, metode bayar, akses staf, audit dan kondisi operasional |

## Hak akses

Admin tanpa baris staf memegang semua izin kecuali `shop.delivery.reveal`. Setelah baris staf dibuat, hanya izin yang tercantum yang berlaku. Akun nonadmin dengan baris staf hanya dapat membuka `/admin/shop`. Halaman portfolio tetap tertutup baginya.

| Izin | Kewenangan |
|---|---|
| `shop.product.manage` | Produk, kategori dan impor |
| `shop.pricing.manage` | Varian, harga, kurs, simulator dan pengecualian batas laba |
| `shop.supplier.sync` | Cek saldo, sinkronisasi dan aktif atau nonaktif supplier |
| `shop.order.review` | Pesanan, pembayaran dan resolusi tinjauan |
| `shop.refund.request`, `shop.refund.approve` | Mengajukan dan memutuskan refund |
| `shop.finance.view`, `shop.finance.post`, `shop.finance.reverse` | Melihat laporan, mencatat dan membalik entri |
| `shop.delivery.reveal` | Membuka isi pengiriman. Setiap pembukaan masuk audit |
| `shop.settings.manage` | Pengaturan, metode bayar, staf, audit dan operasional |

Aktifkan **Refund harus disetujui orang lain** bila toko dioperasikan lebih dari satu orang. Default-nya mati.

## Produk dan impor

1. Di **Supplier**, sinkronkan katalog. Produk baru tidak pernah tayang otomatis.
2. Di **Katalog dan impor**, pilih produk. Pilihan bertahan saat berpindah halaman.
3. Tentukan kategori dan aturan harga, lalu **Hitung pratinjau**. Modal, harga, biaya, laba dan margin dihitung oleh modul yang sama dengan checkout.
4. Impor. Hasil tampil per baris. Impor ulang tidak menimpa nama, deskripsi atau gambar yang sudah diubah.

| Status | Arti di data |
|---|---|
| Draf | Belum pernah tayang |
| Tayang | Aktif dan minimal satu varian bisa dijual |
| Nonaktif | Pernah tayang lalu disembunyikan |
| Habis | Tayang, tetapi stok supplier kosong |
| Arsip | Disembunyikan permanen. Histori pesanan tetap utuh dan produk dapat dipulihkan |

Tayang ditolak bila tidak ada varian yang memenuhi stok, kurs dan batas laba. Kategori yang masih dipakai tidak dapat diarsipkan.

## Harga dan batas laba

| Strategi | Harga per unit |
|---|---|
| `FIXED` | Harga jual IDR |
| `PERCENTAGE` | Modal × (1 + markup) |
| `NOMINAL` | Modal + nominal IDR |
| `TARGET_MARGIN` | (Modal + biaya tetap) / (1 − tarif gateway − target margin) + diskon |

- Selain `FIXED`, hasil dibulatkan ke atas menurut kelipatan pembulatan. Laba lalu diperiksa lagi.
- Batas laba berlaku dengan urutan produk, kategori, lalu global.
- Kurs memakai entri terbaru yang sudah berlaku. Kurs yang melewati umur maksimum menghentikan penjualan dan tidak diganti nilai lain.
- Kenaikan harga supplier di atas batas menghentikan penjualan sampai admin menyetujui modal baru.
- **Pengecualian** melewati batas laba sampai tanggal tertentu, dengan alasan yang masuk audit.

## Keuangan

Semua laporan, grafik dan ekspor membaca jurnal berpasangan yang sama. Zona waktu Asia/Makassar, awal dan akhir tanggal inklusif, minggu dimulai Senin, rentang maksimal 1.100 hari.

| Angka | Definisi |
|---|---|
| Penjualan neto | Unit terkirim dikurangi diskon dan retur |
| HPP | Modal aktual unit terkirim, rata-rata tertimbang saldo supplier |
| Laba operasi | Penjualan neto − HPP − beban gateway − beban operasional − selisih |
| Pembayaran masuk | Dana dari pelanggan termasuk biaya pelanggan. Bukan penjualan |
| Pending settlement | Piutang gateway setelah fee, refund dan pencairan |
| Kewajiban pelanggan | Dibayar tetapi belum terkirim |
| Saldo supplier | Bacaan API bertanda waktu, terpisah dari saldo buku |

- **Top up** menambah saldo supplier, bukan HPP. Catat IDR yang dibayar, USDT yang diterima dan biaya.
- **Koreksi** selalu lewat **Balikkan**. Database menolak perubahan atau penghapusan jurnal.
- **Beban berulang** diposting sekali per periode. Tanggal 31 jatuh pada hari terakhir bulan pendek.
- **Selisih saldo** tetap terbuka sampai admin memilih tindakan dan menulis alasan. Tidak ada penyesuaian otomatis.
- **Settlement** dibuat per batch gateway. Catat mutasi bank, jelaskan selisih sebagai penyesuaian, lalu rekonsiliasi. Lebih bayar menjadi sengketa.
- **Ekspor** tersedia sebagai CSV dan Excel untuk semua laporan, serta PDF untuk laba rugi dan arus kas. Ekspor mengikuti filter dan mencakup semua halaman. Teks yang menyerupai formula dinetralkan.

## Akses baca ProdSeller

1. Buat kunci di panel resmi ProdSeller. Simpan hanya sebagai `PRODSELLER_API_KEY` di `backend/.env`, lalu mulai ulang backend. Jangan kirim kunci lewat chat atau formulir.
2. Di **Supplier**, aktifkan ProdSeller, pilih **Cek saldo**, lalu sinkronkan.
3. Panel hanya memanggil `GET /balance` dan `GET /products`. Memuat ulang halaman tidak memanggil supplier.
4. **Nonaktifkan** menghentikan permintaan baru. Cabut kunci di panel ProdSeller bila tidak dipakai lagi.

## API admin

Rute berada di `/api/admin/shop`. Mutasi memakai JSON dan Origin terdaftar. Batas 300 permintaan dan 30 mutasi per menit per akun.

| Kelompok | Rute |
|---|---|
| Umum | `GET /me`, `GET /alerts`, `POST /alerts/evaluate`, `POST /alerts/acknowledge`, `GET /operations`, `GET /audit` |
| Pesanan | `GET /orders`, `GET /orders/:id`, `POST /order-items/:id/resolve`, `POST /deliveries/:id/reveal` |
| Produk | `GET, POST /products`, `GET, PATCH /products/:id`, `POST /products/:id/state`, `POST /products/:id/variants`, `PATCH /variants/:id`, `POST /variants/:id/override`, `POST /links/:id/approve-cost` |
| Kategori dan harga | `GET, POST /categories`, `PATCH, DELETE /categories/:id`, `POST /pricing/simulate`, `GET, POST /rates` |
| Supplier | `GET /suppliers`, `GET /suppliers/:id/balances`, `POST /suppliers/:code/balance`, `POST /suppliers/:code/sync`, `POST /balances/:id/resolve`, `GET /supplies`, `GET /supplies/:id`, `POST /import/preview`, `POST /import` |
| Pembayaran | `GET /payments`, `GET /payments/:id`, `POST /payments/:id/reconcile`, `GET /payment-methods`, `PATCH /payment-methods/:id`, `GET /payment-webhooks`, `GET, POST /refunds`, `POST /refunds/:id/decision`, `POST /refunds/:id/recheck` |
| Keuangan | `GET /finance`, `GET /journal`, `GET /export`, `POST /entries`, `POST /entries/:id/reverse`, `GET, POST /recurring`, `PATCH /recurring/:id`, `GET, POST /settlements`, `GET /settlements/unsettled`, `GET /settlements/:id`, `POST /settlements/:id/receipts`, `POST /settlements/:id/state` |
| Pengaturan | `GET, PUT /settings`, `GET, PUT /staff` |

`GET, PATCH /inventory` dan rute `/prodseller` lama masih tersedia untuk kompatibilitas.

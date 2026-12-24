# Admin PAWA Shop dan laporan keuangan

Buka menu **PAWA Shop** di admin PORTO atau gunakan [admin lokal](http://localhost:3000/admin/shop). Admin menggunakan aplikasi PORTO di folder `frontend`. Pembeli tetap memakai aplikasi `shop` di port 3001. Semua data administratif dibaca melalui API backend dengan sesi Better Auth dan pemeriksaan admin server.

## Persiapan

1. Gunakan database pengembangan. Ikuti [konfigurasi akun](shop_auth.md) dan [konfigurasi pembayaran demo](shop_payments.md). Jangan isi API key supplier untuk simulasi. Gunakan `NODE_ENV=development`, `SHOP_DEMO=true` dan kredensial mock khusus pengembangan di backend.
2. Dari root PORTO, jalankan `pnpm --dir backend db:migrate` untuk memasang migrasi hingga 0029. Untuk database demo jalankan `pnpm --dir backend db:seed:shop`. Seed membuat katalog dan metode pembayaran. Dashboard baru akan kosong sampai ada transaksi.
3. Gunakan admin PORTO yang sudah tersedia. Untuk lingkungan pengembangan baru, atur ADMIN_EMAIL dan ADMIN_PASSWORD backend dan jalankan `pnpm --dir backend db:seed:admin`. Jika menggunakan akun bootstrap, samakan NEXT_PUBLIC_ADMIN_EMAIL di frontend dengan ADMIN_EMAIL. Utamakan role admin di database.
4. Atur NEXT_PUBLIC_BACKEND_URL di frontend dan shop ke origin backend. Gunakan localhost secara konsisten. Jalankan `pnpm --dir backend dev`, `pnpm --dir backend shop:work`, `pnpm dev:frontend` dan `pnpm dev:shop` pada terminal terpisah. Jangan jalankan perintah dev frontend jika port 3000 sedang digunakan aplikasi lain karena skrip predev PORTO dapat menghentikan proses di port tersebut.
5. Masuk dengan admin untuk mengakses dashboard. Gunakan profil browser terpisah untuk pembeli uji. Buat invoice dari Shop dan jalankan simulator untuk mengisi laporan.

## Fitur

| Bagian | Fungsi |
|---|---|
| Ringkasan | Penjualan, penerimaan, laba operasional, refund, grafik harian dan lima pesanan terakhir. Status operasional dan pelanggan unik mencakup seluruh toko. |
| Pesanan | Pencarian email atau invoice, status, riwayat, item, estimasi atau modal aktual, pemeriksaan gateway, pengajuan refund dan pemeriksaan pembayaran ganda. Pengiriman sensitif tidak ditampilkan di admin. |
| Produk | Periksa SKU, stok, modal, margin dan harga. Ubah harga tetap atau aktifkan dan nonaktifkan varian. Harga otomatis mengikuti aturan markup. Kartu etalase statis belum mengikuti editor harga. Checkout memakai harga backend. |
| Keuangan | Arus dana, laba, pengeluaran, catatan top up dan koreksi. Ekspor CSV harian memuat nominal IDR bulat tanpa email pelanggan dan kredensial. |
| Supplier | Saldo buku USDT, kurs, riwayat top up, katalog demo serta cek saldo dan katalog ProdSeller atas permintaan admin. |
| Pembayaran | Aktifkan metode, ubah biaya dan penanggungnya, limit, masa berlaku dan urutan. Perubahan berlaku untuk percobaan baru. |

## Akses baca ProdSeller

1. Untuk simulasi penuh biarkan `PRODSELLER_API_KEY` kosong. Untuk membaca akun supplier, buat kunci baru di panel resmi ProdSeller. Pilih izin baca jika tersedia. Simpan hanya di `backend/.env` sebagai nilai `PRODSELLER_API_KEY` dan mulai ulang backend. Jangan memasukkan kunci ke formulir admin, chat, frontend, atau Git.
2. Buka **PAWA Shop → Supplier** lalu pilih **Aktifkan akses baca**. Status konfigurasi hanya menunjukkan ketersediaan kunci. Pilih **Cek saldo** untuk menguji koneksi. Saldo dan waktu pemeriksaan hanya tampil di sesi tampilan saat ini, terpisah dari pembukuan dan filter tanggal.
3. Pilih **Sinkronkan katalog** untuk memperbarui daftar lokal, lalu cari nama atau ID produk. Sinkronisasi yang gagal mempertahankan katalog terakhir. Produk baru belum dipublikasikan. Pembaruan stok dan harga berlaku pada data pemasok yang sudah dipetakan. Checkout dan worker demo tetap memakai supplier simulasi.
4. **Nonaktifkan** menghentikan permintaan baru melalui aplikasi. Salinan katalog tetap tersedia. Cabut kunci di panel ProdSeller bila sudah tidak digunakan atau pernah dibagikan.

Backend hanya memanggil GET /balance dan GET /products di alamat tetap ProdSeller untuk fitur ini. Keduanya memakai batas permintaan bersama. Memuat ulang dashboard dan mencari produk tidak memanggil supplier. Lihat [kontrak integrasi](shop_reseller.md#kontrak-prodseller).

## Definisi angka

Semua rentang tanggal inklusif dalam WITA, maksimal 93 hari per permintaan. Laporan memakai satu snapshot transaksi database. Rupiah dihitung sebagai bilangan bulat dan USDT dengan desimal presisi tetap. Admin dapat memilih 7 hari, 30 hari, bulan ini, atau tanggal khusus.

- **Penjualan** memakai tanggal selesai pesanan dan subtotal setelah diskon. Tagihan pending tidak masuk. Satu invoice yang dibayar dua kali tetap dihitung satu kali sebagai penjualan.
- **Penerimaan** memakai tanggal pembayaran dan total termasuk biaya pelanggan. Pembayaran ganda ikut dilaporkan sebagai arus dana, ditandai terpisah dan perlu rekonsiliasi. Ini bukan angka pencairan bank.
- **Laba operasional** adalah penjualan dikurangi modal aktual produk selesai, biaya merchant saat pembayaran masuk, refund yang sudah selesai atas penjualan selesai, dan beban operasional. Refund atas pembayaran ganda atau order yang tidak menjadi penjualan memengaruhi arus dana saja. Hasil ini tidak menghitung pajak, selisih kurs aktual atau biaya lain yang belum dicatat.
- **Saldo buku USDT** adalah top up tercatat sampai akhir tanggal pilihan dikurangi nilai USDT produk terkirim. Eksposur aktivasi pending dan pembelian di luar aplikasi belum tercakup. Nilai negatif dapat terjadi jika saldo awal atau top up belum dicatat. Saldo buku tidak digunakan untuk mengesahkan pembelian supplier. Kurs baru tidak menulis ulang biaya historis.
- **Koreksi** membuat entri pembalik pada hari koreksi. Setiap entri asli hanya bisa dibalik sekali. Catat ulang nominal yang benar setelah koreksi. Permintaan ulang dengan UUID yang sama dan data identik merujuk ke entri yang sama.
- Saat refund diajukan, jumlahnya dicadangkan oleh backend. Refund masuk laporan setelah worker mengonfirmasi pengembalian. Ikuti [alur pemeriksaan dan refund](shop_payments.md) saat supplier masih memproses barang.

## API tambahan

Semua rute berikut berada di bawah `/api/admin/shop`. Mutasi memakai JSON dan Origin yang diizinkan. Daftar pesanan dan inventaris menggunakan offset dan ukuran halaman 15. Data tabel dan mutasi diperbarui melalui React Query.

| Rute | Parameter |
|---|---|
| GET /finance | from, to dalam YYYY-MM-DD |
| POST /entries | kind EXPENSE atau TOPUP, date, amount IDR sebagai string, note, idempotencyKey UUID. EXPENSE memerlukan category. TOPUP memerlukan providerId dan usdt sebagai string |
| POST /entries/:id/reverse | note dan idempotencyKey UUID |
| GET /orders | q, status dan offset opsional |
| GET /orders/:id | Detail administratif tanpa kunci produk dan alamat aktivasi |
| GET /inventory | q dan offset opsional |
| PATCH /inventory/:id | active dan price opsional untuk harga tetap |
| POST /rates | rate string positif untuk pasangan USDT/IDR |
| GET /prodseller | Status lokal dan katalog tersimpan, q dan offset opsional |
| POST /prodseller/configure | active berupa boolean |
| POST /prodseller/balance | Objek JSON kosong. Hanya mengembalikan saldo USDT dan waktu |
| POST /prodseller/sync | Objek JSON kosong. Memperbarui katalog lokal |
| POST /sync-demo | Khusus katalog demo, dinonaktifkan di production |

Pengujian memakai `pnpm --dir backend test`. Untuk antarmuka admin jalankan `pnpm --dir frontend lint`, `pnpm --dir frontend exec tsc --noEmit` dan `pnpm --dir frontend build`.

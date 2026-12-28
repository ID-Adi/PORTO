# Arsitektur dan operasional PAWA Shop

Panduan terkait: [admin](shop_admin.md), [akun](shop_auth.md), [pembayaran](shop_payments.md), [supplier](shop_reseller.md).

**Batas saat ini.** Hanya supplier demo dan gateway mock yang dapat bertransaksi. ProdSeller hanya dapat dibaca. Belum ada adapter gateway nyata.

## Pemilik data

| Modul di `backend/src/shop/` | Data yang dimiliki |
|---|---|
| `sync.ts`, `providers/`, `admin/supplier.ts` | Produk supplier, histori harga, log sinkronisasi, bacaan saldo dan kuota |
| `admin/catalog.ts`, `catalog.ts` | Produk, varian, kategori, pemetaan dan impor |
| `pricing.ts`, `settings.ts` | Kalkulator dan versi aturan |
| `store.ts` | Katalog publik, keranjang dan wishlist |
| `billing/` | Quote, invoice, pembayaran, webhook, refund dan notifikasi |
| `fulfillment.ts` | Pekerjaan supplier dan unit pengiriman |
| `journal.ts`, `admin/{finance,report,settlement,recurring,export}.ts` | Jurnal, laporan, settlement, beban berulang dan ekspor |
| `config.ts`, `permissions.ts` | Mode, gerbang efek dan izin |

HTTP ke supplier atau gateway selalu di luar transaksi database. Uang dikirim sebagai string. IDR berupa bilangan bulat, USDT dan kurs sepuluh angka pecahan. Waktu disimpan sebagai `timestamptz`.

## Alur checkout hingga settlement

1. `POST /checkout/preview` menghitung harga dari database dan menyimpan quote. Default berlaku 10 menit.
2. `POST /checkout` mengunci stok dan aturan, membandingkan quote, lalu menyimpan order, item, snapshot harga, pekerjaan `WAITING` dan pembayaran `CREATED` dalam satu transaksi. Kunci yang sama mengembalikan invoice yang sama.
3. Setelah commit, pembayaran dibuat di gateway dengan referensi tetap. Bila proses mati, worker mengulang dengan referensi yang sama.
4. Webhook diperiksa tanda tangan, waktu dan ID event-nya. Status, nominal, mata uang dan referensi dibaca ulang dari gateway. Halaman pembeli tidak dapat melunasi invoice.
5. Satu transaksi menandai pembayaran `PAID`, mengaktifkan pekerjaan, memposting jurnal pembayaran dan fee, serta mengantrekan email.
6. Worker memeriksa mode, pemetaan, stok, harga, margin dan saldo. Niat beli disimpan sebelum permintaan dikirim.
7. Setiap unit terkirim memposting penjualan dan HPP satu kali.
8. Admin membuat batch settlement, mencatat mutasi bank dan merekonsiliasi. Piutang berkurang. Penjualan tidak berubah.

`shop_orders.correlation_id` ikut di setiap jurnal transaksi tersebut. Mutasi settlement dan beban tidak terikat satu order, sehingga ditelusuri lewat referensinya.

## Kegagalan setelah pembayaran

Contoh: permintaan beli timeout setelah supplier mungkin menerimanya.

1. Pembayaran tetap `PAID`. Pekerjaan dan item menjadi `REVIEW`. Order menjadi `MANUAL_REVIEW`.
2. Worker tidak mengirim pembelian kedua dan tidak berpindah supplier. ProdSeller belum menjamin idempotensi pada `POST /orders`.
3. Admin memeriksa supplier, lalu memilih satu tindakan pada detail pesanan:
   - **Cocokkan dengan order supplier** bila order supplier ditemukan. Sistem hanya membaca statusnya.
   - **Beli ulang** bila pembelian terbukti tidak terjadi. Konfirmasi wajib dicentang.
   - **Hentikan, lanjut ke refund** untuk menutup sisa unit.
4. Dana pelanggan tetap berada di `2100 Kewajiban pelanggan` sampai unit terkirim atau refund disetujui.

## Jurnal

| Kejadian | Debit | Kredit |
|---|---|---|
| Pembayaran | 1200 Piutang gateway | 2100 Kewajiban pelanggan, 2150 Titipan biaya |
| Biaya gateway | 6100 Beban gateway, 2150 | 1200 |
| Top up supplier | 1300 Saldo supplier | 1100 Bank dan kas |
| Pembelian | 1310 Pembelian dalam proses | 1300 |
| Unit terkirim | 2100, 4150 Diskon | 4100 Penjualan |
| Modal unit | 5100 HPP | 1310 |
| Refund disetujui | 2100 atau 4200 Retur | 2200 Utang refund |
| Refund selesai | 2200 | 1200 |
| Pencairan | 1100 | 1200 |
| Beban | 6200 | 1100 |
| Selisih saldo atau settlement | 7100, 7200 | 1300, 1200 |

Kunci unik per kejadian mencegah posting ganda. Trigger database menolak jurnal yang tidak seimbang, diubah atau dihapus.

## Keputusan yang perlu disahkan pemilik

Implementasi memakai anggapan berikut. Konfirmasikan sebelum transaksi nyata.

- Toko bertindak sebagai prinsipal dan mengakui penjualan bruto saat unit terkirim.
- Refund penuh mengembalikan biaya pelanggan. Biaya gateway tidak kembali dan tetap menjadi beban toko.
- HPP memakai rata-rata tertimbang. Bila saldo buku kosong, dipakai kurs pada invoice.
- Pajak belum dihitung.
- Harga supplier pada order gagal baru dijurnal setelah mutasinya dibuktikan.

## Variabel lingkungan backend

| Variabel | Default | Fungsi |
|---|---|---|
| `SHOP_DEMO` | `false` | Mode simulasi. Hanya sah pada `NODE_ENV` development atau test |
| `SHOP_MOCK_WEBHOOK_SECRET` | kosong | Wajib untuk demo, minimal 32 karakter |
| `SHOP_ENCRYPTION_KEY` | kosong | Wajib untuk demo, 64 digit hex. Harus stabil |
| `PRODSELLER_API_KEY` | kosong | Akses baca saldo dan katalog |
| `ZOOMSTORE_API_KEY` | kosong | Akses baca saldo dan katalog Zoom Store |
| `SHOP_ALLOW_SUPPLIER_READ` | `true` | `false` memblokir semua permintaan ke ProdSeller |
| `SHOP_SCHEDULED_SYNC` | `false` | Cek harga dan stok ProdSeller berkala oleh proses API (`backend/src/shop/live.ts`) |
| `SHOP_SYNC_INTERVAL_MINUTES` | `60` | 1 sampai 10080. Production memakai 1 |
| `SHOP_SEND_EMAILS` | `false` | Worker mengirim antrean notifikasi lewat SMTP |
| `SHOP_ALLOW_PURCHASE`, `SHOP_ALLOW_PAYMENT`, `SHOP_ALLOW_REFUND`, `SHOP_AUTO_FULFILLMENT` | `false` | Dicadangkan. Nilai `true` menolak startup karena adapter live belum ada |
| `SHOP_TEST_DATABASE_URL` | kosong | Hanya tes. PostgreSQL loopback tempat suite membuat database sementara |

API dan worker memvalidasi konfigurasi saat startup. Pesan galat hanya memuat nama variabel. Mode diperiksa lagi sebelum setiap pembelian, pembayaran dan refund.

## Upgrade

Migrasi `0030_shop_platform.sql` menambah 17 tabel, beberapa kolom, daftar akun serta trigger jurnal. Tidak ada tabel portfolio yang diubah. Satu constraint lama pada `shop_finance_entries` diganti.

1. Hentikan worker.
2. Buat cadangan: `pg_dump --format=custom --file=before_0030.dump "$DATABASE_URL"`.
3. Uji pemulihan dan migrasi pada salinan database.
4. Jalankan `pnpm --dir backend db:migrate`. Entrypoint container juga menjalankannya, dan kegagalan menahan backend agar tidak menyala.
5. Jalankan API, lalu worker. Dalam satu menit worker memposting transaksi lama ke jurnal satu kali per kejadian.
6. Di **Pengaturan → Operasional**, pastikan pembayaran belum terjurnal bernilai 0.

## Pemulihan

Migrasi bersifat maju saja. Untuk mundur, hentikan API dan worker, pulihkan cadangan ke database baru dengan `pg_restore`, arahkan `DATABASE_URL` ke sana, lalu jalankan versi kode sebelumnya. Transaksi setelah cadangan perlu dicocokkan dengan gateway dan supplier. Simpan `SHOP_ENCRYPTION_KEY` bersama prosedur cadangan. Tanpa kunci itu isi pengiriman tidak dapat dibuka.

## Worker

`pnpm --dir backend shop:work` aman dijalankan lebih dari satu. `SIGTERM` menyelesaikan siklus berjalan lalu keluar.

| Tugas | Jadwal |
|---|---|
| Pembelian, refund dan email | Terus-menerus, jeda 2 detik saat antrean kosong |
| Pembayaran kedaluwarsa dan webhook tertunda | 10 detik |
| Jurnal susulan, beban berulang, sinkronisasi, peringatan | 60 detik |

Di luar mode demo, worker hanya menjalankan tugas baca, jurnal, peringatan dan email. `docker-compose.yml` belum memiliki layanan worker.

## Diagnosis

| Gejala | Periksa |
|---|---|
| `SHOP_CONFIG_UNSAFE` atau `SHOP_CONFIG_INVALID` | Variabel yang disebut setelah titik dua |
| Penjualan berhenti | Peringatan kurs usang, margin rendah atau modal naik |
| Pesanan tetap Diproses | Heartbeat `worker` dan pekerjaan dengan lease lewat di Operasional |
| Sinkronisasi gagal `SUPPLIER_HTTP_206` | Katalog kosong atau lebih dari separuh produk hilang. Periksa supplier, lalu centang **Terima bila lebih dari separuh produk hilang** |
| `SUPPLIER_HTTP_429` | Kuota 300 permintaan per 15 menit atau jeda `Retry-After` |
| Refund ditahan | **Pembayaran → Refund → Cek ulang**. Tandai gagal hanya bila gateway memastikan refund tidak ada |
| `VERSION_CONFLICT` | Pengaturan diubah admin lain. Muat ulang |

`GET /api/shop/health` mengembalikan 200 bila database dan skema siap, atau 503.

## Batas performa

- Batas laju dan metrik latensi disimpan per proses. Beberapa replika memerlukan pembatasan bersama di gateway.
- Kuota supplier dibagi lewat database, jadi berlaku untuk semua replika.
- Katalog publik menghitung harga semua sumber aktif pada setiap permintaan. Ini cukup untuk ratusan produk. Belum ada uji beban.
- Laporan membaca jurnal langsung, maksimal 1.100 hari.

## Pengujian

```bash
pnpm --dir backend typecheck
```

```bash
pnpm --dir backend test
```

Suite yang sama berjalan di PostgreSQL dengan banyak koneksi bila `SHOP_TEST_DATABASE_URL` diisi. Uji browser dijelaskan di [README Shop](../shop/README.md#pemeriksaan).

## Checklist sebelum produksi

- [ ] Provider gateway dipilih, adapter ditulis dan diuji di sandbox resmi.
- [ ] Kontrak ProdSeller diverifikasi dengan kunci baca. Jaminan idempotensi `POST /orders` dikonfirmasi tertulis.
- [ ] Keputusan akuntansi, pajak dan kebijakan refund disahkan.
- [ ] Upgrade dan pemulihan diuji pada salinan database produksi.
- [ ] Layanan worker, pembatasan laju bersama dan pemantauan eksternal tersedia.
- [ ] Kunci enkripsi dicadangkan dan rotasinya diuji.
- [ ] Izin staf dan pemisahan penyetuju refund ditetapkan.
- [ ] Uji beban dan tinjauan keamanan independen selesai.

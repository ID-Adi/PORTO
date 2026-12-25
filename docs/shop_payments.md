# Pembayaran PAWA Shop

Shop berada di `shop/`, terpisah dari antarmuka portofolio di `frontend/`. Halaman Next.js App Router menggunakan React, TypeScript, Tailwind, komponen tombol PAWA dan sesi Better Auth. Backend Hono menggunakan Drizzle dan PostgreSQL. Logika pembayaran berada di `backend/src/shop/billing/`. Rute tRPC lama tetap tersedia untuk katalog, checkout dan pembelian milik pengguna.

**Batas demo.** Hanya adapter mock dan supplier demo yang terhubung ke pembayaran. QR berisi teks demonstrasi dan kode pembayaran berawalan `DEMO-`. Keduanya tidak menerima dana. Worker tidak memakai saldo USDT dan tidak dapat membeli produk ProdSeller. Jangan memasukkan kredensial supplier untuk uji ini.

## Menjalankan demo lokal

Gunakan Node.js 22.22, pnpm 10.22, PostgreSQL pengembangan terpisah dan penampung email SMTP lokal yang mendukung autentikasi. Mulai dari root PORTO. Simpan konfigurasi pribadi di `backend/.env` dan `shop/.env.local`. Gunakan berkas contoh sebagai referensi dan pertahankan konfigurasi yang sudah ada.

| Variabel | Lokasi dan fungsi |
|---|---|
| DATABASE_URL | Backend. Pastikan menunjuk ke basis data pengembangan sebelum migrasi atau seed |
| NODE_ENV | Backend dan worker memakai `development`. Tes memakai `test` |
| SHOP_DEMO | Backend dan worker memakai `true` secara eksplisit. Simulator tidak tersedia dalam production |
| SHOP_MOCK_WEBHOOK_SECRET | Rahasia HMAC khusus mock, minimal 32 karakter. Gunakan nilai acak tersendiri |
| SHOP_ENCRYPTION_KEY | 32 byte acak dalam 64 digit heksadesimal untuk data aktivasi dan produk. Pertahankan kunci selama data masih dipakai |
| BETTER_AUTH_SECRET | Rahasia sesi PORTO yang stabil dan berbeda dari dua kunci di atas |
| BETTER_AUTH_URL | `http://localhost:4002` |
| FRONTEND_URL | Pertahankan origin portofolio. Shop lokal pada `http://localhost:3001` sudah diizinkan |
| NEXT_PUBLIC_BACKEND_URL | Hanya di Shop. Pakai `http://localhost:4002` saat development |
| ADMIN_EMAIL | Alamat admin untuk notifikasi dan akses bootstrap PORTO. Gunakan akun uji khusus, jangan alamat pelanggan |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM | Konfigurasi penampung email uji. Alur daftar dan ubah kata sandi tetap memerlukan SMTP |
| SHOP_SEND_EMAILS | Default `false`. Notifikasi transaksi masuk antrean. Untuk memeriksa email, set `true` khusus worker yang menggunakan SMTP uji |
| PRODSELLER_API_KEY | Kosongkan untuk seluruh simulasi |

Untuk setiap kunci lokal yang baru, buat nilai terpisah dengan `openssl rand -hex 32`. Jangan masukkan rahasia di frontend atau Git.

```sh
pnpm --dir backend install --frozen-lockfile
pnpm --dir shop install --frozen-lockfile
pnpm --dir backend db:migrate
pnpm --dir backend db:seed:shop
```

Jalankan tiga proses di terminal terpisah dari root, masing-masing dengan satu perintah.

```sh
pnpm --dir backend dev
pnpm --dir backend shop:work
pnpm --dir shop dev
```

1. Buka [Shop lokal](http://localhost:3001). Buat akun melalui OTP di kotak SMTP uji atau masuk dengan akun pengujian.
2. Buka Mono dan tambahkan ke keranjang. Buka checkout, pilih QRIS dan pakai voucher dummy `PAWA10`. Untuk satu unit seharga Rp129.000, diskon Rp10.000 dan biaya pelanggan Rp1.500 menghasilkan tagihan Rp120.500. Voucher berlaku pada subtotal minimal Rp50.000.
3. Tekan **Bayar**. Di invoice pilih **Webhook ganda** lalu **Jalankan simulasi**. Buka Pesanan dan pastikan hanya satu lisensi diterima. Checkout hanya menghapus produk berbayar setelah invoice diterbitkan.
4. Uji Launch untuk aktivasi email. Lengkapi satu alamat per unit. Worker memeriksa status aktivasi setiap 60 detik. Pengiriman tetap berjalan setelah logout.
5. Ulangi dengan invoice baru untuk setiap skenario. Gunakan **Kedaluwarsa** atau **Pembayaran gagal** lalu **Coba bayar lagi** untuk membuat percobaan baru. Pembatalan eksplisit menutup pesanan. Refund penuh dapat disimulasikan setelah selesai atau masuk pemeriksaan manual.
6. Buka `/orders` untuk riwayat dan `/orders/[invoiceNumber]` untuk hasil. `/payment/[invoiceNumber]/success` selalu membaca status server. Mengunjungi URL tersebut tidak melunasi invoice.

Menjalankan `pnpm --dir backend shop:work PW-UUID_INVOICE` secara opsional menyimulasikan satu pembayaran pending sebelum worker mulai. Perintah ini memakai simulator dan verifikasi webhook yang sama.

Shop kini perlu runtime Next.js karena nomor invoice dibuat saat checkout. Build dengan `pnpm build:shop`, lalu `pnpm --dir shop start` untuk menjalankan build lokal. Jangan menerbitkan direktori `shop/out/` dari versi sebelumnya. Tidak ada konfigurasi DNS atau deployment yang diubah.

## ERD transaksi

Migrasi `0028_shop_payments.sql` melanjutkan `0027_shop_reseller.sql`. Quote, alokasi refund, settlement dan jurnal ditambahkan `0030_shop_platform.sql` dan dijelaskan di [operasional](shop_operations.md). Kolom relasi baru yang nullable menjaga data historis. Migrasi menandai penerimaan lama yang sudah PAID dan mengganti indeks unik PAID dengan satu `accepted=true` per pesanan. Semua penerimaan ganda tetap tersimpan.

```mermaid
erDiagram
  USER ||--o{ ORDERS : memiliki
  ORDERS ||--|{ ORDER_ITEMS : memuat
  ORDER_ITEMS ||--|| PROVIDER_ORDERS : menjadwalkan
  PROVIDER_ORDERS ||--o{ DELIVERIES : menghasilkan
  ORDERS ||--o{ PAYMENTS : mencoba
  GATEWAYS ||--o{ METHODS : menawarkan
  GATEWAYS ||--o{ PAYMENTS : memproses
  METHODS ||--o{ PAYMENTS : dipilih
  PAYMENTS ||--o{ PAYMENT_HISTORY : mencatat
  PAYMENTS o|--o{ WEBHOOKS : dicocokkan
  GATEWAYS ||--o{ WEBHOOKS : mengirim
  PAYMENTS ||--o{ REFUNDS : dikembalikan
  ORDERS ||--o{ REFUNDS : terkait
  ORDERS ||--o{ NOTIFICATIONS : memberi_kabar
  ORDERS ||--o{ ORDER_HISTORY : berubah
  PAYMENTS {
    int id PK
    int orderId FK
    int paymentGatewayId FK
    int paymentMethodId FK
    string merchantReference UK
    string idempotencyKey UK
    string externalPaymentId
    numeric amount
    numeric totalAmount
    numeric netAmount
    boolean accepted
    string status
  }
  REFUNDS {
    int id PK
    int paymentId FK
    string idempotencyKey UK
    numeric amount
    string status
  }
  WEBHOOKS {
    int id PK
    int paymentId FK
    string deduplicationKey UK
    string processingStatus
  }
```

Nama logis mengacu ke tabel berawalan `shop_` dalam `backend/src/db/schema/shop.ts`. `shop_mock_ledger` memisahkan status gateway simulasi dari status pembayaran lokal. `shop_financial_audit` mencatat aktor dan tindakan administrasi. ID eksternal unik per gateway. Waktu disimpan sebagai `timestamptz`, diserialisasi sebagai ISO UTC dan ditampilkan menurut zona waktu browser.

## Perhitungan dan snapshot

Checkout memvalidasi 1–25 varian berbeda, 1–100 unit per varian, stok gabungan per sumber, keterkaitan ke supplier aktif dan kebutuhan email. Hanya harga database dan kurs yang berlaku yang dipakai. Uang dikirim sebagai string angka, disimpan dengan NUMERIC dan dihitung melalui Decimal atau bilangan bulat BigInt.

| Komponen | Rumus |
|---|---|
| amount | subtotal dikurangi diskon |
| fee | biaya tetap, persentase dari amount, atau jumlah keduanya. Bulatkan satu kali dengan half-up ke rupiah |
| customerFee | Seluruh fee untuk CUSTOMER, nol untuk MERCHANT. Untuk SHARED bagi dua dengan half-up |
| merchantFee | fee dikurangi customerFee |
| totalAmount | amount ditambah customerFee |
| netAmount | amount dikurangi merchantFee |
| Laba aktual | Pendapatan barang dikurangi refund penerimaan utama, modal aktual IDR dan merchantFee |

Biaya ganjil pada SHARED memberi selisih Rp1 kepada bagian pelanggan. Batas metode diterapkan pada amount. Pratinjau checkout menyimpan quote dengan versi aturan harga. Invoice ditolak bila quote kedaluwarsa atau harga berubah, sampai pembeli menyetujui harga baru. Snapshot metode, rincian fee, nominal, masa berlaku, harga dan kurs disimpan saat penerbitan. Diskon dan biaya dialokasikan per item dengan jumlah yang tepat sama dengan total. Perubahan konfigurasi hanya memengaruhi percobaan baru. Persentase seed sepenuhnya ilustratif.

## Status dan pemulihan

- `CREATED → PENDING`. Transaksi awal menyimpan order, item, pekerjaan supplier WAITING dan percobaan pembayaran. Pembuatan di gateway terjadi setelah commit. Worker mengulang CREATED memakai referensi yang sama bila proses terhenti. Kunci checkout yang sama dengan isi berbeda ditolak.
- `PENDING → PAID | FAILED | EXPIRED | CANCELLED`. Hanya hasil pemeriksaan server yang dapat melunasi. Penerimaan gagal atau kedaluwarsa bisa dicoba lagi dengan UUID baru pada order yang sama. Pembayaran lama dan histori tetap ada.
- `WAITING_PAYMENT → PROCESSING → PARTIALLY_COMPLETED → COMPLETED`. Transisi antara dilewati jika semua barang selesai bersamaan. Perubahan pembayaran, order, riwayat, notifikasi dan aktivasi pekerjaan READY ada dalam satu transaksi. Penguncian order dan indeks unik mencegah dua pembayaran memicu pembelian ganda.
- Penerimaan terlambat pada order belum lunas tetap PAID dan masuk MANUAL_REVIEW. Penerimaan kedua ditandai `DUPLICATE_PAYMENT`. Refund terhadap penerimaan kedua tidak membatalkan pesanan utama. Admin dapat melakukan rekonsiliasi lalu refund melalui API.
- Jika stok, saldo atau pengiriman bermasalah, payment tetap PAID. Order yang tidak dapat diselesaikan masuk MANUAL_REVIEW. Admin menerima pemberitahuan. Periksa supplier sebelum refund. Pekerjaan berstatus CLAIMED atau POLLING perlu dipastikan hasilnya lebih dahulu.
- `PAID → PARTIALLY_REFUNDED → REFUNDED`. Refund penuh dapat langsung menjadi REFUNDED. Permintaan masuk sebagai `REQUESTED` dan mencadangkan nominal. Admin berizin menyetujui atau menolak. Worker mengirim refund yang disetujui, lalu memeriksa kreditnya di gateway. Hasil yang tidak pasti ditahan tanpa pengiriman ulang dan diselesaikan lewat **Cek ulang**. Nominal dibatasi per pembayaran dan per unit. Unit yang direfund sebelum terkirim tidak dibeli.
- Scheduler memeriksa antrean setiap 10 detik. Pembayaran pending diperiksa berkala dan pada tenggat. Status terminal yang belum lunas dicek kembali setiap 15 menit hingga 24 jam setelah tenggat. Webhook tetap dapat masuk sesudahnya. Browser hanya memuat ulang data dengan jeda 2,5 hingga 20 detik, lalu berhenti pada status terminal.
- Pekerjaan supplier diklaim selama 90 detik dengan `FOR UPDATE SKIP LOCKED` dan token klaim. Jika hasil POST tidak diketahui, pekerjaan masuk tinjauan tanpa pembelian kedua, kecuali adapter menjamin pengulangan aman seperti supplier demo. Sesudah mendapat ID eksternal, hanya gunakan GET. Hasil pengiriman terikat pada unit dan dienkripsi. Lebih lanjut di [desain reseller](shop_reseller.md).
- Notifikasi invoice, lunas, kedaluwarsa, pemrosesan, selesai, refund diproses, refund selesai dan pemeriksaan memakai antrean database dengan kunci deduplikasi dan Message-ID tetap. Email hanya memuat petunjuk dan tautan halaman terautentikasi. SMTP tidak menjamin tepat satu pengiriman bila proses mati setelah server email menerima pesan dan sebelum penandaan lokal.

## API

Gunakan sesi cookie Better Auth, origin Shop dan JSON untuk mutasi. Mayoritas daftar memakai `limit` (1–100, default 25) dan `offset`. Pelanggan hanya melihat transaksi dengan ID pemilik yang cocok. Rute admin memeriksa [izin staf](shop_admin.md#hak-akses). Pembatasan laju per proses perlu dilengkapi limit bersama saat ada banyak replika.

| Metode dan rute | Keterangan |
|---|---|
| GET /api/shop/catalog/categories | Kategori publik, tanpa sesi |
| GET /api/shop/catalog/products | Katalog publik dengan filter, urutan dan halaman |
| GET /api/shop/catalog/products/:slug | Detail produk dan varian |
| POST /api/shop/catalog/lookup | Kartu untuk wishlist tamu |
| POST /api/shop/cart/validate | Harga dan stok terkini untuk keranjang tamu |
| GET, PUT, POST /api/shop/cart, /cart/items, /cart/remove, /cart/merge | Keranjang akun |
| GET, POST, DELETE /api/shop/wishlist | Wishlist akun |
| POST /api/shop/deliveries/:id/reveal | Buka isi pengiriman milik sendiri, tercatat di audit |
| GET /api/shop/health | Kesiapan database |
| GET /api/shop/variants | Halaman hingga 100 varian, lanjutkan dengan after |
| GET /api/shop/payment-methods | Metode aktif berdasarkan prioritas gateway dan urutan tampilan |
| POST /api/shop/checkout/preview | Isi checkout tanpa idempotencyKey |
| POST /api/shop/checkout | Buat atau ambil kembali invoice |
| GET /api/shop/orders | Riwayat pelanggan |
| GET /api/shop/orders/:invoiceNumber | Detail, serverTime, pembayaran, refund dan hasil pengiriman |
| GET /api/shop/payments/:id | Status percobaan milik pelanggan |
| POST /api/shop/payments/:id/check-status | Verifikasi ulang ke gateway |
| POST /api/shop/orders/:id/retry-payment | paymentMethodId dan idempotencyKey baru |
| POST /api/shop/orders/:id/cancel | Periksa gateway dan batalkan jika masih pending |
| POST /api/shop/payments/webhooks/:gateway | Webhook publik yang diperiksa dengan signature adapter |
| POST /api/shop/payments/:id/simulate | Khusus sandbox, hanya pemilik transaksi |
| GET /api/admin/shop/payments | Daftar percobaan termasuk reviewReason |
| GET /api/admin/shop/payments/:id | Detail dan histori status |
| GET /api/admin/shop/payment-methods | Daftar metode dan tarif |
| PATCH /api/admin/shop/payment-methods/:id | isActive, feeType, feeFlat, feePercentage, feeBearer, minimumAmount, maximumAmount, expirationMinutes dan sortOrder |
| POST /api/admin/shop/payments/:id/reconcile | Periksa ulang status dan catat aktor |
| GET /api/admin/shop/refunds | Daftar refund |
| POST /api/admin/shop/refunds | paymentId, idempotencyKey UUID, amount string IDR positif, reason dan alokasi lines opsional |
| POST /api/admin/shop/refunds/:id/decision | approve dan note |
| POST /api/admin/shop/refunds/:id/recheck | note dan failIfMissing |
| GET /api/admin/shop/payment-webhooks | Daftar event tersanitasi dan percobaan pemrosesan |

Contoh isi checkout memakai ID ilustratif. Ganti keduanya dengan hasil GET dan buat UUID sekali untuk setiap aksi baru. Jangan kirim harga dari browser.

```json
{
  "idempotencyKey": "86b795f5-06af-4b39-a688-f37dd2c4944a",
  "paymentMethodId": 1,
  "voucherCode": "PAWA10",
  "lines": [
    { "productVariantId": 3, "quantity": 1, "activationEmails": [] }
  ]
}
```

Simulator menerima `{"scenario":"SUCCESS"}`. Nilai lain adalah PENDING, FAILED, EXPIRED, CANCELLED, REFUNDED, DUPLICATE, INVALID_SIGNATURE, INVALID_AMOUNT, TIMEOUT, LATE, SUPPLIER_FAILURE dan INSUFFICIENT_BALANCE. Setelah TIMEOUT, pilih PENDING atau SUCCESS untuk memulihkan gateway dummy.

Mock menandatangani isi JSON asli dengan HMAC-SHA256 heksadesimal pada `X-Mock-Signature`. Struktur event tervalidasi di `gateway.ts`. Timestamp milidetik diterima dalam jendela lima menit. Event berulang memakai ID yang sama. Signature salah hanya menghasilkan catatan tanpa isi sensitif. Event sah masuk inbox persisten sebelum pengecekan status. Event dengan nominal atau identitas tidak cocok ditolak. Gangguan sementara diulang dengan backoff hingga delapan percobaan. Setelah itu periksa endpoint webhook dan rekonsiliasi admin.

## Mengganti mock setelah provider dipilih

1. Periksa dokumentasi resmi provider yang dipilih, termasuk status API, satuan uang, metode, batas, kedaluwarsa, idempotensi, pembatalan, refund dan format signature. Jangan menggunakan algoritme mock untuk gateway lain.
2. Implementasikan PaymentGateway di `backend/src/shop/billing/gateway.ts` melalui adapter terpisah. Penuhi seluruh metode dan deklarasikan capabilities. Kapabilitas yang tidak ada ditolak, bukan ditiru. Gunakan credentialReference yang dipetakan ke secret server. Jangan kirim rahasia, data kartu, PIN atau CVV ke browser atau log.
3. Daftarkan strategi di registry. Pisahkan kontrak event internal dari payload provider. Normalisasikan ID event, waktu dan referensi. Gunakan bytes asli sesuai kontrak resmi, petakan masa berlaku, status serta kredit refund. Perluas DTO dan tampilan untuk URL atau QR nyata dan verifikasi domain tujuan.
4. Seed gateway sandbox terpisah dengan tarif dan metode yang disetujui. Uji kegagalan jaringan, callback berulang, transaksi bersamaan dan data PostgreSQL multi-koneksi. Uji pemrosesan ulang yang aman setelah restart. Rekonsiliasi semua percobaan lama meskipun metode sudah dinonaktifkan.
5. Registrasi worker supplier nyata, pemetaan produk, kontrol margin, pemantauan, persetujuan refund dan aktivasi production merupakan pekerjaan terpisah. Jangan sekadar mematikan SHOP_DEMO untuk menerima transaksi. Saat ini kedua jalur live tertutup.

## QiosPay My PG

Adapter `backend/src/shop/billing/qiospay.ts` memakai mode My PG. Uang pembeli langsung masuk ke QRIS milik toko, dan QiosPay hanya mendeteksi pembayaran lewat aplikasi di HP toko. Tagihan dari akun yang tidak dalam mode My PG ditolak, karena uangnya akan ditampung QiosPay.

Pembeli membayar nominal pesanan ditambah kode unik, paling banyak Rp999. Kode unik masuk ke total pesanan sebagai biaya pembeli setelah tagihan dibuat. Cek status memakai ID tagihan QiosPay, karena API mereka menjawab 404 untuk `order_id` berbentuk UUID. QR digambar di halaman pembayaran toko dari `qris_content`, dan hanya bila nominal di dalamnya sama dengan tagihan. Bila tidak, pembeli memakai tautan QiosPay. Pembatalan dan refund tidak tersedia, jadi refund dilakukan manual dari rekening toko.

### Sandbox

Hanya untuk uji lokal dengan `SHOP_DEMO=true`. Key selain `qp_test_` membuat backend menolak menyala.

1. Buat API key sandbox di menu Dokumentasi API > Sandbox. Isi `QIOSPAY_SANDBOX_API_KEY` dan `QIOSPAY_SANDBOX_SECRET` di `backend/.env`.
2. Jalankan `pnpm --dir backend db:seed:shop`, lalu nyalakan backend dan Shop. Metode "QRIS (QiosPay sandbox)" muncul di checkout.
3. Buat pesanan, lalu buka Simulator Tagihan di QiosPay dan pilih Lunas, Kedaluwarsa atau Batal.
4. Klik Cek status di halaman pembayaran. Untuk menguji webhook, buat tunnel HTTPS ke port 4002 dan isi callback sandbox dengan `https://<tunnel>/api/shop/payments/webhooks/qiospay`.

### Live

1. Di QiosPay, daftarkan QRIS toko, pasang aplikasi My PG di HP Android, pastikan statusnya online, dan isi Saldo Aktif.
2. Di `backend/.env` server, isi `QIOSPAY_API_KEY` (`qp_live_`) dan `QIOSPAY_PRIVATE_KEY`. Pastikan `SHOP_ALLOW_PAYMENT=true` dan `SHOP_STOREFRONT_URL` memakai https. Lalu deploy.
3. Isi Callback URL di menu Toko & API Key dengan `https://api.pawa.my.id/api/shop/payments/webhooks/qiospay-live`, lalu klik Tes callback.
4. Nyalakan metode "QRIS (ditambah kode unik)" di panel admin. Metode ini mulai nonaktif. Sesuaikan tarifnya bila penerbit QRIS toko juga memotong biaya.
5. Lakukan satu pembelian kecil dengan uang sendiri. Cocokkan uang masuk, status pesanan dan potongan Saldo Aktif sebelum membukanya untuk pembeli.

Pesanan yang lunas menunggu admin dan tidak membeli ke supplier. Untuk berhenti menerima pembayaran, matikan metodenya di panel admin. Tagihan yang sudah terbuka tetap diperiksa.

Aplikasi penerima QRIS (misalnya GoPay Merchant) harus terpasang, login dan notifikasinya aktif di HP yang sama dengan aplikasi My PG. Status HP online saja belum cukup.

Bila HP mati atau notifikasi terlewat, uang masuk ke rekening tetapi pesanan berakhir kedaluwarsa. Cocokkan mutasi rekening dengan nominal berkode unik secara rutin.

Tarif awal dicatat Rp50 ditambah 0,3%, sedikit di atas skema Persen. Pembukuan menganggap kode unik habis untuk biaya, padahal uangnya masuk ke rekening toko. Catat selisihnya sebagai penyesuaian saat rekonsiliasi pencairan.

## Verifikasi

```sh
pnpm --dir backend typecheck
pnpm --dir backend test
pnpm --dir backend build
pnpm --dir shop typecheck
pnpm lint:shop
pnpm test:shop
pnpm build:shop
```

Tes backend menjalankan migrasi dalam PGlite sementara, menggunakan mock gateway, mock supplier dan pengirim email uji. Jalankan `pnpm --dir shop test:browser` untuk uji antarmuka dengan server Shop lokal dan Chromium Playwright. Untuk pengujian bersama layanan riil, siapkan lingkungan sandbox terpisah dan gunakan dokumentasi provider terpilih.

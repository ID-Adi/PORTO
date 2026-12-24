# PAWA Shop — katalog dan supplier

Backend ini memakai Hono, tRPC, Better Auth, Drizzle ORM dan PostgreSQL milik PORTO. Etalase di `shop/` membaca katalog dari API ini. Domain toko tinggal di `backend/src/shop/` dan semua tabel barunya berawalan `shop_`. Alur lintas modul, jurnal dan pemulihan ada di [operasional](shop_operations.md).

**Mode demo.** Lihat [pembayaran Shop](shop_payments.md) untuk konfigurasi webhook, tarif, refund dan worker. Sinkronisasi katalog ProdSeller bersifat baca-saja. Semua pembelian memakai supplier demo.

## Struktur katalog

```mermaid
erDiagram
    Provider ||--o{ ProviderProduct : memasok
    Provider ||--o{ ProviderSyncLog : mencatat
    Category ||--o{ Product : mengelompokkan
    Product ||--o{ ProductVariant : memiliki
    ProductVariant ||--o{ ProductProvider : memilih
    ProviderProduct ||--o{ ProductProvider : dipetakan
    Provider {
        serial id PK
        text code UK
        text credentialReference
        text currency
    }
    ProviderProduct {
        serial id PK
        int providerId FK
        text externalProductId
        numeric price
        numeric publicPrice
        int stock
    }
    ProductVariant {
        serial id PK
        int productId FK
        text sku UK
        enum pricingType
        numeric markupValue
        numeric sellingPrice
    }
    ProductProvider {
        serial id PK
        int productVariantId FK
        int providerProductId FK
        int priority
    }
```

- Kategori, produk, varian dan pemetaan bersifat lokal. Admin mengaktifkan keempatnya secara eksplisit. Satu varian bisa punya beberapa sumber. Urutan pemilihan memakai prioritas pemetaan, prioritas supplier, kemudian ID terkecil. Pesanan yang sudah dibuat mengunci satu sumber.
- Identitas unik produk supplier adalah pasangan provider dan ID eksternal. Pemetaan unik per varian dan produk supplier. `deleted_at` tersedia pada katalog. Produk yang hilang dari sinkronisasi lengkap berubah menjadi nonaktif dan bisa aktif kembali.
- `ExchangeRate` menyimpan riwayat kurs per pasangan mata uang dan waktu efektif. Checkout menyalin kurs terbaru yang sudah berlaku. `ProviderBudget` menyimpan waktu permintaan dan masa tunggu bersama untuk semua proses pada database yang sama.

## Struktur transaksi

```mermaid
erDiagram
    User |o--o{ Order : memiliki
    Order ||--|{ OrderItem : memuat
    ProductVariant ||--o{ OrderItem : dipilih
    Order ||--o{ Payment : dibayar
    Order ||--|{ OrderStatusHistory : mencatat
    OrderItem ||--|| ProviderOrder : dipesan
    ProductProvider ||--o{ ProviderOrder : memasok
    Provider ||--o{ ProviderOrder : memproses
    ProviderOrder ||--o{ OrderDelivery : mengirim
    Order {
        serial id PK
        text invoiceNumber UK
        text checkoutKey UK
        text customerId FK
        numeric grandTotal
        enum status
        enum paymentStatus
    }
    OrderItem {
        serial id PK
        int orderId FK
        int productVariantId FK
        numeric estimatedCost
        numeric actualCost
        numeric profit
    }
    ProviderOrder {
        serial id PK
        int orderItemId FK
        int providerId FK
        int productProviderId FK
        text externalOrderId
        text idempotencyKey UK
        numeric unitCost
        numeric exchangeRate
        numeric amount
        enum status
    }
    OrderDelivery {
        serial id PK
        int providerOrderId FK
        int unitIndex
        text payloadEncrypted
    }
```

- Pelanggan memakai `user.id` bertipe teks dari Better Auth. `customer_id` boleh kosong di skema untuk pengembangan guest checkout. Saat ini sesi login wajib. Nomor invoice dan alamat email saja tidak memberi akses. Aktifkan checkout tamu hanya setelah ada mekanisme verifikasi kepemilikan.
- Tabel domain mengikuti konvensi ID serial, nama SQL snake_case dan properti TypeScript camelCase. Timestamp toko menyimpan zona waktu. Riwayat finansial memakai foreign key tanpa penghapusan berantai. Hanya satu pembayaran per order yang dapat memicu pengiriman.
- Setiap baris transaksi menyimpan nama, SKU, harga jual, jumlah dan estimasi. Pesanan supplier menyimpan ID produk eksternal, jumlah, modal satuan, kurs dan mata uang. Foreign key gabungan memastikan sumber, varian, provider dan kuantitas konsisten. ID order eksternal unik per provider. Pengiriman unik menurut pesanan supplier dan indeks unit mulai nol.
- `shop_order_deliveries.payload_encrypted` memuat kunci, email, instruksi dan ETA. Email untuk pengulangan request juga dienkripsi pada pesanan supplier. AES-256-GCM memakai nonce acak per penulisan dan konteks yang mengikat data dengan pesanan/unit terkait. Kunci harus stabil. Sebelum rotasi, siapkan migrasi enkripsi dan pemulihan kunci.

## Kontrak ProdSeller

Acuan integrasi adalah [dokumentasi API v1 ProdSeller](https://prodseller.com/api-docs/), dibaca pada 24 Desember 2026. Respons akun nyata belum diverifikasi karena kunci belum tersedia. Adapter membatasi tujuan ke `https://prodseller.com/v1`, mematikan redirect dan mengirim `X-API-Key` dari konfigurasi server. Kolom referensi kredensial berisi nama variabel. Nilai URL atau nama variabel arbitrer di database tidak dipakai untuk mengirim rahasia.

| Metode adapter | HTTP | Perlakuan |
|---|---|---|
| getProducts | GET /products | Validasi seluruh array sebelum upsert |
| getProductById | GET /products/:id | Stok null sah untuk pengiriman khusus |
| getBalance | GET /balance | Data internal, tanpa endpoint publik |
| createOrder | POST /orders | Hanya diuji dengan transport tiruan. Dokumentasi belum menjamin idempotensi, sehingga `replaySafe=false` |
| getOrders | GET /orders | Filter status, halaman mulai 1, batas 50 secara default dan maksimal 200 |
| getOrderStatus | GET /orders/:id | Polling dengan ID supplier |

`price` adalah modal akun. `publicPrice` hanya pembanding. Ketersediaan mengikuti `inStock` dan stok angka bila ada. Produk tanpa stok angka tetap dapat dijual bila tersedia. Jenis pengiriman supplier dipertahankan di `external_delivery`. Bila aktivasi diperlukan, satu unit memakai `email` dan beberapa unit memakai `emails` dengan panjang tepat sesuai jumlah.

Sinkronisasi mengambil daftar di luar transaksi. Setelah validasi, satu transaksi mengunci baris provider, memeriksa apakah sudah ada sinkronisasi lebih baru yang sukses, melakukan upsert dan menonaktifkan produk yang hilang. Kegagalan tidak menghapus stok sebelumnya. Daftar yang mendadak kosong atau kehilangan lebih dari separuh katalog ditolak sampai admin mengonfirmasi produk yang hilang. Perubahan harga masuk histori. Dengan `SHOP_SCHEDULED_SYNC=true`, worker menjalankan sinkronisasi berkala dan hanya satu proses yang mendapat giliran. Adapter baru dengan pagination harus mengumpulkan semua halaman sebelum mengembalikan daftar. Tidak ada publikasi otomatis.

Setiap panggilan memesan kuota dalam transaksi pendek. Batas 300 permintaan per 900 detik memakai waktu database. Semua replika pada IP yang sama harus memakai penyimpanan kuota yang sama. Respons 429 atau sisa kuota nol memicu jeda sesuai Retry-After dalam detik atau 15 menit jika tidak tersedia. Kode 400, 401, 402, 404 dan 409 masuk pemeriksaan manual untuk pesanan yang sudah dibayar. Permintaan baca mengulang gangguan jaringan, 429 dan 5xx dengan jeda eksponensial dan jitter. Circuit breaker menghentikan permintaan setelah gagal beruntun. Permintaan beli tidak pernah diulang otomatis setelah hasil yang ambigu. Respons mentah dan detail error eksternal tidak dicatat.

## Harga dan laba

Seluruh uang menggunakan string desimal, Decimal dan NUMERIC. Node 22 membaca token JSON asli untuk nilai moneter. Nilai USDT dan kurs mendukung sepuluh angka pecahan. Rupiah dibulatkan ke satuan penuh secara half-up. Harga satuan dibulatkan sebelum dikalikan jumlah. Modal dibulatkan per baris setelah perkalian. Penanggung biaya mengikuti snapshot metode pembayaran.

| Kebijakan | Rumus harga satuan |
|---|---|
| FIXED | sellingPrice dalam IDR |
| PERCENTAGE | modal satuan × kurs × (100 + markupValue) / 100 |
| NOMINAL | modal satuan × kurs + markupValue dalam rupiah |
| TARGET_MARGIN | (modal satuan × kurs + biaya tetap) / (1 − tarif gateway − markupValue / 100) + diskon |

Contoh 5 USDT dengan kurs Rp16.500 dan markup 20% menghasilkan modal Rp82.500, harga Rp99.000 dan estimasi laba Rp16.500. Jika supplier menagih 4,75 USDT, modal aktual menjadi Rp78.375. Laba kotor Rp20.625 dan laba setelah biaya Rp2.500 menjadi Rp18.125. Diskon supplier tidak dikurangkan lagi dari amount. Laba aktual pesanan hanya tersedia setelah semua baris selesai. Batas laba, kurs dan pengecualian dijelaskan di [panduan admin](shop_admin.md#harga-dan-batas-laba).

## Proses pesanan

1. Backend menilai ulang harga dari database, memeriksa stok dan memvalidasi alamat aktivasi. Gunakan satu UUID per aksi checkout.
2. Transaksi menyimpan order WAITING_PAYMENT dan pekerjaan supplier WAITING. Tenggat mengikuti metode. Pembayaran terlambat masuk pemeriksaan manual.
3. Verifikasi melalui PaymentGateway terjadi di server di luar transaksi. Penguncian order dan indeks pembayaran mencegah penagihan lokal berulang. Nominal, mata uang, referensi dan status diperiksa sebelum pekerjaan beralih ke READY.
4. Worker mengambil satu pekerjaan dengan FOR UPDATE SKIP LOCKED dan masa klaim 90 detik. Transaksi selesai sebelum HTTP. Token klaim mencegah hasil worker lama menimpa hasil terbaru. Jika POST timeout, pekerjaan masuk REVIEW. Hanya adapter dengan `replaySafe=true` yang boleh mengulang dengan kunci dan isi yang sama. Bila ID eksternal diketahui, gunakan GET saja. Jangan beralih supplier untuk transaksi yang belum pasti.
5. Status pending dan paid tetap diproses. Worker memeriksa lagi setelah 60 detik. Respons delivered dipisah dari deliveredKey atau deliveredKeys menjadi satu baris per unit. Instruksi privat disimpan meski belum ada kunci. Respons tidak konsisten, status failed atau retry habis memicu REVIEW.
6. Pada MANUAL_REVIEW, admin memeriksa invoice, riwayat dan transaksi di dashboard supplier. Jangan membuat pembelian baru atau menjanjikan refund sebelum rekonsiliasi. Admin dapat meminta refund setelah hasil supplier diketahui.

## Menjalankan secara lokal

Gunakan Node.js 22.22 atau lebih baru dalam seri 22, pnpm 10 dan database PostgreSQL pengembangan yang terpisah. Jalankan perintah dari folder backend.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
pnpm exec drizzle-kit check
```

Tes memakai PGlite sementara, semua migrasi dari awal, dan transport HTTP tiruan. Tes tidak memakai database pada .env. Backend awal tidak memiliki skrip lint. Pemeriksaan lint perubahan menggunakan ESLint dengan aturan rekomendasi typescript-eslint.

| Variabel di backend/.env | Kegunaan |
|---|---|
| DATABASE_URL | PostgreSQL pengembangan sesuai pengaturan PORTO |
| BETTER_AUTH_SECRET, BETTER_AUTH_URL, FRONTEND_URL | Konfigurasi autentikasi PORTO. Daftarkan origin shop saat menghubungkan frontend |
| NODE_ENV | development untuk demo lokal |
| SHOP_MOCK_WEBHOOK_SECRET | Rahasia acak khusus mock minimal 32 karakter |
| SHOP_DEMO | true mengizinkan checkout demo hanya pada development atau test |
| SHOP_ENCRYPTION_KEY | 32 byte acak berbentuk 64 digit hex, terpisah dari rahasia lain |
| PRODSELLER_API_KEY | Opsional untuk cek saldo dan sinkronisasi katalog oleh admin. Kosongkan untuk demo |

Buat kunci lokal dengan `openssl rand -hex 32` dan simpan di secret manager atau .env backend. Jangan masukkan rahasia ke source control, frontend, log atau laporan kesalahan. Pastikan URL database menunjuk database pengembangan. Perintah berikut mengubah database tersebut.

```sh
pnpm db:migrate
pnpm db:seed:shop
pnpm dev
```

1. Login menggunakan Better Auth. Panggil `shop.catalog` dengan objek kosong melalui klien tRPC. Ambil variantId dan price untuk SKU DEMO-KEY atau DEMO-EMAIL.
2. Panggil `shop.checkout` dengan bentuk input berikut. Sesuaikan ID dengan hasil katalog dan buat UUID baru untuk checkout baru.

```json
{
  "checkoutKey": "75825bdb-de28-4297-9fac-e23bf366c043",
  "lines": [
    { "variantId": 1, "quantity": 1, "expectedPrice": "99000", "emails": [] }
  ]
}
```

3. Dari terminal lain pada backend, jalankan `pnpm shop:work PW-UUID_INVOICE` dengan nomor invoice lengkap dari respons. Perintah menyimulasikan verifikasi untuk satu invoice demo lalu menjalankan worker berulang. Tanpa argumen worker hanya memproses pekerjaan yang telah dibayar. Hentikan dengan Ctrl+C.
4. Panggil `shop.purchase` dengan string nomor invoice memakai sesi pemilik order. Data pelanggan tidak disertakan dalam respons admin pemeriksaan.

## Administrasi dan migrasi

Admin memakai protectedProcedure. Gunakan `shop.configureProdSeller(true)`, `shop.sync("prodseller")`, `shop.supplies({})`, `shop.setRate("16500")`, lalu `shop.publish` dengan bentuk input di src/shop/catalog.ts. Nilai kurs hanya contoh. Publikasi adalah upsert kategori dan produk berdasarkan slug, varian berdasarkan SKU, serta pemetaan berdasarkan pasangan ID. Kirim nilai lengkap, termasuk isActive untuk setiap tingkat. Perubahan kategori bersama memengaruhi produk lain di kategori itu. `shop.review` dan `shop.margin` hanya untuk admin.

Demo hanya menampilkan sumber demo. Dengan SHOP_DEMO=false, katalog dapat menampilkan sumber nyata yang dipilih admin. Checkout live tetap tertutup. Pastikan database demo tidak dipakai untuk produksi agar kurs percobaan dan data contoh terpisah.

Migrasi 0026 di PORTO sudah mempunyai SQL dan catatan jurnal tetapi belum mempunyai snapshot. Snapshot 0026 dipulihkan dari skema sebelum penambahan shop dan dicocokkan dengan SQL lama. Migrasi 0027 hanya menambah tabel, tipe dan constraint shop. Migrasi 0030 menambah platform katalog, jurnal dan settlement. Tidak mengubah SQL lama. Ambil backup dan uji di staging sebelum menerapkan ke database yang sudah ada.

## Tahap berikutnya

Lihat [checklist sebelum produksi](shop_operations.md#checklist-sebelum-produksi).

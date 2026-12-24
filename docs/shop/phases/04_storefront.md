# Fase 4 — Storefront dinamis

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../architecture.md)

**Fase prasyarat** 3. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P4-001

**Katalog publik · P1**

Ganti ketergantungan runtime pada shop/src/data/products.ts dengan API. Muat kategori, produk, varian, harga, stok, unggulan, pencarian, filter, urutan, paginasi atau muat lanjut dan produk terkait bila relevan.

**Bukti penerimaan** — Hanya produk layak tayang muncul. Dua kartu per baris, kategori satu baris bergulir horizontal dan filter tetap berfungsi. API gagal tidak memunculkan dummy produksi.

## P4-002

**Detail produk · P1**

Tampilkan gambar, nama, deskripsi, pilihan varian, harga, stok, kuantitas, metode kirim, aktivasi, instruksi dan syarat. Sediakan tambah keranjang, beli sekarang dan wishlist.

**Bukti penerimaan** — Uji perubahan varian, stok kosong dan validasi jumlah. Respons publik tidak memuat modal, margin, kredensial atau data internal supplier.

## P4-003

**Keranjang · P1**

Gunakan ID varian. Dukung tambah, ubah jumlah, hapus, kosongkan, persistensi tamu, penyimpanan akun dan penggabungan saat login.

**Bukti penerimaan** — Uji login berulang tanpa menggandakan jumlah, stok turun, produk nonaktif atau dihapus. Validasi ulang harga dan minta konfirmasi eksplisit saat berubah.

## P4-004

**Wishlist · P1**

Simpan wishlist tamu secara lokal dan wishlist akun di database. Gabungkan secara idempoten saat login.

**Bukti penerimaan** — Uji dua perangkat, login ulang, logout dan pergantian akun tanpa kebocoran antaruser.

## P4-005

**Akun dan checkout · P0**

Pertahankan Better Auth, registrasi email dan password, verifikasi email, login, reset password, pemulihan sesi, invoice dan histori order. Konfirmasi email aktivasi per unit sebelum checkout.

**Bukti penerimaan** — Uji sesi kedaluwarsa, akses lintas akun dan perubahan quote. Hubungkan pembayaran sesuai fase 5.

## P4-006

**Keadaan UI · P1**

Sediakan skeleton, kosong, galat, coba lagi dan stok habis pada halaman yang relevan. Pertahankan tema terang dan gelap serta navigasi responsif.

**Bukti penerimaan** — Verifikasi browser di empat viewport, termasuk scroll kategori, fokus dan pemulihan setelah API gagal.

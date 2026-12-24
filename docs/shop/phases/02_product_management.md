# Fase 2 — Katalog dan manajemen produk

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../architecture.md)

**Fase prasyarat** 1. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P2-001

**Model produk · P1**

Bedakan produk supplier, produk toko, varian dan pemetaan. Gunakan kembali tabel existing, ID eksternal per supplier dan SKU unik sesuai cakupan. Pisahkan ketersediaan stok dari status publikasi.

**Bukti penerimaan** — Pemetaan lintas supplier valid dapat dibedakan. Referensi invalid dan impor ganda termasuk balapan request ditolak atau dikembalikan secara idempoten.

## P2-002

**Katalog admin · P1**

Dukung cari, urut, paginasi, filter supplier, stok, status impor dan aktivasi, detail dan pilihan massal. Tampilkan harga asli, stok, jenis pengiriman dan waktu sinkronisasi.

**Bukti penerimaan** — Uji kombinasi filter, pemilihan lintas halaman dan stok yang tidak dinyatakan sebagai angka.

## P2-003

**Impor · P1**

Impor tunggal atau massal ke produk baru atau existing. Pilih atau buat kategori, tentukan varian, markup, harga dan draft atau publikasi eksplisit. Tampilkan hasil per baris.

**Bukti penerimaan** — Uji impor berulang, kegagalan sebagian dan pelestarian data kustom. Sebelum konfirmasi tampilkan USDT, modal IDR, harga jual, biaya, laba dan margin dari layanan harga fase 3. Verifikasi akhir setelah P3-002.

## P2-004

**CRUD produk · P1**

Kelola nama, slug, deskripsi pendek dan lengkap, thumbnail, galeri bila relevan, kategori, tag, varian, harga jual dan pembanding, panduan, syarat, durasi, lisensi, aktivasi, unggulan, visibilitas dan SEO.

**Bukti penerimaan** — Uji buat, baca, ubah dan arsip. Petakan DRAFT, PUBLISHED, INACTIVE, OUT_OF_STOCK dan ARCHIVED ke skema aktual tanpa memutus histori order.

## P2-005

**Kategori · P1**

Sediakan tambah, ubah, arsip atau hapus aman, ikon, slug, urutan, status aktif dan jumlah produk.

**Bukti penerimaan** — Kategori terpakai tidak menghasilkan referensi yatim. Uji slug ganda dan efek kategori nonaktif.

## P2-006

**Sinkronisasi aman · P0**

Perbarui harga, histori harga, stok dan ketersediaan. Deteksi produk baru dan hilang setelah semua halaman lengkap. Jangan publikasi otomatis atau timpa nama, deskripsi dan thumbnail kustom.

**Bukti penerimaan** — Uji API gagal, respons kosong mencurigakan, halaman parsial, perubahan harga, stok habis dan dua proses bersamaan. Pertahankan katalog terakhir jika kelengkapan meragukan.

## P2-007

**Penjadwalan · P2**

Atur interval melalui konfigurasi, kunci per supplier, hormati kuota bersama dan rekam durasi, jumlah perubahan serta kegagalan.

**Bukti penerimaan** — Uji dua scheduler, hasil lama datang terlambat dan pemulihan sesudah restart tanpa menimpa data terbaru.

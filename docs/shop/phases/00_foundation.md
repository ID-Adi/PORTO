# Fase 0 — Audit dan fondasi

[Indeks](../master_specification.md) · [Progres](../development_progress.md) · [Acuan](../architecture.md)

**Fase prasyarat** —. Terapkan [aturan eksekusi](../execution_rules.md) dan [kriteria penerimaan](../acceptance_criteria.md).

## P0-001

**Audit repository · P0**

Catat branch, HEAD, status staged, unstaged dan untracked. Baca AGENTS terdekat, empat panduan Shop dan skrip aktual. Petakan setiap fitur ke file, API, tabel, UI, tes, kekurangan dan utang teknis.

**Bukti penerimaan** — Setiap fitur memiliki bukti dan klasifikasi IMPLEMENTED, PARTIALLY_IMPLEMENTED, MOCK_ONLY, NOT_IMPLEMENTED, BROKEN atau UNVERIFIED.

## P0-002

**Baseline · P0**

Inventarisasi versi dan dependensi, port, layanan, env tanpa nilai, migrasi dan database uji. Jalankan matriks pengujian sebelum perubahan.

**Bukti penerimaan** — Pisahkan kegagalan awal, lingkungan, dependensi dan regresi baru. Catat perintah, hasil dan alasan tes yang dilewati.

## P0-003

**Kontrak lintas modul · P0**

Petakan pemilik data, dependensi, batas auth, transaksi dan HTTP, pemrosesan asinkron, galat, transisi status, event jurnal, presisi serta zona waktu.

**Bukti penerimaan** — Telusuri satu checkout hingga settlement dan satu kegagalan setelah pembayaran. Dokumentasikan keputusan dan pertanyaan bisnis terbuka.

## P0-004

**Fondasi data · P0**

Audit tabel dan indeks. Rancang constraint idempotensi, snapshot, versi harga, histori status, inbox, antrean dan jurnal. Terapkan fondasi bersama yang diperlukan sebelum modul pemakai.

**Bukti penerimaan** — Uji upgrade pada data lama dan instalasi kosong. Buktikan data portfolio tetap utuh dan prosedur pemulihan terdokumentasi.

## P0-005

**Isolasi lingkungan · P0**

Validasi konfigurasi terpusat dan matriks izin. Pisahkan identitas pelanggan, admin dan worker serta sumber event demo, sandbox dan live.

**Bukti penerimaan** — Uji konfigurasi terlarang saat startup dan saat job dieksekusi. Tidak ada efek eksternal nyata.

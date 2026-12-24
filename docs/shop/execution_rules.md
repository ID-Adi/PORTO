# Aturan eksekusi

[Spesifikasi](master_specification.md) · [Progres](development_progress.md)

## Urutan kerja

1. Pastikan direktori aktif. Baca AGENTS.md terdekat, memori lokal terkait dan skill relevan. Periksa branch, HEAD, git status, diff staged dan unstaged serta file baru. Gunakan panduan [arsitektur](architecture.md) untuk menemukan modul.
2. Baca checkpoint, spesifikasi fase dan kontrak terkait. Cocokkan bukti dengan kode aktual setelah pergantian sesi atau pemadatan konteks. Ulangi hanya pemeriksaan yang terdampak perubahan atau belum terbukti.
3. Pada awal siklus, audit dan jalankan baseline. Pertahankan fungsi yang sudah benar. Tutup tugas yang sudah ada dengan bukti, hindari membuat implementasi paralel.
4. Pilih tugas siap menurut dependensi. P0 melindungi keamanan, uang dan transaksi. P1 mencakup fungsi inti. P2 mencakup operasi. P3 untuk peningkatan opsional. Prioritas tidak menghapus persyaratan.
5. Implementasikan irisan lengkap dari data, API dan UI hingga pengujian serta panduan. Tinjau diff, uji dan perbaiki regresi. Lanjutkan tanpa meminta persetujuan rutin. Jika ada hambatan, kerjakan bagian independen termasuk mock dan kontrak internal.
6. Perbarui checklist setelah kelompok perubahan, setiap akhir fase dan sebelum interupsi. Catat tugas baru dengan ID berikutnya tanpa mengubah ID lama. Simpan langkah lanjutan yang konkret. Jangan bergantung pada riwayat chat.

## Status tugas

| Status | Syarat |
|---|---|
| TODO | Belum dievaluasi dalam siklus ini |
| IN_PROGRESS | Pekerjaan atau audit dimulai |
| IMPLEMENTED | Kode tersedia, bukti penerimaan belum lengkap |
| VERIFIED | Uji terkait berhasil dan bukti tercatat |
| BLOCKED | Ada dependensi spesifik, dampak, pemilik keputusan dan syarat pembukaan |
| COMPLETED | Bukti, dokumentasi dan [kriteria penerimaan](acceptance_criteria.md) lengkap |

Pisahkan subpekerjaan eksternal yang tertahan dari implementasi internal. Jika terjadi regresi, buka kembali tugas dan simpan alasan. Catat tes yang belum dijalankan secara eksplisit.

## Batas perubahan

- Fokus pada Shop. Pertahankan portfolio, data, perubahan pengguna dan indeks Git. Jangan reset, restore, stash, pull, rebase, membuat branch, commit atau push tanpa instruksi eksplisit. Hindari force push dan reset destruktif.
- Jangan deploy, menjalankan migrasi produksi, memakai saldo nyata, membuat order supplier nyata, pembayaran atau refund nyata. Gunakan penampung email lokal saat menguji. Terapkan [matriks keamanan](security_requirements.md).
- Pertahankan tes dan pemeriksaan TypeScript serta ESLint. Larang keberhasilan palsu, placeholder dan fallback demo tersembunyi. Pisahkan masalah lama dari regresi baru.
- Gunakan pnpm dan lockfile masing-masing modul. Validasi dependensi sebelum menambah paket besar. Dokumentasikan alasan untuk perubahan arsitektur atau dependensi signifikan.
- Gunakan bahasa Indonesia untuk UI dan dokumentasi. Perbarui panduan aktual di docs/ dan contoh env terkait tanpa nilai rahasia. Jaga satu sumber untuk tiap aturan.

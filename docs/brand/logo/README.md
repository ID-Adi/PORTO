# PAWA — Logo

Monokrom murni (`#000` / `#FFF`), tanpa gradien. Semua glyph dibangun di grid integer
(stroke 3 unit, tinggi glyph 20 unit) sehingga tepi jatuh di piksel penuh pada 32px.

| File | Isi | viewBox |
|------|-----|---------|
| `pawa-monogram-*.svg` | Monogram PW (arah A · Grid) | 32×32 |
| `pawa-wordmark-*.svg` | Wordmark PAWA | 64×32 |
| `pawa-lockup-*.svg` | Tile monogram + wordmark | 100×32 |
| `favicon.svg` | Monogram putih di atas hitam | 32×32 |
| `explorations/b-chamfer-*` | Arah B: potongan 45° (P kanan-atas, W kiri-bawah) | 32×32 |
| `explorations/c-frame-*` | Arah C: monogram dalam bingkai tipis | 40×40 |

Varian: `black-on-white` dan `white-on-black` (background ikut di dalam SVG).

- Dipakai di toko, portfolio, favicon, dan invoice: arah C (bingkai tipis).
- Pratinjau: buka `preview.html` di browser.
- Regenerasi: `python3 generate.py` (sumber geometri tunggal untuk semua file).

# Homepage hero illustration stays static on scroll

## Outcome
Di homepage, ilustrasi studio di panel kanan hero tidak lagi bertransisi ke backdrop fixed / berpindah pose per section saat di-scroll. Gambar diam di tempatnya dan ikut tergulir bersama halaman.

## Acceptance checks
- Scroll homepage desktop: ilustrasi hero tidak pindah ke backdrop, tetap di panel hero — manual `#hero-static-scroll`
- Halaman /blog (journal) tetap punya transisi story ilustrasi — manual `#journal-unchanged`
- Type-check & lint frontend bersih — unit: tsc --noEmit + eslint `#types-lint`

## Approach
Di `frontend/src/features/experience/illustration-story.tsx`, tambah flag `travels = !fullScene`. Untuk variant `home`: phase tetap `hero`, `--story-hero-ink`/`--story-hero-detail` tetap 1, artwork backdrop tidak di-transform dan `--story-ink`/`--story-line` tetap 0. Blok handoff snapshot monitor (khusus home) dihapus.

## Decisions
- Walking scene homepage dipertahankan; hanya transisi ilustrasi studio yang dimatikan (permintaan user: gambar kanan hero diam).
- Variant journal tidak diubah.

## Tasks
### Plan
- [x] Telusuri sumber transisi scroll ilustrasi hero `#locate-transition`
### Build
- [x] Matikan transisi ilustrasi untuk variant home `#disable-home-transition`
- [x] Hapus blok handoff yang tidak terpakai `#remove-handoff`
- [x] Commit perubahan `#commit`
### Test
- [x] tsc --noEmit + eslint `#run-typecheck`
- [x] Smoke test homepage & /blog di browser lokal `#smoke-test`
### Review
- [ ] User review homepage hero diam saat scroll `#review`

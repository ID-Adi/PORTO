export const categories = ["Semua", "Template", "UI Kit", "Aset Desain", "Source Code", "E-book"] as const;
export type Category = (typeof categories)[number];

export type Product = {
  id: string;
  name: string;
  category: Exclude<Category, "Semua">;
  format: string;
  price: number;
  sales: number;
  released: string;
  description: string;
  includes: string[];
};

export const products: Product[] = [
  {
    id: "mono", name: "Mono — Portfolio Template", category: "Template", format: "Framer",
    price: 129000, sales: 328, released: "2026-09-02",
    description: "Portofolio monokrom untuk desainer dan fotografer. Susun studi kasus, tampilkan galeri, dan ubah tipografi langsung di Framer.",
    includes: ["5 halaman responsif", "Koleksi CMS untuk proyek", "Panduan kustomisasi"],
  },
  {
    id: "forma", name: "Forma — Dashboard UI Kit", category: "UI Kit", format: "Figma",
    price: 189000, sales: 286, released: "2026-11-08",
    description: "Rancang dashboard analitik dari komponen Figma yang bisa dipakai ulang, lengkap dengan grafik, tabel, dan navigasi.",
    includes: ["120 komponen dengan Auto Layout", "16 layar desktop dan mobile", "Variabel tema terang dan gelap"],
  },
  {
    id: "orbit", name: "Orbit — 3D Icon Pack", category: "Aset Desain", format: "PNG, Blender",
    price: 79000, sales: 252, released: "2026-11-18",
    description: "Kumpulan ikon tiga dimensi dengan tekstur satin dan metalik untuk landing page, presentasi, atau ilustrasi aplikasi.",
    includes: ["48 bentuk geometris", "PNG transparan 2400 px", "File Blender yang bisa diedit"],
  },
  {
    id: "launch", name: "Launch — SaaS Starter Kit", category: "Source Code", format: "Next.js",
    price: 249000, sales: 230, released: "2026-10-13",
    description: "Mulai aplikasi SaaS dengan struktur halaman, navigasi, dan komponen formulir siap pakai untuk Next.js.",
    includes: ["Source code TypeScript", "12 halaman contoh", "Petunjuk instalasi lokal"],
  },
  {
    id: "grid", name: "Prinsip Grid & Layout", category: "E-book", format: "PDF",
    price: 59000, sales: 217, released: "2026-08-28",
    description: "Pelajari cara memilih kolom, jarak, dan hierarki visual lewat contoh tata letak situs editorial dan toko online.",
    includes: ["PDF berbahasa Indonesia, 96 halaman", "12 studi kasus", "Lembar latihan grid"],
  },
  {
    id: "pixel", name: "Senja — Pixel Wallpaper", category: "Aset Desain", format: "PNG",
    price: 0, sales: 201, released: "2026-12-01",
    description: "Pemandangan pegunungan saat matahari terbenam dalam gaya pixel art untuk layar laptop dan ponsel.",
    includes: ["6 ilustrasi pixel art", "Versi desktop 4K", "Versi vertikal untuk ponsel"],
  },
  {
    id: "nara", name: "Nara — Studio Template", category: "Template", format: "Framer",
    price: 149000, sales: 143, released: "2026-08-10",
    description: "Situs bergaya editorial untuk studio kreatif dengan halaman layanan dan direktori proyek.",
    includes: ["4 halaman Framer", "Galeri responsif", "Panduan CMS"],
  },
  {
    id: "line", name: "Linea — Outline Icons", category: "UI Kit", format: "Figma, SVG",
    price: 49000, sales: 138, released: "2026-12-12",
    description: "Ikon garis dengan ketebalan konsisten untuk menu, tombol, tabel, dan navigasi aplikasi.",
    includes: ["240 ikon SVG", "Komponen Figma", "Grid dasar 24 px"],
  },
  {
    id: "folio", name: "Folio — Developer Blog", category: "Source Code", format: "Astro",
    price: 99000, sales: 124, released: "2026-09-23",
    description: "Blog pribadi berbasis Astro untuk menulis catatan teknis dan menampilkan cuplikan kode.",
    includes: ["Proyek Astro dan MDX", "Tema terang dan gelap", "Contoh artikel dan dokumentasi"],
  },
];

export const priceLabel = (value: number) => value === 0 ? "Gratis" : "Rp" + value.toLocaleString("id-ID");

export const sortOptions = ["Terpopuler", "Terbaru", "Harga terendah", "Harga tertinggi"] as const;
export type SortOrder = (typeof sortOptions)[number];

export function searchProducts(items: readonly Product[], query: string, category: Category, sort: SortOrder) {
  const keyword = query.trim().toLowerCase();
  return items.filter(p =>
    (category === "Semua" || p.category === category) &&
    [p.name, p.category, p.format].join(" ").toLowerCase().includes(keyword)
  ).sort((a, b) => {
    switch (sort) {
      case "Terbaru": return b.released.localeCompare(a.released);
      case "Harga terendah": return a.price - b.price;
      case "Harga tertinggi": return b.price - a.price;
      default: return b.sales - a.sales;
    }
  });
}

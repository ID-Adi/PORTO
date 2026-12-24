import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { textParts } from "../src/lib/links";

// Butuh backend demo yang sudah di-seed, worker, dan server Shop. Lihat README bagian Pemeriksaan.
const cards = (page: Page) => page.getByRole("region", { name: "Daftar produk" }).getByRole("article");
const cors = { "Access-Control-Allow-Origin": "http://localhost:3001", "Access-Control-Allow-Credentials": "true" };

test("the catalog shows two cards on phones and up to five on desktop without horizontal overflow", async ({ page }) => {
  await page.goto("/");
  for (const [width, columns] of [[320, 2], [360, 2], [390, 2], [600, 2], [768, 3], [921, 4], [1024, 4], [1440, 5]]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(cards(page)).toHaveCount(9);
    const rows = await cards(page).evaluateAll(nodes => {
      const counts = new Map<number, number>();
      for (const node of nodes) { const top = node.getBoundingClientRect().top; counts.set(top, (counts.get(top) ?? 0) + 1); }
      return [...counts.values()];
    });
    expect(rows).toEqual(Array.from({ length: Math.ceil(9 / columns) }, (_, i) => Math.min(columns, 9 - i * columns)));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.locator("header button, header a, [role=group] button, article, article h2").evaluateAll(nodes => nodes.every(n => n.scrollWidth <= n.clientWidth + 1))).toBe(true);
  }
});

test("categories scroll in one row and keep the sort control in place", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const group = page.getByRole("group", { name: "Kategori produk" }), sort = page.getByLabel("Urutkan produk");
  await expect(group.getByRole("button", { name: "E-book" })).toBeAttached();
  await sort.selectOption("price-desc");
  const rect = await sort.boundingBox();
  const tops = await group.getByRole("button").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  expect(await group.evaluate(row => row.scrollWidth > row.clientWidth)).toBe(true);
  await group.getByRole("button", { name: "E-book" }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect.poll(() => group.evaluate(row => row.scrollLeft)).toBeGreaterThan(0);
  await expect(sort).toHaveValue("price-desc");
  expect(await sort.boundingBox()).toEqual(rect);
  await group.getByRole("button", { name: "Semua" }).click();
  await expect(cards(page).first()).toContainText("Launch");
});

test("search and filters live in the URL and survive reload and back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Aset Desain" }).click();
  await page.getByLabel("Urutkan produk").selectOption("price-asc");
  await expect(cards(page).first()).toContainText("Linea");
  await page.getByLabel("Cari produk").fill("orbit");
  await expect(cards(page)).toHaveCount(1);
  await expect(page).toHaveURL(/q=orbit.*category=aset-desain.*sort=price-asc/);
  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByLabel("Cari produk")).toHaveValue("orbit");
  await page.getByRole("link", { name: "Orbit — 3D Icon Pack" }).click();
  await expect(page).toHaveURL(/products\/orbit$/);
  await page.goBack();
  await expect(page.getByLabel("Cari produk")).toHaveValue("orbit");
  await page.getByLabel("Cari produk").fill("tidakada");
  await expect(page.getByText("Produk tidak ditemukan")).toBeVisible();
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await expect(cards(page)).toHaveCount(9);
});

test("product detail switches variant and quantity without leaking internals", async ({ page, request }) => {
  const html = await (await request.get("http://localhost:4002/api/shop/catalog/products/forma")).text();
  expect(html).not.toMatch(/cost|margin|supplier|provider|markup|profit/i);
  await page.goto("/products/forma");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Forma");
  await expect(page).toHaveTitle(/Forma/);
  await page.getByLabel(/Lisensi tim/).check();
  await page.getByRole("button", { name: "Tambah", exact: true }).click();
  await expect(page.getByText("Rp778.000")).toBeVisible();
  await page.getByRole("button", { name: "Beli sekarang" }).click();
  await expect(page).toHaveURL(/\/checkout\?variant=\d+&quantity=2$/);
  await expect(page.getByText("Silakan masuk")).toBeVisible();
  expect((await page.goto("/products/tidak-ada"))?.status()).toBe(404);
  await expect(page.getByText("Halaman tidak ditemukan")).toBeVisible();
});

test("an API outage shows an error with retry and never a dummy catalog", async ({ page }) => {
  await page.route("**/api/shop/catalog/**", route => route.abort());
  await page.goto("/");
  await expect(page.getByText("Katalog belum bisa dimuat")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.unroute("**/api/shop/catalog/**");
  await page.getByRole("button", { name: "Coba lagi" }).click();
  await expect(cards(page)).toHaveCount(9);
});

test("a changed price must be accepted before checkout", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Tambah Mono/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Rp129.000");
  await page.evaluate(() => {
    const lines = JSON.parse(localStorage.getItem("pawa-shop-cart-2")!);
    localStorage.setItem("pawa-shop-cart-2", JSON.stringify([{ ...lines[0], seenPrice: "100000" }]));
  });
  await page.reload();
  await page.getByRole("button", { name: "Keranjang, 1 produk" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Harga berubah");
  await expect(dialog.getByRole("button", { name: "Lanjut ke checkout" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Pakai harga baru" }).click();
  await expect(dialog.getByRole("button", { name: "Lanjut ke checkout" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Hapus Mono" }).click();
  await expect(dialog).toContainText("masih kosong");
});

test("guest cart and wishlist follow a new account through payment, delivery and another device", async ({ page, browser }) => {
  const mailbox = process.env.SHOP_TEST_MAIL;
  test.skip(!mailbox, "SHOP_TEST_MAIL menunjuk folder penampung email lokal.");
  test.setTimeout(150_000);
  const email = `buyer-${Date.now()}@example.org`, password = "Test-only/123";
  await page.goto("/");
  await page.getByRole("button", { name: /^Simpan Forma/ }).click();
  await expect(page.getByRole("button", { name: /^Simpan Forma/ })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/products/launch");
  await page.getByRole("button", { name: "Tambah", exact: true }).click();
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Lanjut belanja" }).click();
  await page.goto("/");
  await page.getByRole("button", { name: /^Tambah Mono/ }).click();
  await dialog.getByRole("button", { name: "Lanjut ke checkout" }).click();
  await page.getByRole("button", { name: "Masuk" }).click();
  await dialog.getByRole("button", { name: "Buat akun" }).click();
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await dialog.getByLabel("Kata sandi", { exact: true }).fill(password);
  await dialog.getByText("Kirim kode verifikasi").click();
  const code = () => readdirSync(mailbox!).map(f => readFileSync(join(mailbox!, f), "utf8")).filter(m => m.includes(email)).at(-1)?.match(/^(\d{6})$/m)?.[1];
  await expect.poll(code).toBeTruthy();
  await dialog.getByLabel("Kode verifikasi", { exact: true }).fill(code()!);
  await dialog.getByRole("button", { name: "Buat akun" }).click();
  await expect(dialog).toContainText("Akunmu sudah aktif");
  await dialog.getByRole("button", { name: "Tutup" }).click();
  // Keranjang tamu tergabung ke akun. Launch butuh satu email per unit.
  await expect(page.getByLabel("Unit 2")).toHaveValue(email);
  await page.getByLabel("Unit 2").fill("second@example.org");
  await expect(page.getByText("Rp628.500")).toBeVisible();
  await page.getByLabel("Voucher").fill("PAWA10");
  await expect(page.getByText("Rp618.500")).toBeVisible();
  const elsewhere = await browser.newContext();
  const phone = await elsewhere.newPage();
  await phone.goto("/");
  await phone.getByRole("button", { name: "Masuk" }).click();
  await phone.getByRole("dialog").getByLabel("Email").fill(email);
  await phone.getByRole("dialog").getByLabel("Kata sandi", { exact: true }).fill(password);
  await phone.getByRole("dialog").getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Keranjang, 3 produk", includeHidden: true })).toBeAttached();
  await phone.goto("/?saved=1");
  await expect(cards(phone)).toHaveCount(1);
  await page.getByRole("button", { name: "Bayar", exact: true }).click();
  await expect(page).toHaveURL(/\/payment\/PW-/);
  await page.reload();
  await expect(page.getByText("Sisa waktu pembayaran")).toBeVisible();
  await page.getByText("Jalankan simulasi").click();
  await expect(page).toHaveURL(/\/success$/);
  await page.getByRole("link", { name: "Detail pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Selesai", exact: true })).toBeVisible({ timeout: 100_000 });
  await expect(page.getByText("2 dari 2 unit terkirim")).toBeVisible();
  await expect(page.getByText("Aktivasi ke second@example.org")).toBeVisible();
  await expect(page.getByText("DEMO-1", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Tampilkan" }).first().click();
  await expect(page.getByText("DEMO-1", { exact: true })).toBeVisible();
  const url = page.url();
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/DEMO-|Test-only|example\.org/);
  await phone.goto("/");
  await expect(phone.getByRole("button", { name: "Keranjang, 0 produk" })).toBeVisible();
  await elsewhere.clearCookies();
  await phone.goto(url);
  await expect(phone.getByText("Silakan masuk")).toBeVisible();
  await elsewhere.close();
});

test("account modal registers with OTP, restores session, rotates password and signs out", async ({ page }) => {
  const email = "demo@example.org";
  const password = "demo/1234";
  let user: { email: string } | null = null;
  await page.route("**/api/shop/auth/*", async route => {
    const path = new URL(route.request().url()).pathname.split("/").pop();
    if (path === "logout") user = null;
    if (path === "register") {
      expect(route.request().postDataJSON()).toEqual({ email, password, code: "123456" });
      user = { email };
    }
    await route.fulfill({ json: path?.endsWith("-code") ? { ok: true } : { user }, headers: cors });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Masuk" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Buat akun" }).click();
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await dialog.getByLabel("Kata sandi", { exact: true }).pressSequentially(password);
  await dialog.getByText("Kirim kode verifikasi").click();
  await dialog.getByLabel("Kode verifikasi", { exact: true }).fill("123456");
  await dialog.getByRole("button", { name: "Buat akun" }).click();
  await expect(dialog).toContainText("Akunmu sudah aktif");
  await page.reload();
  await page.getByRole("button", { name: "Akun", exact: true }).click();
  await dialog.getByText("Ganti kata sandi").click();
  await dialog.getByLabel("Kata sandi saat ini").fill(password);
  await dialog.getByLabel("Kata sandi baru").fill("update/5678");
  await dialog.getByText("Kirim kode verifikasi").click();
  await dialog.getByLabel("Kode verifikasi", { exact: true }).fill("654321");
  await dialog.getByRole("button", { name: "Ganti kata sandi" }).click();
  await expect(dialog).toContainText("Kata sandi diperbarui");
  await dialog.getByRole("button", { name: "Keluar" }).click();
  await expect(dialog).toContainText("Kamu sudah keluar");
  const persisted = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(persisted).not.toContain(password);
  expect(persisted).not.toContain(email);
});

test("links in product text keep their address and leave punctuation and unsafe schemes as text", () => {
  const links = (text: string) => textParts(text).flatMap(p => typeof p === "string" ? [] : [p.label]);
  expect(links("Buka https://a.example/x?y=1. Lalu (http://b.example/z), selesai")).toEqual(["https://a.example/x?y=1", "http://b.example/z"]);
  expect(links("https://a.example/wiki/A_(b)")).toEqual(["https://a.example/wiki/A_(b)"]);
  expect(links("javascript:alert(1) data:text/html,x https:// ftp://a.example")).toEqual([]);
  const text = "Langkah:\nhttps://a.example/\nSelesai";
  expect(textParts(text).map(p => typeof p === "string" ? p : p.label).join("")).toBe(text);
});

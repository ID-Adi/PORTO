import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Panel admin di frontend. Butuh SHOP_TEST_ADMIN="email:sandi" dan satu pesanan demo selesai yang belum direfund. Jalankan storefront.spec.ts lebih dulu.
const [email, password] = (process.env.SHOP_TEST_ADMIN ?? "").split(":");
const panel = process.env.SHOP_TEST_PANEL ?? "http://localhost:3000";
test.skip(!email, "SHOP_TEST_ADMIN belum diatur");
test.setTimeout(120_000);

const open = (page: Page, search: string) => page.goto(`${panel}/admin/shop?tab=${search}`);
const figure = (page: Page, title: string) => page.getByRole("button", { name: new RegExp("^" + title) });
let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("pageerror", e => problems.push(e.message));
  page.on("response", r => { if (r.status() >= 500) problems.push(r.status() + " " + r.url()); });
  await page.goto(panel + "/login");
  expect(await page.evaluate(async body => (await fetch("http://localhost:4002/api/auth/sign-in/email", { method: "POST", credentials: "include",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).status, { email, password })).toBe(200);
});
test.afterEach(() => expect(problems).toEqual([]));

test("tabs, filters and dialogs live in the URL and survive reload and back", async ({ page }) => {
  await open(page, "ringkasan");
  await figure(page, "Penjualan neto").click();
  await expect(page).toHaveURL(/tab=keuangan&view=jurnal&account=4100/);
  await expect(page.getByText("4100 Penjualan", { exact: true }).last()).toBeVisible();
  await page.goBack();
  await expect(figure(page, "Laba operasi")).toBeVisible();
  await page.getByRole("navigation", { name: "Navigasi Shop" }).getByRole("button", { name: "Pesanan" }).click();
  await page.getByLabel("Semua status").selectOption("COMPLETED");
  await page.getByRole("region", { name: "Daftar pesanan" }).getByRole("button").first().click();
  await expect(page.getByRole("dialog", { name: "Detail pesanan" }).getByText("Korelasi")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Detail pesanan" }).getByText("Korelasi")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Semua status")).toHaveValue("COMPLETED");
});

test("supplier balance and sync report a dated reading next to the ledger", async ({ page }) => {
  await open(page, "supplier");
  await page.getByRole("button", { name: "Cek saldo" }).click();
  await expect(page.getByText(/dibaca \d/)).toBeVisible();
  await page.getByRole("button", { name: "Riwayat" }).click();
  await expect(page.getByRole("dialog").getByRole("row")).not.toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByText("Log sinkronisasi").click();
  const rows = page.getByRole("region", { name: "Log sinkronisasi" }).getByRole("row"), before = await rows.count();
  await page.getByRole("button", { name: /Sinkronkan katalog|Ulangi sinkronisasi/ }).click();
  await expect(rows).toHaveCount(Math.min(11, before + 1));
});

test("a product goes from draft to archive, and an unsellable draft is refused", async ({ page }) => {
  const name = "Uji " + randomUUID().slice(0, 8);
  await open(page, "produk");
  await page.getByRole("button", { name: "Produk", exact: true }).last().click();
  const dialog = page.getByRole("dialog", { name: "Produk baru" });
  await dialog.getByLabel("Nama", { exact: true }).fill(name);
  await dialog.getByRole("combobox", { name: /^Kategori/ }).selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Buat draf" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Tayangkan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Belum ada varian yang bisa dijual" })).toBeVisible();
  await page.getByRole("button", { name: "Varian", exact: true }).click();
  const variant = page.getByRole("dialog", { name: "Tambah varian" });
  await variant.getByRole("combobox", { name: /^Produk supplier/ }).selectOption({ label: await variant.locator("option", { hasText: "Demo license" }).innerText() });
  await variant.getByLabel("Nama varian").fill("Standar");
  await variant.getByLabel("SKU").fill("UJI-" + randomUUID().slice(0, 8));
  await variant.getByRole("button", { name: "Simpan varian" }).click();
  await expect(page.getByText("Margin bersih")).toBeVisible();
  await page.getByRole("button", { name: "Tayangkan" }).click();
  await expect(page.getByText("Tayang", { exact: true })).toBeVisible();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Arsipkan" }).click();
  await expect(page.getByRole("button", { name: "Pulihkan" })).toBeVisible();
});

test("bulk import keeps the selection across pages and shows prices before saving", async ({ page }) => {
  await open(page, "supplier&view=katalog&imported=no");
  const region = page.getByRole("region", { name: "Katalog supplier" });
  await expect(region.or(page.getByText("Tidak ada produk yang cocok."))).toBeVisible();
  test.skip(!(await page.getByRole("button", { name: "Berikutnya" }).count()), "Butuh lebih dari 25 produk supplier yang belum diimpor");
  await region.getByRole("checkbox").nth(0).check();
  await region.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await expect(page).toHaveURL(/offset=25/);
  await region.getByRole("checkbox").first().check();
  await expect(page.getByText("3 dipilih")).toBeVisible();
  await page.getByRole("button", { name: "Impor pilihan" }).click();
  const dialog = page.getByRole("dialog", { name: "Impor 3 produk" });
  await dialog.getByRole("combobox", { name: /^Kategori/ }).selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Hitung pratinjau" }).click();
  await expect(dialog.getByRole("region", { name: "Pratinjau harga" }).getByRole("row")).toHaveCount(4);
  await dialog.getByRole("button", { name: "Impor 3 produk" }).click();
  await expect(page.getByRole("dialog", { name: "Hasil impor" }).getByText("Berhasil")).toHaveCount(3);
  await page.getByRole("button", { name: "Selesai" }).click();
  await expect(page.getByText("3 dipilih")).toHaveCount(0);
});

test("simulator, rate and settings use the server figures", async ({ page }) => {
  await open(page, "produk&view=simulator");
  await page.getByLabel("Harga supplier USDT").fill("4");
  await page.getByRole("textbox", { name: /^Kurs/ }).fill("18200");
  await page.getByLabel("Markup %").fill("33.33");
  await page.getByRole("button", { name: "Hitung" }).click();
  await expect(page.getByText("Titik impas")).toBeVisible();
  await expect(page.getByText("Rp72.800").first()).toBeVisible();
  await open(page, "pengaturan");
  const days = page.getByLabel("Hari pencairan gateway"), next = String((Number(await days.inputValue()) + 1) % 10);
  await days.fill(next);
  await page.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByText("Pengaturan disimpan")).toBeVisible();
  await page.reload();
  await expect(days).toHaveValue(next);
});

test("expense, reversal, exports and settlement move the reports together", async ({ page }) => {
  const note = "Uji hosting " + randomUUID().slice(0, 8);
  await open(page, "keuangan&view=catatan");
  await page.getByRole("button", { name: "Pengeluaran" }).click();
  const form = page.getByRole("dialog", { name: "Pengeluaran" });
  await form.getByLabel("Nominal IDR").fill("150000");
  await form.getByLabel("Keterangan").fill(note);
  await form.getByRole("button", { name: "Simpan catatan" }).click();
  const row = page.getByRole("row").filter({ hasText: note }).last();
  await row.getByRole("button", { name: "Balikkan" }).click();
  await page.getByRole("dialog").getByLabel("Alasan").fill("Salah catat");
  await page.getByRole("dialog").getByRole("button", { name: "Balikkan" }).click();
  await expect(row.getByText("Sudah dibalik")).toBeVisible();
  await open(page, "keuangan&view=laporan");
  const report = page.getByRole("listitem").filter({ hasText: "Laba rugi" });
  for (const [button, extension] of [["CSV", "csv"], ["Excel", "xlsx"], ["PDF", "pdf"]]) {
    const [file] = await Promise.all([page.waitForEvent("download"), report.getByRole("button", { name: button }).click()]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${extension}$`));
  }
  await open(page, "keuangan&view=settlement");
  await page.getByRole("button", { name: "Batch", exact: true }).click();
  const batch = page.getByRole("dialog", { name: "Buat batch settlement" }), choice = batch.getByRole("checkbox").first(), empty = batch.getByText("Semua transaksi sudah masuk batch.");
  await expect(choice.or(empty)).toBeVisible();
  if (await empty.isVisible()) return;
  const reference = "UJI-" + randomUUID().slice(0, 8);
  await choice.check();
  await batch.getByLabel("Referensi gateway").fill(reference);
  await batch.getByRole("button", { name: "Buat batch" }).click();
  await page.getByRole("button", { name: reference }).click();
  const detail = page.getByRole("dialog", { name: "Settlement " + reference });
  await detail.getByLabel("Referensi mutasi").fill("BANK-1");
  await detail.getByRole("button", { name: "Catat mutasi" }).click();
  await detail.getByLabel("Catatan perubahan status").fill("Cocok dengan mutasi");
  await detail.getByRole("button", { name: "Rekonsiliasi" }).click();
  await expect(detail.getByText("Direkonsiliasi")).toBeVisible();
});

test("refund is requested from the order, approved, and finished by the worker", async ({ page }) => {
  await open(page, "pesanan&status=COMPLETED");
  await page.getByRole("region", { name: "Daftar pesanan" }).getByRole("button").first().click();
  const order = page.getByRole("dialog", { name: "Detail pesanan" });
  await order.getByRole("button", { name: "Refund", exact: true }).click();
  await order.getByLabel("Alasan").fill("Uji pengembalian penuh");
  await order.getByRole("button", { name: "Ajukan refund" }).click();
  await expect(order.getByText("Menunggu persetujuan")).toBeVisible();
  await open(page, "pembayaran&view=refund");
  await page.getByRole("button", { name: "Putuskan" }).first().click();
  await page.getByRole("dialog").getByLabel("Catatan").fill("Disetujui untuk uji");
  await page.getByRole("dialog").getByRole("button", { name: "Simpan keputusan" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("region", { name: "Daftar refund" }).getByRole("row").nth(1).getByText("Selesai")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
});

test("every section fits four viewports without horizontal overflow", async ({ page }) => {
  for (const view of ["ringkasan", "pesanan", "produk", "produk&view=kategori", "produk&view=simulator", "produk&view=kurs", "supplier", "supplier&view=katalog", "pembayaran", "pembayaran&view=refund", "pembayaran&view=webhook", "keuangan", "keuangan&view=kas",
    "keuangan&view=jurnal", "keuangan&view=catatan", "keuangan&view=settlement", "keuangan&view=laporan", "pengaturan", "pengaturan&view=metode", "pengaturan&view=akses", "pengaturan&view=audit", "pengaturan&view=operasional"]) {
    await open(page, view);
    await expect(page.getByRole("heading", { name: "PAWA Shop" })).toBeVisible();
    await expect(page.getByText("Memuat data…")).toHaveCount(0);
    for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view} ${width}`).toBeLessThanOrEqual(width);
    }
  }
});

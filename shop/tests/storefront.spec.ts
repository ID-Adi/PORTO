import { test, expect } from "@playwright/test";

test("the catalog shows two cards per row on mobile and desktop", async ({ page }) => {
  await page.goto("/");
  for (const width of [320, 390, 600, 601, 768, 920, 921, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.getByRole("article")).toHaveCount(9);
    const rows = await page.getByRole("article").evaluateAll(cards => {
      const counts = new Map<number, number>();
      for (const card of cards) {
        const top = card.getBoundingClientRect().top;
        counts.set(top, (counts.get(top) ?? 0) + 1);
      }
      return [...counts.values()];
    });
    expect(rows).toEqual([2, 2, 2, 2, 1]);
    const bodyWidth = await page.getByRole("main").evaluate(element => element.getBoundingClientRect().right);
    expect(bodyWidth).toBeLessThanOrEqual(width);
    const buttonsFit = await page.locator("header button, [role=group] button, article, article h2")
      .evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1));
    expect(buttonsFit).toBe(true);
  }
});

test("filter, sort, save a product and reopen it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "UI Kit", exact: true }).click();
  await page.getByLabel("Urutkan produk").selectOption({ label: "Harga terendah" });
  await expect(page.getByRole("article").first()).toContainText("Linea");
  await page.getByLabel("Cari produk").fill("forma");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: /^Simpan Forma/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Simpan Forma/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Tersimpan" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Forma");
});

test("cart survives a reload, checkout only clears after a server invoice", async ({ page }) => {
  let paid = false;
  const expires = new Date(Date.now() + 30 * 60000).toISOString();
  await page.route("**/api/shop/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/api/shop/")[1];
    const payment = { id: 42, status: paid ? "PAID" : "PENDING", paidAt: null, expiredAt: expires,
      totalAmount:"130500", customerFee:"1500", method:"QRIS", qrCode:"demo", simulator:true };
    const invoiceNumber = "PW-123";
    const data: Record<string,unknown> = {
      "auth/session": { user: { email:"demo@example.org" } },
      "payment-methods": [{ id:1, name:"QRIS", category:"QRIS", expirationMinutes:30 }],
      variants: { rows:[{ id:3, name:"Mono", slug:"mono", variant:"Lisensi", price:"129000" }], after:null },
      "checkout/preview": { subtotal:"129000", discount:"0", customerFee:"1500", totalAmount:"130500" },
      checkout: { invoiceNumber, payment },
      "payments/42/simulate": { status:"DONE" },
      "orders/PW-123": { invoiceNumber, id:9, lines:[], refunds:[], payment, subtotal:"129000", discount:"0",
        paymentStatus:payment.status, serverTime:new Date().toISOString(), status:paid ? "COMPLETED" : "WAITING_PAYMENT" },
    };
    if (request.method() === "POST" && path === "checkout") {
      expect(request.postDataJSON()).toEqual({ idempotencyKey:expect.any(String), voucherCode:"", paymentMethodId:1,
        lines:[{ productVariantId:3, quantity:1, activationEmails:[] }] });
    }
    if (request.method() === "POST" && path === "payments/42/simulate") paid = true;
    await route.fulfill({ json:data[path], headers:{ "Access-Control-Allow-Origin":"http://localhost:3001",
      "Access-Control-Allow-Credentials":"true" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Mono — Portfolio Template", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await dialog.getByRole("button", { name: "Lanjut belanja" }).click();
  await page.getByRole("button", { name: /^Tambah Forma/ }).click();
  await expect(dialog).toContainText("Rp318.000");
  await page.reload();
  await page.getByRole("button", { name: "Keranjang, 2 produk" }).click();
  await dialog.getByRole("button", { name: /^Hapus Forma/ }).click();
  await dialog.getByText("Lanjut ke checkout").click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByText("Rp130.500")).toBeVisible();
  await page.getByRole("button", {name:"Bayar", exact:true}).click();
  await expect(page).toHaveURL(/\/payment\/PW-123$/);
  await page.reload();
  await expect(page.getByText("Sisa waktu pembayaran")).toBeVisible();
  await page.getByText("Jalankan simulasi").click();
  await expect(page).toHaveURL(/\/payment\/PW-123\/success$/);
  await expect(page.getByText("Pembayaran berhasil", { exact:true })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Keranjang, 0 produk" })).toBeVisible();
});

test("mobile categories scroll in one row without moving or resetting the sort control", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  const group = page.getByRole("group", { name: "Kategori produk" });
  const sort = page.getByLabel("Urutkan produk");
  await sort.selectOption({ label: "Harga tertinggi" });
  const rect = await sort.boundingBox();
  const tops = await group.getByRole("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  expect(await group.evaluate(row => row.scrollWidth > row.clientWidth)).toBe(true);
  const last = group.getByRole("button", { name: "E-book", exact: true });
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => group.evaluate(row => row.scrollLeft)).toBeGreaterThan(0);
  await expect(sort).toHaveValue("Harga tertinggi");
  expect(await sort.boundingBox()).toEqual(rect);
  await expect(page.getByRole("article")).toHaveCount(1);
  await group.getByRole("button", { name: "Semua" }).click();
  await expect(page.getByRole("article")).toHaveCount(9);
  await expect(page.getByRole("article").first()).toContainText("Launch");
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
    await route.fulfill({ json: path?.endsWith("-code") ? { ok: true } : { user },
      headers: { "Access-Control-Allow-Origin": "http://localhost:3001", "Access-Control-Allow-Credentials": "true" } });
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

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

// Chat tamu, akun dan admin di browser. Butuh backend lokal, panel admin, SHOP_TEST_ADMIN="email:sandi"
// dan SHOP_TEST_BUYERS="email:sandi,email:sandi,email:sandi" berisi tiga akun tanpa percakapan.
const pair = (text: string) => text.split(":") as [string, string];
const admin = pair(process.env.SHOP_TEST_ADMIN ?? ""), buyers = (process.env.SHOP_TEST_BUYERS ?? "").split(",").filter(Boolean).map(pair);
const panel = process.env.SHOP_TEST_PANEL ?? "http://localhost:3000";
test.skip(!admin[0] || buyers.length < 3, "SHOP_TEST_ADMIN atau SHOP_TEST_BUYERS belum diatur");
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const shot = (page: Page, name: string) => process.env.SHOP_TEST_SHOTS ? page.screenshot({ path: `${process.env.SHOP_TEST_SHOTS}/${name}.png` }) : undefined;
const launcher = (page: Page) => page.getByRole("button", { name: /^Chat/ });
const log = (page: Page) => page.getByRole("log", { name: "Pesan" });
async function say(page: Page, text: string) {
  await page.getByLabel("Tulis pesan").fill(text);
  await page.getByRole("button", { name: "Kirim pesan" }).click();
  await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
}
async function login(page: Page, [email, password]: [string, string]) {
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  const form = page.getByRole("dialog").filter({ hasText: "PAWA / SHOP" });
  await form.getByLabel(/^Email/).fill(email);
  await form.getByLabel(/^Kata sandi/).first().fill(password);
  await form.locator('button[type="submit"]').click();
  await expect(form.getByRole("button", { name: "Keluar" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
}
async function logout(page: Page) {
  await page.getByRole("button", { name: "Akun", exact: true }).click();
  await page.getByRole("button", { name: /^Keluar/ }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "PAWA / SHOP" }).getByLabel(/^Kata sandi/)).toBeVisible();
  await page.keyboard.press("Escape");
}

let staff: BrowserContext, desk: Page;
test.beforeAll(async ({ browser }) => {
  staff = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  desk = await staff.newPage();
  await desk.goto(panel + "/login");
  expect(await desk.evaluate(async body => (await fetch("http://localhost:4002/api/auth/sign-in/email", { method: "POST", credentials: "include",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).status, { email: admin[0], password: admin[1] })).toBe(200);
  await desk.goto(panel + "/admin/shop?tab=chat");
});
test.afterAll(() => staff?.close());
const threads = () => desk.getByRole("region", { name: "Daftar chat" });
async function answer(text: string) {
  await desk.getByLabel(/^Balas /).fill(text);
  await desk.getByRole("button", { name: "Kirim", exact: true }).click();
  await expect(log(desk).getByText(text, { exact: true })).toHaveCount(1);
}

test("a phone guest chats, signs in, and keeps the same conversation", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/");
  await shot(page, "hp-toko");
  await launcher(page).click();
  await shot(page, "hp-kosong");
  await say(page, "Halo, <b>stok</b> ada?");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect.poll(async () => (await context.cookies("http://localhost:4002")).find(c => c.name === "pawa-chat")).toMatchObject({ httpOnly: true, sameSite: "Lax" });

  // Admin melihat pesan tanpa memuat ulang.
  await threads().getByRole("button", { name: /^Tamu #/ }).first().click();
  await expect(log(desk).getByText("Halo, <b>stok</b> ada?", { exact: true })).toBeVisible();
  await answer("Ada, silakan pesan.");
  await expect(log(page).getByText("Ada, silakan pesan.", { exact: true })).toBeVisible();
  await shot(page, "hp-chat");

  // Chat tertutup menunjukkan jumlah pesan baru.
  await page.getByRole("button", { name: "Tutup chat" }).click();
  await answer("Ada lagi?");
  await expect(page.getByRole("button", { name: "Chat, 1 pesan baru" })).toBeVisible();

  await login(page, buyers[0]);
  await expect(desk.getByRole("heading", { name: buyers[0][0] })).toBeVisible();
  await launcher(page).click();
  await expect(page.getByText(buyers[0][0])).toBeVisible();
  await expect(log(page).getByRole("listitem")).toHaveCount(3);
  await answer("Akunmu sudah tertaut.");
  await expect(log(page).getByText("Akunmu sudah tertaut.", { exact: true })).toBeVisible();
  await shot(desk, "admin-chat");

  // Perangkat lain dengan akun yang sama melihat percakapan yang sama.
  const other = await browser.newContext(), laptop = await other.newPage();
  await laptop.goto("/");
  await login(laptop, buyers[0]);
  await launcher(laptop).click();
  await expect(log(laptop).getByRole("listitem")).toHaveCount(4);
  await shot(laptop, "desktop-chat");
  await other.close();

  // Keluar, lalu akun lain masuk di browser yang sama.
  await page.getByRole("button", { name: "Tutup chat" }).click();
  await logout(page);
  await launcher(page).click();
  await expect(page.getByText("Kamu chat sebagai tamu")).toBeVisible();
  await expect(log(page).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "Tutup chat" }).click();
  await login(page, buyers[1]);
  await launcher(page).click();
  await expect(page.getByText(buyers[1][0])).toBeVisible();
  await expect(log(page).getByRole("listitem")).toHaveCount(0);
  await say(page, "Saya akun kedua");
  await context.close();
});

test("messages survive a dropped connection exactly once on both sides", async ({ browser }) => {
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto("/");
  await launcher(page).click();
  await say(page, "Sebelum putus");
  await threads().getByRole("button", { name: /Sebelum putus/ }).click();
  await context.setOffline(true);
  await page.getByLabel("Tulis pesan").fill("Saat putus");
  await page.getByRole("button", { name: "Kirim pesan" }).click();
  await expect(page.getByRole("button", { name: "Kirim ulang" })).toBeVisible();
  await answer("Dibalas saat pembeli putus");
  await context.setOffline(false);
  await expect(log(page).getByText("Dibalas saat pembeli putus", { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Kirim ulang" })).toHaveCount(0);

  // Server sudah menyimpan, tetapi jawabannya hilang di jalan.
  let lost = 0;
  await context.route("**/api/shop/chat/messages", async route => {
    if (route.request().method() !== "POST" || lost++) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.getByLabel("Tulis pesan").fill("Jawaban hilang");
  await page.getByRole("button", { name: "Kirim pesan" }).click();
  await expect.poll(() => lost).toBeGreaterThan(0);
  const again = page.getByRole("button", { name: "Kirim ulang" });
  await again.click({ timeout: 2000 }).catch(() => { /* Pembaruan langsung lebih dulu menampilkan pesannya. */ });
  await expect(again).toHaveCount(0);
  for (const side of [page, desk]) for (const text of ["Saat putus", "Jawaban hilang"]) await expect(log(side).getByText(text, { exact: true })).toHaveCount(1);
  await context.close();
});

test("the panel handles several conversations, drafts, search and status", async ({ browser }) => {
  const contexts = await Promise.all(["Percakapan satu", "Percakapan dua"].map(async text => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto("/");
    await launcher(page).click();
    await say(page, text);
    return { context, page };
  }));
  const item = (text: string) => threads().getByRole("button", { name: new RegExp(text) });
  await item("Percakapan satu").click();
  await desk.getByLabel(/^Balas /).fill("Draf untuk satu");
  await item("Percakapan dua").click();
  await expect(log(desk).getByText("Percakapan dua")).toBeVisible();
  await expect(desk.getByLabel(/^Balas /)).toHaveValue("");
  await answer("Balasan untuk dua");
  await item("Percakapan satu").click();
  await expect(desk.getByLabel(/^Balas /)).toHaveValue("Draf untuk satu");
  await desk.getByLabel(/^Balas /).press("Enter");
  await expect(log(contexts[0].page).getByText("Draf untuk satu", { exact: true })).toBeVisible();
  await expect(log(contexts[0].page).getByText("Balasan untuk dua")).toHaveCount(0);
  await expect(log(contexts[1].page).getByText("Balasan untuk dua", { exact: true })).toBeVisible();

  await desk.getByRole("button", { name: "Tandai selesai" }).click();
  await expect(contexts[0].page.getByText("Percakapan ini ditandai selesai.")).toBeVisible();
  await threads().getByLabel("Semua status").selectOption("RESOLVED");
  await expect(threads().getByRole("listitem")).toHaveCount(1);
  await threads().getByLabel("Semua status").selectOption("");
  await threads().getByRole("searchbox").fill(buyers[0][0]);
  await threads().getByRole("button", { name: "Cari" }).click();
  await expect(threads().getByRole("listitem")).toHaveCount(1);
  await item(buyers[0][0]).click();
  const order = desk.getByRole("list", { name: "Pesanan pembeli" }).getByRole("button").first();
  if (await order.count()) { await order.click(); await expect(desk.getByRole("dialog", { name: "Detail pesanan" })).toBeVisible(); await desk.keyboard.press("Escape"); }
  await desk.setViewportSize({ width: 390, height: 844 });
  await desk.goto(panel + "/admin/shop?tab=chat");
  await expect(threads()).toBeVisible();
  await shot(desk, "admin-hp-daftar");
  await item(buyers[0][0]).click();
  await expect(log(desk).getByText("Akunmu sudah tertaut.")).toBeVisible();
  await shot(desk, "admin-hp-chat");
  await Promise.all(contexts.map(c => c.context.close()));
});

test("a guest chat joins the account's earlier conversation", async ({ browser }) => {
  const first = await browser.newContext(), phone = await first.newPage();
  await phone.goto("/");
  await login(phone, buyers[2]);
  await launcher(phone).click();
  await say(phone, "Dari HP");
  const second = await browser.newContext(), laptop = await second.newPage();
  await laptop.goto("/");
  await launcher(laptop).click();
  await say(laptop, "Dari laptop tanpa masuk");
  await login(laptop, buyers[2]);
  for (const page of [laptop, phone]) await expect(log(page).getByRole("listitem")).toHaveCount(2);
  await first.close();
  await second.close();
});

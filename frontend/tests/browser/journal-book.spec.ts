import { expect, test } from "@playwright/test";

for (const width of [360, 768, 1440]) {
  test(`journal turns, filters and opens articles at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    if (width === 360) await page.emulateMedia({ reducedMotion: "reduce" });
    const portraits: string[] = [];
    page.on("request", r => { if (r.url().includes("manga-halftone")) portraits.push(r.url()); });
    await page.goto("/blog");
    const book = page.getByRole("group", { name: "Buku jurnal" });
    const link = book.getByRole("link");
    await expect(link).toHaveAttribute("href", "/blog/architecture-without-the-wait");
    await book.getByRole("button", { name: "Halaman berikutnya" }).press("Enter");
    await expect(book.locator("[data-direction]")).toHaveCount(0);
    await expect(link).toHaveAttribute("href", "/blog/a-quiet-interface");
    await book.getByRole("button", { name: "Halaman sebelumnya" }).click();
    await expect(link).toHaveAttribute("href", "/blog/architecture-without-the-wait");
    await page.getByRole("textbox", { name: "Cari artikel" }).fill("quiet");
    await expect(link).toHaveAttribute("href", "/blog/a-quiet-interface");
    expect(portraits).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await link.click();
    await expect(page).toHaveURL(/\/blog\/a-quiet-interface$/);
  });
}

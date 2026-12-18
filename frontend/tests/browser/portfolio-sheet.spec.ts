import { expect, test } from "@playwright/test";

test("home opens without the workstation and flips from the keyboard", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.goto("/");
  const sheet = page.getByRole("button", { name: "Flip portfolio sheet" });
  const [cover, reverse] = await sheet.locator("#folio-content > span").all();
  await expect(cover).toContainText("Portfolio");
  await expect(reverse).toBeHidden();
  await sheet.press("Enter");
  await expect(sheet).toHaveAttribute("aria-pressed", "true");
  await expect(cover).toBeHidden();
  await expect(reverse).toBeVisible();
  await expect(reverse).toContainText("ERP systems");
  await sheet.press("Space");
  await expect(reverse).toBeHidden();
  await expect(sheet).toBeFocused();
  await expect(page.locator(".illustration-hero img, .workstation-screens, canvas")).toHaveCount(0);
  expect(requests.some(url => url.includes("manga-workstation"))).toBe(false);
});

test("the sheet responds to a mouse and settles when it leaves", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const sheet = page.getByRole("button", { name: "Flip portfolio sheet" });
  await expect(sheet).toHaveCSS("rotate", "5deg");
  const bounds = await sheet.boundingBox();
  if (!bounds) throw new Error("Missing sheet");
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.25);
  await expect(sheet).not.toHaveCSS("transform", "none");
  await page.mouse.move(0, 0);
  await expect(sheet).toHaveCSS("transform", "none");
});

for (const width of [320, 390, 768, 1440]) {
  test(`sheet fits at ${width}px and flips instantly with reduced motion`, async ({ browser }) => {
    const page = await browser.newPage({
      hasTouch: true, reducedMotion: "reduce", viewport: { width, height: 900 },
    });
    await page.goto(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100");
    const sheet = page.getByRole("button", { name: "Flip portfolio sheet" });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("#folio-content")).toHaveCSS("transition-duration", "0s");
    for (const side of ["false", "true"]) {
      await expect(sheet).toHaveAttribute("aria-pressed", side);
      const face = sheet.locator('[aria-hidden="false"]');
      await expect(face).toBeVisible();
      expect(await face.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
      await sheet.tap();
    }
    await expect(sheet).toHaveAttribute("aria-pressed", "false");
    await page.close();
  });
}

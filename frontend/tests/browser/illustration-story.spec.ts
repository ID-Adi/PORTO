import { expect, test } from "@playwright/test";

for (const path of ["/", "/blog"]) {
  test(`${path} anchors the enlarged illustration to the viewport bottom without clipping its sides`, async ({ page }) => {
    for (const [width, height] of [[360, 800], [390, 844], [768, 900], [1440, 1000], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      const story = page.locator(".illustration-story");
      await expect(story).toHaveAttribute("data-story-mode", "animated");
      for (const location of ["middle", "end"]) {
        await page.evaluate((where) => scrollTo(0, where === "end" ? document.documentElement.scrollHeight : document.documentElement.scrollHeight * 0.5), location);
        await expect(story).toHaveAttribute("data-story-progress", "1.000");
        await expect.poll(async () => {
          const box = await page.locator(".illustration-story-backdrop").boundingBox();
          return box && Math.abs(box.y + box.height - height);
        }).toBeLessThan(1);
        const ink = await page.locator(".illustration-story-artwork").evaluate(el => {
          const matrix = new DOMMatrix(getComputedStyle(el).transform);
          const studio = !!el.closest(".illustration-story")?.querySelector(".illustration-hero-studio");
          // Measured visible pixels of the asset, rather than its white canvas margin.
          const coordinates = studio ? [[17, 24], [1228, 24], [17, 1230], [1228, 1230]] : [[14, 174], [1239, 174], [14, 1149], [1239, 1149]];
          const points = coordinates.map(([x, y]) =>
            new DOMPoint(x / 1254 * 600, y / 1254 * 600).matrixTransform(matrix),
          );
          return {
            left: Math.min(...points.map(p => p.x)),
            right: Math.max(...points.map(p => p.x)),
            top: Math.min(...points.map(p => p.y)),
            floor: studio ? Math.max(points[2].y, points[3].y) : Math.min(points[2].y, points[3].y),
          };
        });
        expect(ink.left).toBeGreaterThanOrEqual(6);
        expect(ink.right).toBeLessThanOrEqual(width - 6);
        expect(ink.top).toBeGreaterThanOrEqual(60);
        expect(Math.abs(ink.floor - (height - (path === "/" ? 8 : 0)))).toBeLessThan(3);
        // Use most of the available display width or height, including on small screens.
        expect(Math.max((ink.right - ink.left) / width, (height - ink.top) / (height - 96))).toBeGreaterThan(0.85);
      }
    }
  });
}

test("portrait becomes a background through continuous scroll and returns to the hero", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const story = page.locator(".illustration-story");
  const artwork = page.locator(".illustration-story-artwork");
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  const titleTop = await page.locator("h1").evaluate(el => el.getBoundingClientRect().top);
  await page.evaluate(() => scrollTo(0, 200));
  await expect(story).toHaveAttribute("data-story-phase", "transition");
  await expect(page.locator(".illustration-portrait")).toHaveCSS("opacity", "0");
  const first = await artwork.getAttribute("style");
  await page.evaluate(() => scrollTo(0, 350));
  await expect.poll(() => artwork.getAttribute("style")).not.toBe(first);
  const ink = await artwork.locator("img").evaluate(el => Number(getComputedStyle(el).opacity));
  expect(ink).toBeGreaterThan(0);
  expect(ink).toBeLessThan(0.3);
  expect(await page.locator("h1").evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(titleTop - 350, 0);
  expect(await artwork.locator("img").evaluate(el => (el as HTMLImageElement).currentSrc)).toBe(
    await page.locator(".illustration-portrait img").evaluate(el => (el as HTMLImageElement).currentSrc),
  );
  await expect(page.locator(".illustration-story-backdrop")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".illustration-story-backdrop")).toHaveCSS("pointer-events", "none");
  await page.evaluate(() => scrollTo(0, 0));
  await expect(story).toHaveAttribute("data-story-phase", "hero");
  await expect(page.locator(".illustration-portrait")).toHaveCSS("opacity", "1");
  await expect(artwork.locator("img")).toHaveCSS("opacity", "0");
});

test("home chapters change composition and settle after a direct anchor or resize", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/#about");
  const story = page.locator(".illustration-story");
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  await expect(story).toHaveAttribute("data-story-phase", "about");
  const transforms = new Set<string | null>();
  for (const name of ["about", "writing", "contact"]) {
    await page.locator(`#${name}`).evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top - innerHeight * 0.4 + 5));
    await expect(story).toHaveAttribute("data-story-phase", name);
    transforms.add(await page.locator(".illustration-story-artwork").getAttribute("style"));
  }
  expect(transforms.size).toBe(3);
  await page.getByRole("link", { name: "Let’s talk" }).focus();
  await expect(page.getByRole("link", { name: "Let’s talk" })).toBeFocused();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator(".illustration-story-artwork").getAttribute("style")).not.toMatch(/NaN|Infinity/);
});

for (const path of ["/", "/blog"]) {
  test(`${path} has a shorter touch transition and responds to reduced motion`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(`${process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100"}${path}`);
    const story = page.locator(".illustration-story");
    await expect(story).toHaveAttribute("data-story-mode", "animated");
    await expect(page.locator(".illustration-hero")).toHaveAttribute("data-illustration-motion", "static");
    await page.locator(".illustration-hero").evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().bottom - innerHeight * 0.20));
    await expect(story).toHaveAttribute("data-story-progress", "1.000");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator(".illustration-story-artwork img").evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(0.16);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(story).toHaveAttribute("data-story-mode", "static");
    await expect(page.locator(".illustration-story-backdrop")).toHaveCSS("visibility", "hidden");
    await expect(page.locator(".illustration-portrait")).toHaveCSS("opacity", "1");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(story).toHaveAttribute("data-story-mode", "animated");
    await page.getByRole("button", { name: "Search", exact: true }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await context.close();
  });
}

test("data saving skips the decorative source; offline and hidden tabs stop updates", async ({ page, context }) => {
  await page.addInitScript(() => {
    const connection = Object.assign(new EventTarget(), { saveData: true, effectiveType: "4g" });
    Object.defineProperty(navigator, "connection", { configurable: true, value: connection });
  });
  await page.goto("/");
  const story = page.locator(".illustration-story");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "loaded");
  await expect(story).toHaveAttribute("data-story-mode", "static");
  expect(await page.locator(".illustration-story-artwork img").getAttribute("src")).toBeNull();
  await page.evaluate(() => {
    const connection = (navigator as Navigator & { connection: EventTarget & { saveData: boolean } }).connection;
    connection.saveData = false;
    connection.dispatchEvent(new Event("change"));
  });
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    scrollTo(0, 300);
  });
  await page.waitForTimeout(100);
  await expect(story).toHaveAttribute("data-story-phase", "hero");
  await page.evaluate(() => {
    delete (document as unknown as { hidden?: boolean }).hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(story).toHaveAttribute("data-story-phase", "transition");
  await context.setOffline(true);
  await expect(story).toHaveAttribute("data-story-mode", "static");
  await context.setOffline(false);
  await expect(story).toHaveAttribute("data-story-mode", "animated");
});

test("blog recomputes its chapters after search changes and restores after navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/blog");
  const story = page.locator(".illustration-story");
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  await page.locator('[data-story-beat="notes"]').evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top - innerHeight * 0.4 + 10));
  await expect(story).toHaveAttribute("data-story-phase", "notes");
  await page.getByRole("textbox", { name: "Cari artikel" }).fill("no match for this");
  await expect(page.getByText("NO MATCHES", { exact: true })).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.locator(".illustration-story-artwork").getAttribute("style")).not.toMatch(/NaN|Infinity/);
  await page.getByRole("button", { name: "Hapus pencarian" }).click();
  await page.getByRole("link").filter({ has: page.getByRole("heading", { name: "Architecture without the wait" }) }).click();
  await expect(page.locator(".illustration-story-backdrop")).toHaveCount(0);
  await page.goBack();
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

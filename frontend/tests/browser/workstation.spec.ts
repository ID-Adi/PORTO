import { expect, test } from "@playwright/test";

test("only Home uses the studio; Blog retains its portrait and never requests the new asset", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", request => { if (request.url().includes("manga-")) requested.push(request.url()); });
  await page.goto("/blog");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "loaded");
  await expect(page.locator(".illustration-portrait img")).toHaveAttribute("src", /manga-halftone/);
  await expect(page.locator(".workstation-screens")).toHaveCount(0);
  expect(requested.some(url => url.includes("workstation"))).toBe(false);
  await page.goto("/");
  await expect(page.locator(".illustration-portrait img")).toHaveAttribute("src", /manga-workstation/);
  await expect(page.locator(".illustration-portrait img")).toHaveAttribute("alt", /kursi kerja.*rak buku.*dua monitor.*MacBook/);
  await expect(page.locator(".illustration-hero .workstation-screens")).toBeVisible();
});

test("debugging, chart and pipeline animate; keyboard pause freezes them and resume restarts them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const hero = page.locator(".illustration-hero");
  const reel = hero.locator(".workstation-debug-reel");
  const chart = hero.locator(".workstation-market-trace");
  const pipeline = hero.locator(".workstation-pipeline-pulse");
  await expect(hero).toHaveAttribute("data-screen-motion", "running");
  await expect(reel).toHaveCSS("animation-play-state", "running");
  const initial = await pipeline.evaluate(el => getComputedStyle(el).transform);
  await expect.poll(() => pipeline.evaluate(el => getComputedStyle(el).transform)).not.toBe(initial);
  await expect.poll(() => reel.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).f), { timeout: 6000 }).toBeLessThan(-100);
  expect(parseFloat(await chart.evaluate(el => getComputedStyle(el).strokeDashoffset))).toBeLessThan(1);
  const toggle = page.getByRole("button", { name: "Jeda animasi layar" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(reel).toHaveCSS("animation-play-state", "paused");
  const paused = await reel.evaluate(el => getComputedStyle(el).transform);
  await page.waitForTimeout(400);
  await expect(reel).toHaveCSS("transform", paused);
  await page.keyboard.press("Space");
  await expect(reel).toHaveCSS("animation-play-state", "running");
  await page.locator("#about").evaluate(el => el.scrollIntoView());
  await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-state", "ready");
  await expect(reel).toHaveCSS("animation-play-state", "paused");
  await expect(page.locator(".workstation-screens-backdrop .workstation-debug-reel")).toHaveCSS("animation-play-state", "paused");
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(reel).toHaveCSS("animation-play-state", "running");
});

test("screen registration follows the contained image on all viewport sizes and touch can pause it", async ({ browser }) => {
  const context = await browser.newContext({ isMobile: true, hasTouch: true });
  const page = await context.newPage();
  for (const [width, height] of [[360, 800], [390, 844], [768, 900], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100"}/`);
    await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "loaded");
    const error = await page.locator(".illustration-hero").evaluate(el => {
      const image = el.querySelector(".illustration-portrait img")!.getBoundingClientRect();
      const svg = el.querySelector<SVGSVGElement>(".workstation-screens")!;
      const scale = Math.min(image.width, image.height) / 1254;
      const actual = new DOMPoint(495, 333).matrixTransform(svg.getScreenCTM()!);
      const x = image.x + (image.width - 1254 * scale) / 2 + 495 * scale;
      const y = image.y + (image.height - 1254 * scale) / 2 + 333 * scale;
      return Math.max(Math.abs(x - actual.x), Math.abs(y - actual.y));
    });
    expect(error).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "Jeda animasi layar" }).tap();
  await expect(page.locator(".illustration-hero .workstation-debug-reel")).toHaveCSS("animation-play-state", "paused");
  await context.close();
});

test("reduced motion, data saving, offline and hidden tabs pause screens while the scene stays readable", async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { configurable: true, value: Object.assign(new EventTarget(), { saveData: false, effectiveType: "4g" }) }));
  await page.goto("/");
  const hero = page.locator(".illustration-hero");
  await expect(hero).toHaveAttribute("data-screen-motion", "running");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(hero).toHaveAttribute("data-screen-motion", "paused");
  await expect(hero.locator(".workstation-debug-reel")).toHaveCSS("animation-name", "none");
  await expect(hero.locator(".workstation-screens")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await context.setOffline(true);
  await expect(hero).toHaveAttribute("data-screen-motion", "paused");
  await context.setOffline(false);
  await expect(hero).toHaveAttribute("data-screen-motion", "running");
  await page.evaluate(() => {
    const connection = (navigator as Navigator & { connection: EventTarget & { saveData: boolean } }).connection;
    connection.saveData = true;
    connection.dispatchEvent(new Event("change"));
  });
  await expect(hero).toHaveAttribute("data-screen-motion", "paused");
  await expect(hero.locator(".workstation-debug-reel")).toHaveCSS("animation-play-state", "paused");
  await page.evaluate(() => {
    const connection = (navigator as Navigator & { connection: EventTarget & { saveData: boolean } }).connection;
    connection.saveData = false;
    connection.dispatchEvent(new Event("change"));
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(hero).toHaveAttribute("data-screen-motion", "paused");
});

test("failed image has no orphaned monitor UI and cached reload restores both picture and screens", async ({ page }) => {
  const image = /\/_next\/image\?.*manga-workstation/;
  await page.route(image, route => route.fulfill({ status: 404, body: "missing" }));
  await page.goto("/");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "error");
  await expect(page.locator(".illustration-hero .workstation-screens")).toBeHidden();
  await expect(page.getByRole("button", { name: "Jeda animasi layar" })).toBeHidden();
  await expect(page.locator("h1")).toBeVisible();
  await page.unroute(image);
  await page.reload();
  await expect(page.locator(".illustration-hero")).toHaveAttribute("data-screen-motion", "running");
  await page.reload();
  await expect(page.locator(".illustration-hero .workstation-screens")).toBeVisible();
});

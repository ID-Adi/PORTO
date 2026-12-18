import { expect, test, type Page } from "@playwright/test";

const assetPattern = /\/illustrations\/manga-(?:walk-atlas-v3|city)(?:-mobile)?\.webp/;

async function enterCity(page: Page) {
  await page.goto("/#about");
  await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-state", "ready");
  await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-progress", "1.000");
}

test("desktop loads only the skyline and returns to the portfolio sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const requests: string[] = [];
  page.on("request", request => { if (assetPattern.test(request.url())) requests.push(request.url()); });
  await page.goto("/");
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
  expect(requests).toHaveLength(0);
  await page.locator("#about").evaluate(el => el.scrollIntoView());
  const scene = page.locator(".illustration-walk");
  await expect(scene).toHaveAttribute("data-walk-state", "ready");
  await expect(scene).toHaveAttribute("data-walk-progress", "1.000");
  expect(requests).toHaveLength(1);
  expect(requests[0]).toContain("manga-city");
  await expect(page.locator(".illustration-walk-person, .illustration-walk-atlas")).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(scene).toHaveAttribute("data-walk-progress", "0.000");
  await expect(page.locator("#folio-content")).toBeInViewport();
  await page.locator("#about").evaluate(el => el.scrollIntoView());
  await expect(scene).toHaveAttribute("data-walk-progress", "1.000");
  expect(requests).toHaveLength(1);
});

test("city fits tablet, desktop and landscape in both themes", async ({ page }) => {
  for (const [width, height] of [[768, 900], [1440, 1000], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await enterCity(page);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(mode => document.documentElement.classList.toggle("dark", mode === "dark"), theme);
      for (const target of ["middle", "end"]) {
        await page.evaluate(where => scrollTo(0, where === "end" ? document.documentElement.scrollHeight : document.documentElement.scrollHeight / 2), target);
        await page.waitForTimeout(80);
        const bounds = await page.locator(".illustration-walk-city").boundingBox();
        expect(bounds).not.toBeNull();
        expect(Math.abs(bounds!.y + bounds!.height - height)).toBeLessThan(2);
        expect(bounds!.width).toBeCloseTo(width, 0);
        await expect(page.locator(".illustration-walk-person")).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.locator(".illustration-story-backdrop")).toHaveCSS("pointer-events", "none");
        await expect(page.locator(".illustration-walk-city img")).toHaveCSS("filter", theme === "dark" ? "invert(1)" : "none");
      }
    }
  }
});

test("mobile shows the sheet without the walker, keeps city fixed, and restores desktop on resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on("request", request => { if (assetPattern.test(request.url())) requests.push(request.url()); });
  await page.goto("/");
  const story = page.locator(".illustration-story");
  await expect(story).toHaveAttribute("data-story-mode", "static");
  await expect(page.locator("#folio-content")).toBeVisible();
  await expect(page.locator(".illustration-story-backdrop")).toBeHidden();
  const skyline = () => story.evaluate(el => {
    const css = getComputedStyle(el, "::before");
    return [css.position, css.top, css.height, css.transform, css.backgroundImage];
  });
  const before = await skyline();
  expect(before[0]).toBe("fixed");
  expect(before[3]).toBe("none");
  expect(before[4]).toContain("manga-city-mobile.webp");
  await page.locator("#about").evaluate(el => el.scrollIntoView());
  await page.waitForTimeout(150);
  expect(await skyline()).toEqual(before);
  expect(requests.some(url => url.includes("walk-atlas"))).toBe(false);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-state", "ready");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(story).toHaveAttribute("data-story-mode", "static");
  await expect(page.locator(".illustration-story-backdrop")).toBeHidden();
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await skyline()).toEqual(before);
});

for (const mode of ["save-data", "3g", "reduced", "offline"]) {
  test(`${mode} skips the desktop city asset`, async ({ page, context }) => {
    let requests = 0;
    page.on("request", request => { if (assetPattern.test(request.url())) requests++; });
    if (mode === "reduced") await page.emulateMedia({ reducedMotion: "reduce" });
    if (mode === "save-data" || mode === "3g") await page.addInitScript(kind => {
      Object.defineProperty(navigator, "connection", { configurable: true, value: Object.assign(new EventTarget(), { saveData: kind === "save-data", effectiveType: kind === "3g" ? "3g" : "4g" }) });
    }, mode);
    await page.goto("/");
    await expect(page.locator("#folio-content")).toBeVisible();
    if (mode === "offline") await context.setOffline(true);
    await page.locator("#about").evaluate(el => el.scrollIntoView());
    await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "static");
    await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-state", "idle");
    expect(requests).toBe(0);
  });
}

for (const failure of ["404", "timeout"]) {
  test(`${failure} keeps the sheet and ignores a late city response`, async ({ page }) => {
    let requests = 0;
    await page.route(assetPattern, async route => {
      requests++;
      if (failure === "timeout") {
        const response = await route.fetch();
        await new Promise(resolve => setTimeout(resolve, 9000));
        await route.fulfill({ response }).catch(() => {});
      } else await route.fulfill({ status: 404, body: "missing" });
    });
    await page.goto("/#about");
    const scene = page.locator(".illustration-walk");
    await expect(scene).toHaveAttribute("data-walk-state", "unavailable");
    await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
    await expect(page.locator("#folio-content")).toBeVisible();
    await page.waitForTimeout(failure === "timeout" ? 1600 : 100);
    await page.evaluate(() => scrollBy(0, 150));
    await expect(scene).toHaveAttribute("data-walk-state", "unavailable");
    expect(requests).toBe(1);
    await expect(page.locator(".illustration-walk-atlas")).toHaveCount(0);
    await expect(page.locator("#about")).toBeVisible();
  });
}

test("hidden tabs pause skyline movement; navigation releases object URLs and Blog never loads this Home scene", async ({ page }) => {
  await page.addInitScript(() => {
    const urls: string[] = [];
    Object.assign(window, { releasedWalkUrls: urls });
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (url: string) => { urls.push(url); revoke(url); };
  });
  await enterCity(page);
  const transform = await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    // Read after suspension in the same task: native anchor scrolling may still
    // advance a frame between separate browser commands before the tab is hidden.
    const transform = (document.querySelector(".illustration-walk-city img") as HTMLElement).style.transform;
    scrollBy(0, 200);
    return transform;
  });
  await page.waitForTimeout(100);
  expect(await page.locator(".illustration-walk-city img").evaluate(el => (el as HTMLElement).style.transform)).toBe(transform);
  await page.evaluate(() => {
    delete (document as unknown as { hidden?: boolean }).hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const sources = await page.locator(".illustration-walk img").evaluateAll(images => images.map(el => (el as HTMLImageElement).src));
  await page.locator('a[href="/blog"]').first().click();
  await expect(page).toHaveURL(/\/blog$/);
  await expect(page.locator(".illustration-walk")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { releasedWalkUrls: string[] }).releasedWalkUrls)).toEqual(expect.arrayContaining(sources));
  await page.goBack();
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
});

test("changing motion policy during loading cancels the city asset without a late reveal", async ({ page }) => {
  await page.route(assetPattern, async route => {
    const response = await route.fetch();
    await new Promise(resolve => setTimeout(resolve, 1200));
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto("/#about");
  const scene = page.locator(".illustration-walk");
  await expect(scene).toHaveAttribute("data-walk-state", "loading");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(scene).toHaveAttribute("data-walk-state", "idle");
  await page.waitForTimeout(1600);
  await expect(page.locator(".illustration-walk-atlas")).toHaveCount(0);
  expect(await page.locator(".illustration-walk-city img").getAttribute("src")).toBeNull();
  await expect(page.locator(".illustration-story-backdrop")).toHaveCSS("visibility", "hidden");
});

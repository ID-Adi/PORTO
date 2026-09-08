import { chromium, webkit, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../../../docs/evidence/scene_corrections/", import.meta.url));
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
const engine = process.env.CAPTURE_BROWSER ?? "chromium";
await mkdir(output, { recursive: true });
const browser = await (engine === "webkit" ? webkit : chromium).launch();
const results = [];
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  const record = engine === "chromium" && width === 390 && theme === "light";
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", isMobile: width < 768, hasTouch: width < 768,
    ...(record ? { recordVideo: { dir: "/tmp/porto-scene-correction-video", size: { width, height: 900 } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base);
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
  if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.waitForTimeout(700);
  const prefix = `${engine}-${width}-${theme}`;
  await page.screenshot({ path: `${output}/${prefix}-opening.png` });
  await page.locator(".illustration-hero").screenshot({ path: `${output}/${prefix}-screens.png` });
  const start = await page.locator(".illustration-hero").evaluate(el => Math.max(0, el.getBoundingClientRect().top + scrollY - innerHeight * .18));
  for (const [beat, y] of [["handoff-before", Math.floor(start)], ["handoff-after", Math.ceil(start) + 1]]) {
    await page.evaluate(top => scrollTo({ top, behavior: "instant" }), y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: `${output}/${prefix}-${beat}.png` });
  }
  await page.locator("#about").evaluate(el => el.scrollIntoView({ behavior: "instant" }));
  const walk = page.locator(".illustration-walk");
  await expect(walk).toHaveAttribute("data-walk-state", "ready");
  await page.waitForTimeout(300);
  const captured = new Set();
  for (let i = 0; i < 36; i++) {
    const frame = await walk.getAttribute("data-walk-frame");
    if (["0", "4"].includes(frame) && !captured.has(frame)) {
      await page.screenshot({ path: `${output}/${prefix}-step-${frame}.png` });
      captured.add(frame);
    }
    await page.evaluate(() => scrollBy({ top: 12, behavior: "instant" }));
    await page.waitForTimeout(32);
  }
  expect(captured.size).toBe(2);
  await page.evaluate(() => scrollBy({ top: -100, behavior: "instant" }));
  await expect(walk).toHaveAttribute("data-walk-direction", "left");
  await page.screenshot({ path: `${output}/${prefix}-reverse.png` });
  if (record) {
    for (let i = 0; i < 70; i++) {
      await page.evaluate(() => scrollBy({ top: -42, behavior: "instant" }));
      await page.waitForTimeout(35);
    }
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-phase", "hero");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
  const video = page.video();
  await context.close();
  if (record) await video.saveAs(`${output}/mobile-scroll-both-directions.webm`);
  results.push({ engine, width, theme, overflow, runtimeErrors: errors, steps: [...captured] });
}
await browser.close();
await writeFile(`${output}/${engine}-captures.json`, JSON.stringify(results, null, 2) + "\n");
console.log(`${engine}: 28 screenshots; all captures have no overflow or runtime errors.`);

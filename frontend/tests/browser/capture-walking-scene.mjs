import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
const output = fileURLToPath(new URL("../../../docs/evidence/city_scroll/", import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const captures = [];

async function travel(page, target, duration = 2000) {
  await page.evaluate(async ({ target, duration }) => {
    const from = scrollY;
    const end = Math.max(0, Math.min(target, document.documentElement.scrollHeight - innerHeight));
    const start = performance.now();
    await new Promise(resolve => {
      function step(now) {
        const progress = Math.min(1, (now - start) / duration);
        scrollTo({ top: from + (end - from) * progress, behavior: "instant" });
        if (progress < 1) requestAnimationFrame(step);
        else resolve();
      }
      requestAnimationFrame(step);
    });
  }, { target, duration });
  await page.waitForTimeout(350);
}

for (const [width, height, theme] of [[1440, 1000, "light"], [1440, 1000, "dark"], [390, 844, "light"], [390, 844, "dark"]]) {
  const record = width === 1440 && theme === "light";
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768,
    ...(record ? { recordVideo: { dir: "/tmp/porto-walk-video", size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base);
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", width < 768 ? "static" : "animated");
  if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  const positions = await page.evaluate(() => {
    const hero = document.querySelector(".illustration-hero").getBoundingClientRect();
    const start = hero.bottom + scrollY - innerHeight * 0.12;
    const about = document.querySelector("#about").getBoundingClientRect().top + scrollY;
    return { transition: start + innerHeight * 0.2, walk: Math.max(about, start + innerHeight * 0.6) };
  });
  const beats = [["opening", 0], ["transition", positions.transition], ["walk-right", positions.walk + 380], ["walk-left", positions.walk], ["closing", 1e7], ["return", 0]];
  for (const [beat, y] of beats) {
    await travel(page, y, record ? 2800 : 800);
    if (width >= 768 && !["opening", "return"].includes(beat)) await expect(page.locator(".illustration-walk")).toHaveAttribute("data-walk-state", "ready");
    await page.screenshot({ path: `${output}/home-${width}-${theme}-${beat}.png` });
    const state = await page.locator(".illustration-walk").evaluate(el => ({
      ...el.dataset, scroll: scrollY, overflow: document.documentElement.scrollWidth > innerWidth,
      city: el.querySelector(".illustration-walk-city").getBoundingClientRect().toJSON(),
    }));
    if (state.overflow) throw new Error(`Overflow at ${width}/${theme}/${beat}`);
    captures.push({ width, height, theme, beat, ...state });
  }
  if (errors.length) throw new Error(errors.join("\n"));
  const video = page.video();
  await context.close();
  if (record) await video.saveAs(`${output}/home-walking-scroll.webm`);
}
await browser.close();
await writeFile(`${output}/captures.json`, JSON.stringify(captures, null, 2) + "\n");
console.log(`${captures.length} captures; forward/reverse video; no overflow or browser errors.`);

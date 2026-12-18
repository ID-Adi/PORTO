import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
const output = fileURLToPath(new URL("../../../docs/evidence/illustration_scroll/", import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const states = [];

async function travel(page, to) {
  await page.evaluate(async (target) => {
    const from = scrollY;
    const end = Math.min(target, document.documentElement.scrollHeight - innerHeight);
    const start = performance.now();
    await new Promise((resolve) => {
      const step = (now) => {
        const t = Math.min(1, (now - start) / 1000);
        scrollTo(0, from + (end - from) * t * t * (3 - 2 * t));
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }, to);
  await page.waitForTimeout(350);
}

for (const [name, path] of [["home", "/"]]) {
  for (const [width, theme] of [[1440, "light"], [1440, "dark"], [390, "light"], [390, "dark"]]) {
    const record = width === 1440 && theme === "light";
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
      ...(record ? { recordVideo: { dir: "/tmp/porto-story-video", size: { width, height: 900 } } } : {}),
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base + path);
    await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", name === "home" && width < 768 ? "static" : "animated");
    if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await page.waitForTimeout(600);
    const destinations = await page.evaluate((kind) => {
      const hero = document.querySelector(".illustration-hero").getBoundingClientRect();
      const chapter = document.querySelector(kind === "home" ? "#about" : '[data-story-beat="notes"]');
      const end = document.querySelector(kind === "home" ? "#contact" : "#blog-results");
      const transition = Math.max(0, (hero.top + hero.bottom) / 2 + scrollY - innerHeight * 0.2);
      return [
        ["opening", 0],
        ["transition", transition],
        ["chapter", chapter.getBoundingClientRect().top + scrollY - innerHeight * 0.4 + 5],
        ["closing", kind === "home" ? end.getBoundingClientRect().top + scrollY - 120 : end.getBoundingClientRect().bottom + scrollY - innerHeight + 40],
      ];
    }, name);
    for (const [beat, scroll] of destinations) {
      await travel(page, scroll);
      await page.screenshot({ path: `${output}/${name}-${width}-${theme}-${beat}.png` });
      states.push({ name, width, theme, beat, ...await page.locator(".illustration-story").evaluate(el => ({
        phase: el.dataset.storyPhase,
        progress: Number(el.dataset.storyProgress),
        overflow: document.documentElement.scrollWidth > innerWidth,
        transform: el.querySelector(".illustration-story-artwork")?.style.transform ?? null,
      })) });
    }
    if (record) {
      await travel(page, 0);
      await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-phase", "hero");
    }
    if (errors.length) throw new Error(errors.join("\n"));
    const video = page.video();
    await context.close();
    if (record) await video.saveAs(`${output}/${name}-scroll.webm`);
  }
}
await browser.close();
await writeFile(`${output}/captures.json`, JSON.stringify(states, null, 2) + "\n");
console.log(`${states.length} captures saved; no browser errors.`);

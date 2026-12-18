import { chromium, webkit, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../../../docs/evidence/journal_scene_corrections/", import.meta.url));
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
  await page.goto(base + "/blog");
  const book = page.getByRole("group", {name: "Buku jurnal"});
  await expect(book).toBeVisible();
  if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.waitForTimeout(700);
  const prefix = `${engine}-${width}-${theme}`;
  await page.screenshot({ path: `${output}/${prefix}-opening.png` });
  for (const button of ["Halaman berikutnya", "Halaman sebelumnya"]) {
    await book.getByRole("button", {name: button}).click();
    await expect(book.locator("[data-direction]")).toHaveCount(0);
    await book.screenshot({path: `${output}/${prefix}-${button.split(" ")[1]}.png`});
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
  const video = page.video();
  await context.close();
  if (record) await video.saveAs(`${output}/mobile-book-turn.webm`);
  results.push({ engine, width, theme, overflow, runtimeErrors: errors });
}
await browser.close();
await writeFile(`${output}/${engine}-captures.json`, JSON.stringify(results, null, 2) + "\n");
console.log(`${engine}: all captures have no overflow or runtime errors.`);

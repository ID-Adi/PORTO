import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../../../docs/evidence/portfolio_sheet/", import.meta.url));
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const captures = [];
for (const [width, height, theme] of [[1440, 1000, "light"], [1440, 1000, "dark"], [390, 900, "light"], [390, 900, "dark"]]) {
  const record = width === 1440 && theme === "light";
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768,
    ...(record ? { recordVideo: { dir: "/tmp/porto-sheet-video", size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base);
  const sheet = page.getByRole("button", { name: "Flip portfolio sheet" });
  await expect(sheet).toBeVisible();
  if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
  for (const beat of ["cover", "reverse", "return"]) {
    if (beat !== "cover") {
      await sheet.click();
      await expect(sheet).toHaveAttribute("aria-pressed", String(beat === "reverse"));
      await page.waitForTimeout(850);
    }
    await page.screenshot({ path: `${output}/home-${width}-${theme}-${beat}.png` });
    captures.push({ width, height, theme, beat, ...await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      phase: document.querySelector(".illustration-story").dataset.storyPhase,
      flipped: document.querySelector("[aria-describedby=folio-content]").ariaPressed,
    })) });
  }
  await page.goto(`${base}/blog`);
  await expect(page.getByRole("group", { name: "Buku jurnal" })).toBeVisible();
  await expect(page.locator(".workstation-screens")).toHaveCount(0);
  if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.screenshot({ path: `${output}/blog-${width}-${theme}-unchanged.png` });
  if (errors.length) throw new Error(errors.join("\n"));
  const video = page.video();
  await context.close();
  if (record) await video.saveAs(`${output}/home-portfolio-sheet.webm`);
}
await browser.close();
if (captures.some(item => item.overflow)) throw new Error("Horizontal overflow in capture");
await writeFile(`${output}/captures.json`, JSON.stringify(captures, null, 2) + "\n");
console.log("20 screenshots and monitor animation video; no overflow or runtime errors.");

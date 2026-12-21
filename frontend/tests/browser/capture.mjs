import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
const output = fileURLToPath(
  new URL("../../../docs/evidence/illustration_hero/", import.meta.url),
);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args: [
    "--enable-webgl",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const scenes = [];
for (const [name, path] of [
  ["home", "/"],
  ["blog", "/blog"],
  ["article", "/blog/architecture-without-the-wait"],
]) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const chunks = new Set();
  page.on("request", (request) => {
    if (/\/chunks\/[\da-f]+\.[\da-f]+\.js/.test(request.url()))
      chunks.add(request.url());
  });
  await page.goto(base + path);
  const scene = page.locator("[data-scene-state]");
  const isScene = (await scene.count()) > 0;
  if (isScene) {
    await expect(scene).toHaveAttribute("data-scene-state", "ready");
    await expect(scene).toHaveAttribute("data-scene-draw-calls", /^[1-9]\d*$/);
  } else if (path === "/") {
    await expect(page.locator("#folio-content")).toBeVisible();
  } else if (name === "article") {
    await expect(page.locator(".experience-article-cover img")).toBeVisible();
  } else {
    await expect(page.getByRole("group", { name: "Buku jurnal" })).toBeVisible();
  }
  // Allow the short label scramble to settle before the opening capture.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${output}/${name}-opening.png` });
  if (isScene)
    await page.getByRole("button", { name: "Lihat lapisan" }).click();
  else if (name === "article") await page.locator(".experience-article-content").scrollIntoViewIfNeeded();
  else if (path === "/blog") await page.getByRole("button", { name: "Halaman berikutnya" }).click();
  else {
    const bounds = await page.locator(".illustration-hero").boundingBox();
    await page.mouse.move(
      bounds.x + bounds.width * 0.8,
      bounds.y + bounds.height * 0.3,
    );
  }
  await page.waitForTimeout(650);
  await page.screenshot({ path: `${output}/${name}-interaction.png` });
  const stats = isScene
    ? await scene.evaluate((element) => ({
        calls: Number(element.dataset.sceneDrawCalls),
        triangles: Number(element.dataset.sceneTriangles),
        canvasCount: document.querySelectorAll("canvas").length,
      }))
    : {
        calls: 0,
        triangles: 0,
        canvasCount: await page.locator("canvas").count(),
      };
  const bundles = [];
  for (const url of chunks) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not measure ${url}`);
    bundles.push({
      file: new URL(url).pathname,
      gzip: gzipSync(Buffer.from(await response.arrayBuffer())).length,
    });
  }
  scenes.push({
    path,
    visual: isScene ? "webgl" : path === "/" ? "portfolio-sheet" : name === "article" ? "article-cover" : "journal-book",
    imageBytes: 0,
    ...stats,
    deferredGzip: bundles.reduce((sum, bundle) => sum + bundle.gzip, 0),
    bundles,
  });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${output}/${name}-end.png` });
  if (!isScene) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await page.screenshot({ path: `${output}/${name}-dark.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await page.screenshot({
      path: `${output}/${name}-mobile.png`,
      fullPage: true,
    });
  }
  await context.close();
}
await writeFile(
  `${output}/scene-budgets.json`,
  JSON.stringify(scenes, null, 2) + "\n",
);
await browser.close();
console.log(
  JSON.stringify(scenes.map(({ bundles: _bundles, ...scene }) => scene)),
);

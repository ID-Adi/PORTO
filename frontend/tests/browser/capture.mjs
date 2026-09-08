import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102";
const output = fileURLToPath(
  new URL("../../../docs/evidence/monochrome_experience/", import.meta.url),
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
  await expect(scene).toHaveAttribute("data-scene-state", "ready");
  await expect(scene).toHaveAttribute("data-scene-draw-calls", /^[1-9]\d*$/);
  await page.screenshot({ path: `${output}/${name}-opening.png` });
  await page.getByRole("button", { name: "Lihat lapisan" }).click();
  await page.waitForTimeout(650);
  await page.screenshot({ path: `${output}/${name}-layers.png` });
  const stats = await scene.evaluate((element) => ({
    calls: Number(element.dataset.sceneDrawCalls),
    triangles: Number(element.dataset.sceneTriangles),
    canvasCount: document.querySelectorAll("canvas").length,
  }));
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
    ...stats,
    deferredGzip: bundles.reduce((sum, bundle) => sum + bundle.gzip, 0),
    bundles,
  });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${output}/${name}-end.png` });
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

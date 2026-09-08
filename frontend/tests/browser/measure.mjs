import { chromium } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3101";
const name = process.env.MEASURE_LABEL ?? "baseline";
const browser = await chromium.launch({
  args: [
    "--enable-webgl",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const results = [];
for (const path of ["/", "/blog", "/blog/architecture-without-the-wait"]) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 80,
    downloadThroughput: 500000,
    uploadThroughput: 125000,
  });
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    window.__metrics = { lcp: 0, cls: 0, interaction: 0 };
    new PerformanceObserver((list) =>
      list.getEntries().forEach((entry) => {
        window.__metrics.lcp = entry.startTime;
      }),
    ).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) =>
      list.getEntries().forEach((entry) => {
        if (!entry.hadRecentInput) window.__metrics.cls += entry.value;
      }),
    ).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) =>
      list.getEntries().forEach((entry) => {
        if (entry.interactionId)
          window.__metrics.interaction = Math.max(
            window.__metrics.interaction,
            entry.duration,
          );
      }),
    ).observe({ type: "event", buffered: true, durationThreshold: 16 });
  });
  await page.goto(base + path);
  await page.waitForTimeout(6500);
  const control = page.getByRole("button", { name: "Lihat lapisan" });
  if (await control.count()) await control.click();
  else await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForTimeout(500);
  const metrics = await page.evaluate(() => window.__metrics);
  const html = await (await fetch(base + path)).text();
  const scripts = [
    ...new Set(
      [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((match) => match[1]),
    ),
  ];
  let initialJsGzip = 0;
  for (const script of scripts)
    initialJsGzip += gzipSync(
      Buffer.from(await (await fetch(new URL(script, base))).arrayBuffer()),
    ).length;
  const result = { path, ...metrics, initialJsGzip };
  results.push(result);
  console.log(JSON.stringify(result));
  await page.screenshot({
    path: `/tmp/porto-${name}-${path.replaceAll("/", "_")}.png`,
  });
  await context.close();
}
await browser.close();
await writeFile(
  `/tmp/porto-${name}-metrics.json`,
  JSON.stringify(results, null, 2),
);

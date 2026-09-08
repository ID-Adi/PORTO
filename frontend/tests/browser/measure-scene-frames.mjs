import { chromium, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Diagnostic sample, not a hardware/GPU benchmark or a CI performance threshold.
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /hydrat|server rendered|didn't match/i.test(message.text())) errors.push(message.text());
  });
  await page.goto(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3102");
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
  await page.locator(".illustration-hero").evaluate(el => scrollTo({ top: el.getBoundingClientRect().top + scrollY - innerHeight * .25, behavior: "instant" }));
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const sample = await page.evaluate(async () => {
    const intervals = [];
    let previous = performance.now();
    for (let n = 0; n < 121; n++) {
      const now = await new Promise(requestAnimationFrame);
      if (n) intervals.push(now - previous);
      previous = now;
    }
    intervals.sort((a, b) => a - b);
    const started = performance.now();
    document.querySelector(".workstation-toggle").click();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { samples: intervals.length, meanFrameMs: intervals.reduce((a, b) => a + b) / intervals.length,
      p95FrameMs: intervals[Math.floor(intervals.length * .95)], pauseToSecondFrameMs: performance.now() - started,
      heroPhase: document.querySelector(".illustration-story").dataset.storyPhase,
      pauseState: getComputedStyle(document.querySelector(".illustration-hero .workstation-debug-reel")).animationPlayState,
    };
  });
  expect(errors).toEqual([]);
  expect(sample.pauseState).toBe("paused");
  const result = { ...sample, browser: "Chromium headless", cpuThrottle: 4, viewport: "390x844", runtimeAndHydrationErrors: errors };
  await writeFile(fileURLToPath(new URL("../../../docs/evidence/scene_corrections/frame-sample.json", import.meta.url)), JSON.stringify(result, null, 2) + "\n");
  console.log(result);
} finally {
  await browser.close();
}

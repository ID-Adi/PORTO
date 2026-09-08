import { expect, test } from "@playwright/test";
import { projectScreen, screenMesh, workstationPanels } from "../../src/features/experience/screen-projection";

test("screen tessellation stays below half a display pixel of the exact homography", () => {
  for (const panel of Object.values(workstationPanels)) {
    const exact = projectScreen(panel.width, panel.height, panel.corners);
    const mesh = screenMesh(panel);
    let largestError = 0;
    for (let y = 0; y <= 60; y++) for (let x = 0; x <= 60; x++) {
      const col = Math.min(5, Math.floor(x / 10)), row = Math.min(5, Math.floor(y / 10));
      const triangle = mesh[(row * 6 + col) * 2 + (x / 10 - col >= y / 10 - row ? 0 : 1)];
      const [a, b, c, d, e, f] = triangle.transform.slice(7, -1).split(" ").map(Number);
      const px = x / 60 * panel.width, py = y / 60 * panel.height;
      const [tx, ty] = exact(px, py);
      largestError = Math.max(largestError, Math.hypot(a * px + c * py + e - tx, b * px + d * py + f - ty));
    }
    // The hero's contained illustration is at most 540px in this layout.
    expect(largestError * 540 / 1254).toBeLessThan(.5);
  }
});

test("all twelve glass corners register after perspective projection and viewport resize", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "loaded");
  for (const [width, height] of [[360, 800], [390, 844], [768, 900], [1440, 1000], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const errors = await page.locator(".illustration-hero").evaluate(hero => {
      const image = hero.querySelector(".illustration-portrait img")!.getBoundingClientRect();
      const size = Math.min(image.width, image.height);
      // Independent registration marks on the original illustration's inner glass.
      const glass = {
        debug: [[495, 331], [815, 318], [815, 557], [495, 532]],
        market: [[836, 319], [1190, 292], [1190, 596], [836, 561]],
        laptop: [[1077, 523], [1220, 528], [1170, 694], [1024, 663]],
      };
      return Object.entries(glass).flatMap(([name, corners]) => {
        const panel = hero.querySelector<SVGGElement>(`[data-workstation-panel="${name}"]`)!;
        const [w, h] = name === "debug" ? [320, 220] : name === "market" ? [352, 260] : [144, 132];
        const local = [[0, 0], [w, 0], [w, h], [0, h]];
        const tiles = panel.querySelectorAll<SVGUseElement>(":scope > g > use");
        return corners.map(([x, y], index) => {
          // Use each corner triangle's actual rendered transform, rather than
          // checking only the outer SVG's scale (which missed the original bug).
          const actual = new DOMPoint(local[index][0], local[index][1]).matrixTransform(tiles[[0, 10, 70, 61][index]].getScreenCTM()!);
          const expectedX = image.x + (image.width - size) / 2 + x / 1254 * size;
          const expectedY = image.y + (image.height - size) / 2 + y / 1254 * size;
          return Math.hypot(actual.x - expectedX, actual.y - expectedY);
        });
      });
    });
    expect(errors).toHaveLength(12);
    expect(Math.max(...errors)).toBeLessThan(0.5);
  }
});

for (const theme of ["light", "dark"]) {
  test(`${theme}: hero handoff has no blank frame or reverse-scroll double exposure`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
    await page.evaluate(mode => {
      document.documentElement.classList.toggle("dark", mode === "dark");
      document.documentElement.dataset.theme = mode;
    }, theme);
    const samples = await page.evaluate(async () => {
      const hero = document.querySelector<HTMLElement>(".illustration-hero")!;
      const source = hero.querySelector(".illustration-portrait")!;
      const clone = document.querySelector(".illustration-story-artwork > img")!;
      const background = getComputedStyle(hero).background;
      const start = hero.getBoundingClientRect().top + scrollY - innerHeight * .18;
      const samples = [];
      for (const y of [Math.floor(start), Math.ceil(start) + 1, Math.floor(start), Math.ceil(start) + 1, Math.floor(start)]) {
        scrollTo({ top: y, behavior: "instant" });
        for (let frame = 0; frame < 8; frame++) {
          await new Promise(requestAnimationFrame);
          samples.push({ ink: Number(getComputedStyle(source).opacity) + Number(getComputedStyle(clone).opacity), sameBackground: getComputedStyle(hero).background === background });
        }
      }
      return samples;
    });
    for (const sample of samples) {
      expect(sample.ink).toBeGreaterThan(.995);
      expect(sample.ink).toBeLessThanOrEqual(1);
      expect(sample.sameBackground).toBe(true);
    }
  });
}

test("delayed clone decode retains the hero until replacement pixels are ready", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLImageElement.prototype.decode;
    let release: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    Object.assign(window, { releaseStoryDecode: () => release() });
    HTMLImageElement.prototype.decode = function () {
      const decoded = original.call(this);
      return this.closest(".illustration-story-artwork") ? Promise.all([decoded, gate]).then(() => {}) : decoded;
    };
  });
  await page.goto("/");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute("data-image-state", "loaded");
  await page.evaluate(() => scrollTo({ top: 250, behavior: "instant" }));
  await page.waitForTimeout(250);
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "static");
  await expect(page.locator(".illustration-portrait")).toHaveCSS("opacity", "1");
  await page.evaluate(() => (window as unknown as { releaseStoryDecode: () => void }).releaseStoryDecode());
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
});

test("the transported monitors preserve their current animation frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
  await page.waitForTimeout(1000);
  await page.evaluate(() => scrollTo({ top: 200, behavior: "instant" }));
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-phase", "transition");
  // The source is still onscreen here. Pause must depend on the story phase,
  // not wait until IntersectionObserver marks the old hero offscreen.
  await expect(page.locator(".illustration-hero .workstation-debug-reel")).toHaveCSS("animation-play-state", "paused");
  for (const [selector, property] of [[".workstation-debug-reel", "transform"], [".workstation-market-trace", "stroke-dashoffset"], [".workstation-pipeline-pulse", "transform"], [".workstation-cursor", "opacity"]]) {
    await expect.poll(() => page.evaluate(([selector, property]) => {
      const values = [".illustration-hero", ".illustration-story-artwork"].map(parent => getComputedStyle(document.querySelector(`${parent} ${selector}`)!).getPropertyValue(property));
      return values[0] === values[1];
    }, [selector, property])).toBe(true);
  }
});

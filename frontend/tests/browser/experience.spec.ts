import { test, expect } from "@playwright/test";

const routes = ["/", "/blog", "/blog/architecture-without-the-wait"];

for (const width of [360, 390, 768, 1440]) {
  for (const route of routes) {
    test(`${route} readable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(route);
      await expect(page.locator("h1")).toBeVisible();
      if (route.includes("architecture")) {
        await expect(page.locator("[data-scene-state]")).toHaveAttribute(
          "data-scene-state",
          "static",
        );
      } else {
        await expect(
          page.locator("[data-illustration-motion]"),
        ).toHaveAttribute("data-illustration-motion", "static");
        await expect(page.locator(".illustration-portrait img")).toBeVisible();
      }
      expect(await page.locator("canvas").count()).toBe(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `/tmp/porto-experience-${width}-${route.replaceAll("/", "_") || "home"}.png`,
      });
      await page.getByRole("button", { name: "Switch to dark theme" }).click();
      await expect(page.locator("html")).toHaveClass(/dark/);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `/tmp/porto-experience-dark-${width}-${route.replaceAll("/", "_")}.png`,
      });
      expect(errors).toEqual([]);
    });
  }
}

test("HTML remains readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const route of routes) {
    await page.goto(
      `${process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100"}${route}`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (!route.includes("architecture"))
      await expect(page.locator(".illustration-portrait img")).toBeVisible();
    if (route.includes("architecture"))
      await expect(
        page.getByRole("heading", { name: "A readable beginning" }),
      ).toBeVisible();
  }
  await context.close();
});

test("article data saving never requests the scene renderer", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: {
        saveData: true,
        effectiveType: "4g",
        addEventListener() {},
        removeEventListener() {},
      },
    }),
  );
  await page.goto("/blog/architecture-without-the-wait");
  await expect(page.locator("[data-scene-state]")).toHaveAttribute(
    "data-scene-state",
    "static",
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Lihat lapisan" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-scene-expanded]")).toHaveAttribute(
    "data-scene-expanded",
    "true",
  );
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.locator("[data-scene-expanded]")).toHaveAttribute(
    "data-scene-expanded",
    "false",
  );
});

test("blog search, stored category, and cached return remain usable", async ({
  page,
}) => {
  await page.goto("/blog");
  await page.getByRole("textbox", { name: "Cari artikel" }).fill("quiet");
  await expect(
    page.getByRole("heading", { name: "A quiet interface" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Architecture without the wait" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Hapus pencarian" }).click();
  await page.getByRole("tab", { name: "Learning", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Learning in public" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "Learning", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Learning", exact: true }).focus();
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("tab", { name: "Global", exact: true }),
  ).toBeFocused();
});

test("backend outage is not a missing article and cannot be cached", async ({
  page,
  request,
}) => {
  const response = await request.get("/api/public/blog/unavailable");
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await page.goto("/blog/unavailable");
  await expect(
    page.getByText("Artikel belum dapat dimuat", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Coba lagi" })).toBeVisible();
  await expect(page.getByText("Post not found")).toHaveCount(0);
  await page.goto("/blog/missing-article");
  await expect(
    page.getByText("Artikel tidak ditemukan", { exact: true }),
  ).toBeVisible();
});

test("failed cover settles to an accessible fallback", async ({ page }) => {
  await page.route("**/og-default.png", (route) =>
    route.fulfill({ status: 404, body: "Image not found" }),
  );
  await page.goto("/blog");
  await expect(
    page.locator('[data-image-state="error"]').first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Architecture without the wait" }),
  ).toBeVisible();
});

test("live scene responds to controls, resize, theme and reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/blog/architecture-without-the-wait");
  const scene = page.locator("[data-scene-state]");
  await expect(scene).toHaveAttribute("data-scene-state", "ready");
  await expect(scene).toHaveAttribute("data-scene-draw-calls", /^[1-9]\d*$/);
  await expect(scene).toHaveAttribute("data-scene-triangles", /^[1-9]\d*$/);
  expect(
    Number(await scene.getAttribute("data-scene-draw-calls")),
  ).toBeLessThanOrEqual(40);
  expect(
    Number(await scene.getAttribute("data-scene-triangles")),
  ).toBeLessThanOrEqual(20_000);
  const before = await scene.screenshot();
  await page.getByRole("button", { name: "Lihat lapisan" }).click();
  await page.waitForTimeout(700);
  const after = await scene.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: "/tmp/porto-experience-dark-home.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-scene-state", "ready");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(scene).toHaveAttribute("data-scene-state", "static");
  await expect(page.locator("canvas")).toHaveCount(0);
});

for (const failure of ["abort", "delay"] as const) {
  test(`renderer chunk ${failure} never blocks content`, async ({ page }) => {
    // Webpack uses dot-separated content hashes for async vendor/module chunks.
    let held = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      /\/_next\/static\/chunks\/[\da-f]+\.[\da-f]+\.js/,
      async (route) => {
        held++;
        if (failure === "abort") await route.abort();
        else {
          await gate;
          await route.continue();
        }
      },
    );
    await page.goto("/blog/architecture-without-the-wait", {
      waitUntil: "domcontentloaded",
    });
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[data-scene-state]")).toHaveAttribute(
      "data-scene-state",
      "static",
      { timeout: 10_000 },
    );
    release?.();
    await page.waitForTimeout(1000);
    await expect(page.locator("[data-scene-state]")).toHaveAttribute(
      "data-scene-state",
      "static",
    );
  });
}

test("an uncached category while offline shows recovery, not an empty list", async ({
  page,
  context,
}) => {
  await page.goto("/blog");
  await context.setOffline(true);
  await page.getByRole("tab", { name: "Saham & Crypto" }).click();
  await expect(
    page.getByText("Artikel belum dapat dimuat", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Belum ada laporan Saham & Crypto yang dipublikasikan."),
  ).toHaveCount(0);
});

test("server deadline bounds unavailable content", async ({ request }) => {
  const start = Date.now();
  const response = await request.get("/api/public/blog/timeout");
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(Date.now() - start).toBeLessThan(5000);
});

test("slow 3G keeps the illustration and touch navigation available", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: 100000,
    uploadThroughput: 50000,
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", {
      value: {
        effectiveType: "3g",
        addEventListener() {},
        removeEventListener() {},
      },
    }),
  );
  let rendererRequests = 0;
  page.on("request", (request) => {
    if (/\/chunks\/[\da-f]+\.[\da-f]+\.js/.test(request.url()))
      rendererRequests++;
  });
  await page.goto(
    `${process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100"}/`,
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-illustration-motion]")).toHaveAttribute(
    "data-illustration-motion",
    "static",
  );
  await page.getByRole("link", { name: "Read the journal" }).tap();
  await expect(page).toHaveURL(/\/blog$/);
  expect(rendererRequests).toBe(0);
  await context.close();
});

test("lost graphics context returns to the permanent composition", async ({
  page,
}) => {
  await page.goto("/blog/architecture-without-the-wait");
  await expect(page.locator("[data-scene-state]")).toHaveAttribute(
    "data-scene-state",
    "ready",
  );
  await page
    .locator("canvas")
    .evaluate((canvas) =>
      canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
    );
  await expect(page.locator("[data-scene-state]")).toHaveAttribute(
    "data-scene-state",
    "static",
  );
  await expect(page.locator(".sculpture-fallback")).toHaveCSS("opacity", "1");
  await expect(
    page.getByRole("heading", { name: "Architecture without the wait" }),
  ).toBeVisible();
});

test("unsupported WebGL stays useful", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    });
  });
  await page.goto("/blog/architecture-without-the-wait");
  await expect(page.locator("[data-scene-state]")).toHaveAttribute(
    "data-scene-state",
    "static",
  );
  await expect(
    page.getByRole("link", { name: "Back to articles" }),
  ).toBeVisible();
});

test("late images stop shimmering, then still appear when delivered", async ({
  page,
}) => {
  let deliver: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  await page.route("**/og-default.png", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/blog", { waitUntil: "domcontentloaded" });
  const image = page.locator(".experience-blog-featured [data-image-state]");
  await expect(image).toHaveAttribute("data-image-state", "waiting", {
    timeout: 12_000,
  });
  await expect(image.locator(".experience-shimmer")).toHaveCount(0);
  deliver?.();
  await expect(image).toHaveAttribute("data-image-state", "loaded");
});

test("article anchors, copy, preview and offline reading", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/blog/architecture-without-the-wait");
  await page.getByText("Dalam artikel ini", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Daftar isi artikel" })
    .getByRole("link", { name: "A stable middle" })
    .click();
  await expect(page).toHaveURL(/#a-stable-middle$/);
  await expect(page.locator(".experience-reading-track > div")).not.toHaveCSS(
    "transform",
    "matrix(0, 0, 0, 1, 0, 0)",
  );
  await page.locator(".blog-code-block button").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("const ready = true");
  await context.setOffline(true);
  await expect(
    page.getByRole("heading", { name: "A readable beginning" }),
  ).toBeAttached();
  await context.setOffline(false);
  await page.goto("/blog");
  await page
    .getByRole("button", {
      name: "Preview gambar: Architecture without the wait",
    })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("cached article return avoids a redundant public request", async ({
  page,
}) => {
  await page.goto("/blog/architecture-without-the-wait");
  await page.getByRole("link", { name: "Back to articles" }).click();
  await expect(
    page.getByRole("heading", { name: "Articles & notes." }),
  ).toBeVisible();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/public/blog/architecture"))
      requests.push(request.url());
  });
  await page
    .getByRole("link")
    .filter({
      has: page.getByRole("heading", { name: "Architecture without the wait" }),
    })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Architecture without the wait",
  );
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
});

test("transient failure retries once and preserves a valid empty result", async ({
  page,
}) => {
  let attempts = 0;
  await page.route(
    "**/api/public/blog?category=saham_crypto",
    async (route) => {
      attempts++;
      await route.fulfill({
        status: attempts === 1 ? 503 : 200,
        contentType: "application/json",
        body: attempts === 1 ? '{"error":"Temporary outage"}' : "[]",
      });
    },
  );
  await page.goto("/blog");
  await page.getByRole("tab", { name: "Saham & Crypto" }).click();
  await expect(
    page.getByText("Belum ada laporan Saham & Crypto yang dipublikasikan."),
  ).toBeVisible();
  expect(attempts).toBe(2);
  await expect(
    page.getByText("Artikel belum dapat dimuat", { exact: true }),
  ).toHaveCount(0);
});

test("share copies the article URL without leaving the page", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/blog");
  await page
    .getByRole("button", { name: "Bagikan: Architecture without the wait" })
    .click();
  await page.getByRole("menuitem", { name: "Salin link" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(
      `${process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100"}/blog/architecture-without-the-wait`,
    );
  await expect(page).toHaveURL(/\/blog$/);
});

test("native anchors, reverse scroll, and history restoration remain usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("[data-illustration-motion]")).toHaveAttribute(
    "data-illustration-motion",
    "active",
  );
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect
    .poll(() =>
      page
        .locator(".illustration-story")
        .evaluate((el) =>
          Number((el as HTMLElement).dataset.storyProgress),
        ),
    )
    .toBeGreaterThan(0);
  await page.screenshot({ path: "/tmp/porto-home-transition.png" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page
        .locator(".illustration-story")
        .evaluate((el) =>
          Number((el as HTMLElement).dataset.storyProgress),
        ),
    )
    .toBe(0);
  await page.goto("/blog/architecture-without-the-wait#a-stable-middle");
  await expect
    .poll(() =>
      page
        .locator("#a-stable-middle")
        .evaluate((el) => Math.abs(el.getBoundingClientRect().top)),
    )
    .toBeLessThan(150);
  await page.goto("/blog");
  const article = page.getByRole("link").filter({
    has: page.getByRole("heading", { name: "Architecture without the wait" }),
  });
  await article.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => scrollY);
  await article.click();
  await expect(page).toHaveURL(/architecture-without-the-wait$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/blog$/);
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeCloseTo(scrollBefore, -1);
  await expect(
    page.locator('.experience-image[data-image-state="loaded"]').first(),
  ).toBeVisible();
});

for (const route of ["/", "/blog"]) {
  test(`${route} uses an illustration without renderer requests or layer controls`, async ({
    page,
  }) => {
    const rendererRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/chunks\/[\da-f]+\.[\da-f]+\.js/.test(request.url()))
        rendererRequests.push(request.url());
    });
    await page.goto(route);
    await expect(page.locator(".illustration-portrait")).toHaveAttribute(
      "data-image-state",
      "loaded",
    );
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Lihat lapisan" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Reset", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".illustration-portrait img")).toHaveCSS(
      "object-fit",
      "contain",
    );
    await page.waitForTimeout(1500);
    expect(rendererRequests).toEqual([]);
  });
}

test("illustration tilt stops on pointer leave, reduced motion, mobile and offline", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const hero = page.locator(".illustration-hero");
  await expect(hero).toHaveAttribute("data-illustration-motion", "active");
  const bounds = await hero.boundingBox();
  if (!bounds) throw new Error("Illustration hero missing");
  await page.mouse.move(
    bounds.x + bounds.width * 0.85,
    bounds.y + bounds.height * 0.3,
  );
  await expect
    .poll(() =>
      hero.evaluate((el) =>
        parseFloat(
          (el as HTMLElement).style.getPropertyValue("--illustration-tilt-y"),
        ),
      ),
    )
    .toBeGreaterThan(0);
  await page.mouse.move(0, 0);
  await expect
    .poll(() =>
      hero.evaluate((el) =>
        (el as HTMLElement).style.getPropertyValue("--illustration-tilt-y"),
      ),
    )
    .toBe("0deg");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(hero).toHaveAttribute("data-illustration-motion", "static");
  await expect(page.locator(".illustration-composition")).toHaveCSS(
    "transform",
    "none",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(hero).toHaveAttribute("data-illustration-motion", "active");
  await context.setOffline(true);
  await expect(hero).toHaveAttribute("data-illustration-motion", "static");
  await expect(page.locator(".illustration-portrait")).toHaveAttribute(
    "data-image-state",
    "loaded",
  );
  await context.setOffline(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await hero.scrollIntoViewIfNeeded();
  await expect(hero).toHaveAttribute("data-illustration-motion", "static");
});

test("illustration error preserves content and a cached reload restores the image", async ({
  page,
}) => {
  const illustration = /\/_next\/image\?.*manga-halftone/;
  await page.route(illustration, (route) =>
    route.fulfill({ status: 404, body: "Missing illustration" }),
  );
  await page.goto("/blog");
  const hero = page.locator(".illustration-portrait");
  await expect(hero).toHaveAttribute("data-image-state", "error");
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "static");
  await expect(hero).toContainText("Gambar tidak tersedia");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.unroute(illustration);
  await page.reload();
  await expect(hero).toHaveAttribute("data-image-state", "loaded");
  await page.reload();
  await expect(hero).toHaveAttribute("data-image-state", "loaded");
});

test("illustration loading settles at eight seconds and accepts a late image", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/_next\/image\?.*manga-workstation/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const hero = page.locator(".illustration-portrait");
  await expect(hero).toHaveAttribute("data-image-state", "waiting", {
    timeout: 12_000,
  });
  await expect(hero.locator(".experience-shimmer")).toHaveCount(0);
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "static");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  release?.();
  await expect(hero).toHaveAttribute("data-image-state", "loaded");
  await expect(page.locator(".illustration-story")).toHaveAttribute("data-story-mode", "animated");
});

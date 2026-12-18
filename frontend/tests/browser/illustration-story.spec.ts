import { expect, test } from "@playwright/test";

test("home keeps the sheet inside the hero after anchor navigation or resize", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/#about");
  const story = page.locator(".illustration-story");
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  const sheet = page.getByRole("button", { name: "Flip portfolio sheet" });
  await expect(sheet).not.toBeInViewport();
  await expect(story.locator(".illustration-story-artwork")).toHaveCount(0);
  await page.getByRole("link", { name: "Let’s talk" }).focus();
  await expect(page.getByRole("link", { name: "Let’s talk" })).toBeFocused();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(story).toHaveAttribute("data-story-mode", "animated");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await sheet.scrollIntoViewIfNeeded();
  await expect(sheet).toBeInViewport();
});

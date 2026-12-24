import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

test("sitemap and RSS prefer updated timestamps when available", () => {
  const sitemap = readFileSync(
    new URL("src/app/sitemap.ts", root),
    "utf8",
  );
  const rss = readFileSync(new URL("src/app/api/rss/route.ts", root), "utf8");

  assert.match(
    sitemap,
    /post\.updatedAt \?\? post\.publishedAt \?\? post\.createdAt/,
  );
  assert.match(
    rss,
    /posts\[0\]\?\.updatedAt \?\? posts\[0\]\?\.publishedAt \?\? posts\[0\]\?\.createdAt/,
  );
});

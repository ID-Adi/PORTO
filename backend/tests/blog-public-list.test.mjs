import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

test("public blog list projection selects updatedAt for sitemap lastmod", () => {
  const source = readFileSync(
    new URL("../src/services/public-data.ts", import.meta.url),
    "utf8",
  );

  assert.match(
    source,
    /publishedAt:\s*blogPosts\.publishedAt,\s*\n\s*updatedAt:\s*blogPosts\.updatedAt,/,
  );
});

import { expect, test } from "@playwright/test";
import { parseIds, parseLines, readFilter, writeFilter } from "../src/lib/catalog";

test("filters survive the URL and unknown values fall back", () => {
  const filter = { q: "ui kit & ikon", category: "ui-kit", sort: "price-asc", stock: true, saved: false } as const;
  expect(readFilter(new URLSearchParams(writeFilter(filter)))).toEqual(filter);
  expect(writeFilter({ q: "", category: "", sort: "featured", stock: false, saved: false })).toBe("");
  expect(readFilter(new URLSearchParams("sort=toString&category=../x&stock=1"))).toEqual({ q: "", category: "", sort: "featured", stock: false, saved: false });
});

test("corrupt local storage never breaks the cart or wishlist", () => {
  for (const raw of [null, "", "{", "null", "5", "{\"a\":1}"]) {
    expect(parseLines(raw)).toEqual([]);
    expect(parseIds(raw)).toEqual([]);
  }
  expect(parseLines(JSON.stringify([{ variantId: 3, quantity: 900, seenPrice: "x" }, { variantId: 3, quantity: 1 }, { variantId: "4" }, null, { variantId: 5, quantity: -2, seenPrice: "1000" }])))
    .toEqual([{ variantId: 3, quantity: 100, seenPrice: null }, { variantId: 5, quantity: 1, seenPrice: "1000" }]);
  expect(parseIds("[1,1,\"2\",0,7]")).toEqual([1, 7]);
});

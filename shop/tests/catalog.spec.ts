import { test, expect } from "@playwright/test";
import { categories, products, searchProducts, priceLabel } from "../src/data/products";

test("IDs are unique and each category has at least one product", () => {
  expect(new Set(products.map(p => p.id)).size).toEqual(products.length);
  for (const category of categories.slice(1)) {
    const result = searchProducts(products, "", category, "Terpopuler");
    expect(result.length).toBeGreaterThan(0);
    expect(result.every(p => p.category === category)).toBe(true);
  }
});

test("search handles case, whitespace, formats and categories together", () => {
  expect(searchProducts(products, " FiGMa  ", "UI Kit", "Terpopuler").map(p => p.id))
    .toEqual(["forma", "line"]);
  expect(searchProducts(products, "Figma", "E-book", "Terpopuler")).toHaveLength(0);
  expect(searchProducts(products, "MONO", "Semua", "Terpopuler")[0].id).toBe("mono");
});

test("sort orders are stable and do not mutate the original collection", () => {
  const original = [...products];
  for (const [order, first] of [
    ["Terpopuler", "mono"], ["Terbaru", "line"],
    ["Harga terendah", "pixel"], ["Harga tertinggi", "launch"],
  ] as const) {
    expect(searchProducts(products, "", "Semua", order)[0].id).toBe(first);
  }
  expect(products).toEqual(original);
});

test("rupiah amounts and free products are displayed correctly", () => {
  expect(priceLabel(0)).toBe("Gratis");
  expect(priceLabel(129000 + 189000)).toBe("Rp318.000");
});

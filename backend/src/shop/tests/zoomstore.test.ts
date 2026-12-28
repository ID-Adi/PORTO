import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { checkBalance, configureSupplier, supplierOverview } from "../admin/supplier.js";
import { pollSupplier } from "../live.js";
import { ProviderError } from "../providers/contract.js";
import { ZoomStoreReader, zoomStoreUrl } from "../providers/zoomstore.js";
import { testDatabase } from "./database.js";

const { db, migrate, close } = await testDatabase();
const { providerProducts, providers } = schema;
const key = "mk_test_fixture";
const budget = { async take() {}, async block() {} };
const item = { id: "157", name: "Gemini Pro 3 Months", price: 1.4, list_price: 1.4, flash_price: null, stock: 53, in_stock: true, currency: "USDT", listed_since: "2026-05-08T03:02:27+00:00" };

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SHOP_DEMO = "false";
  process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  await migrate("./src/db/migrations");
});
after(async () => { delete process.env.ZOOMSTORE_API_KEY; await close(); });

test("documented fields map to the catalog, with GET only", async () => {
  const seen: string[] = [];
  const reader = new ZoomStoreReader(key, budget, async (url, init) => {
    seen.push(String(url));
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("X-API-Key"), key);
    if (String(url).endsWith("/balance")) return new Response('{"balance":24.50,"currency":"USDT"}');
    return Response.json({ products: [
      item, { ...item, id: "api", stock: 1_000_000 }, { ...item, id: "tutup", in_stock: false }, { ...item, id: "minus", stock: -2 }, { ...item, id: "float", price: 0.1 + 0.2 },
      { ...item, id: "gratis", price: 0 }, { ...item, id: "tanpa-harga", price: null }, { ...item, id: "mata-uang", currency: "EUR" },
    ], total: 8 });
  });
  assert.deepEqual((await reader.getProducts()).map(p => [p.id, p.price, p.stock, p.inStock]), [
    ["157", "1.4000000000", 53, true], ["api", "1.4000000000", null, true], ["tutup", "1.4000000000", 0, false], ["minus", "1.4000000000", 0, false], ["float", "0.3000000000", 53, true],
  ]);
  assert.equal(Number((await reader.getBalance()).balance), 24.5);
  seen.length = 0;
  await Promise.all([reader.getProductById("157"), reader.getProductById("api")]);
  assert.deepEqual(seen, [zoomStoreUrl + "/products"]);
  await assert.rejects(reader.getProductById("tidak-ada"), /HTTP_404/);
  assert.equal("createOrder" in reader, false);
});

test("failures never carry the key and rate limits pause the shared budget", async () => {
  let blocked = 0;
  const make = (response: () => Response) => new ZoomStoreReader(key, { ...budget, async block(ms) { blocked = ms; } }, async () => response());
  await assert.rejects(make(() => Response.json({ error: key, code: "RATE_LIMITED", retry_after_seconds: 42 }, { status: 429 })).getProducts(),
    (e: unknown) => e instanceof ProviderError && e.status === 429 && !String(e).includes(key));
  assert.equal(blocked, 60_000);
  await assert.rejects(make(() => Response.json({ error: key, code: "INVALID_KEY" }, { status: 401 })).getBalance(), /^Error: SUPPLIER_HTTP_401$/);
  await assert.rejects(make(() => Response.json({ products: [{ id: "x" }] })).getProducts(), /INVALID/);
  assert.throws(() => new ZoomStoreReader(" ", budget), /DISABLED/);
});

test("Zoom Store stays off without a key, then syncs its catalog and balance", async () => {
  const urls: string[] = [];
  const transport = (async (url: string) => { urls.push(url.replace(zoomStoreUrl, "")); return Response.json(url.endsWith("/balance") ? { balance: 10, currency: "USDT" } : { products: [item] }); }) as unknown as typeof fetch;
  assert.ok((await supplierOverview(db)).available.some(s => s.code === "zoomstore" && !s.configured && s.credential === "ZOOMSTORE_API_KEY"));
  await configureSupplier(db, "zoomstore", true);
  await assert.rejects(pollSupplier(db, "zoomstore", 1, transport), /DISABLED/);
  assert.deepEqual(urls, []);
  process.env.ZOOMSTORE_API_KEY = key;
  await db.update(providers).set({ nextSyncAt: null }).where(eq(providers.code, "zoomstore"));
  assert.equal(await pollSupplier(db, "zoomstore", 1, transport), true);
  const [saved] = await db.select().from(providerProducts);
  assert.deepEqual([saved.externalProductId, Number(saved.price), saved.currency, saved.stock, saved.inStock], ["157", 1.4, "USDT", 53, true]);
  assert.equal(Number((await checkBalance(db, "zoomstore", transport)).balance), 10);
  const overview = await supplierOverview(db);
  assert.equal(overview.suppliers.find(s => s.code === "zoomstore")!.configured, true);
  assert.ok(!JSON.stringify(overview).includes(key));
});

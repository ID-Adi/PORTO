import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { checkBalance, configureSupplier, supplierOverview } from "../admin/supplier.js";
import { billingRoutes } from "../billing/routes.js";
import { pollSupplier, verifyLive } from "../live.js";
import { ProviderError } from "../providers/contract.js";
import { supplierReader } from "../providers/index.js";
import { parseConnection, ShopBotReader } from "../providers/shopbot.js";
import { seedShop } from "../seed.js";
import { testDatabase } from "./database.js";

const { db, migrate, close } = await testDatabase();
const { providerProducts, providers, productProviders, variants } = schema;
const key = "test-fixture", base = "https://larastock.store/fixture";
const codeFor = (u: string) => "conn_" + Buffer.from(JSON.stringify({ k: key, u })).toString("base64");
const budget = { async take() {}, async block() {} };
const netflix = { id: "1", name_ar: "نتفلكس", name_en: "Netflix", desc_ar: "", desc_en: "Satu bulan", your_price: 3.5, stock: 45, is_manual: false };

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SHOP_DEMO = "true";
  process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  process.env.SHOP_MOCK_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  await migrate("./src/db/migrations");
  await seedShop(db);
  process.env.SHOP_DEMO = "false";
});
after(async () => { delete process.env.SHOPBOT_CONNECTION_CODE; await close(); });

test("connection code is pinned to the official origin and never leaks", () => {
  assert.deepEqual(parseConnection(codeFor(base + "/")), { key, baseUrl: base });
  for (const bad of ["", "conn_xx", codeFor("http://larastock.store/a"), codeFor("https://larastock.store.example.org/a"), codeFor("https://u:p@larastock.store/a"), codeFor(base + "?x=1")]) {
    assert.throws(() => parseConnection(bad), (e: unknown) => e instanceof ProviderError && e.message === "SUPPLIER_DISABLED_0");
  }
});

test("documented fields map to the catalog, with GET only", async () => {
  const seen: string[] = [];
  const reader = new ShopBotReader(codeFor(base), budget, async (url, init) => {
    seen.push(String(url));
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer " + key);
    if (String(url).endsWith("/balance")) return new Response('{"success":true,"balance":25.10,"user_id":123456789}');
    return Response.json({ success: true, products: [
      netflix,
      { _id: "65fa", name_en: " ", name_ar: "يدوي", your_price: 0.1 + 0.2, stock: "unlimited", is_manual: true },
      { id: "cgpt_a_b", name_en: "Business", your_price: 15, stock: 2, source: "chatgpt_business" },
      { id: 7, name_en: "Tanpa stok", your_price: 1e-7 },
      { id: "rusak", name_en: "Minus", your_price: -1, stock: 5 },
    ] });
  });
  const list = await reader.getProducts();
  assert.deepEqual(list.map(p => [p.id, p.name, Number(p.price), p.stock, p.inStock, p.delivery.type, p.requiresEmailActivation]), [
    ["1", "Netflix", 3.5, 45, true, "instant", false],
    ["65fa", "يدوي", 0.3, null, true, "manual", false],
    ["cgpt_a_b", "Business", 15, 2, true, "instant", true],
    ["7", "Tanpa stok", 1e-7, 0, false, "instant", false],
  ]);
  assert.equal(list[1].price, "0.3000000000");
  assert.equal(Number((await reader.getBalance()).balance), 25.1);
  seen.length = 0;
  await Promise.all([reader.getProductById("1"), reader.getProductById("65fa")]);
  assert.deepEqual(seen, [base + "/products"]);
  await assert.rejects(reader.getProductById("tidak-ada"), /HTTP_404/);
  assert.equal("createOrder" in reader, false);
});

test("failures are sanitized and rate limits pause the shared budget", async () => {
  let blocked = 0;
  const make = (response: () => Response) => new ShopBotReader(codeFor(base), { ...budget, async block(ms) { blocked = ms; } }, async () => response());
  await assert.rejects(make(() => Response.json({ error: key }, { status: 429 })).getProducts(), (e: unknown) => e instanceof ProviderError && e.status === 429 && !String(e).includes(key));
  assert.equal(blocked, 60_000);
  await assert.rejects(make(() => Response.json({ success: false, error: key })).getProducts(), /^Error: SUPPLIER_INVALID_0$/);
  await assert.rejects(make(() => Response.json({ success: true, products: [{ id: "x" }] })).getProducts(), /INVALID/);
});

test("Shop Bot syncs beside ProdSeller, refreshes at checkout and keeps its own quota", async () => {
  let price = 3.5, stock: number | "unlimited" = 45, status = 200;
  const urls: string[] = [];
  const transport = (async (url: string) => {
    urls.push(url.replace(base, ""));
    if (status !== 200) return new Response("", { status });
    return Response.json(url.endsWith("/balance") ? { success: true, balance: 25 } : { success: true, products: [{ ...netflix, your_price: price, stock }, { ...netflix, id: "2" }] });
  }) as unknown as typeof fetch;

  assert.deepEqual((await supplierOverview(db)).available.map(s => [s.code, s.configured]), [["prodseller", false], ["shopbot", false]]);
  await configureSupplier(db, "shopbot", true);
  await assert.rejects(pollSupplier(db, "shopbot", 1, transport), /DISABLED/);
  assert.deepEqual(urls, []);
  process.env.SHOPBOT_CONNECTION_CODE = codeFor(base);
  const lapse = () => db.update(providers).set({ nextSyncAt: null }).where(eq(providers.code, "shopbot"));
  await lapse();
  assert.equal(await pollSupplier(db, "prodseller", 1, transport), false);
  assert.equal(await pollSupplier(db, "shopbot", 1, transport), true);
  assert.deepEqual(urls, ["/products"]);
  const supply = async () => (await db.select().from(providerProducts).where(eq(providerProducts.name, "Netflix")).orderBy(providerProducts.externalProductId))[0];
  const first = await supply();
  assert.deepEqual([first.stock, first.currency, first.deliveryType, first.inStock], [45, "USDT", "INSTANT", true]);

  const all = await db.select().from(variants).limit(2);
  const second = (await db.select().from(providerProducts).where(eq(providerProducts.externalProductId, "2")))[0];
  await db.insert(productProviders).values([{ productVariantId: all[0].id, providerProductId: first.id, approvedCost: "3.5", isActive: true }, { productVariantId: all[1].id, providerProductId: second.id, approvedCost: "3.5", isActive: true }]);
  urls.length = 0; price = 3.6; stock = "unlimited";
  await verifyLive(db, all.map(v => v.id), transport);
  assert.deepEqual(urls, ["/products"]);
  const fresh = await supply();
  assert.deepEqual([Number(fresh.price), fresh.stock, fresh.inStock], [3.6, null, true]);

  stock = 0;
  await lapse();
  await pollSupplier(db, "shopbot", 1, transport);
  assert.equal((await supply()).inStock, false);

  assert.equal(Number((await checkBalance(db, "shopbot", transport)).balance), 25);
  const overview = await supplierOverview(db);
  const card = overview.suppliers.find(s => s.code === "shopbot")!;
  assert.deepEqual([card.configured, card.credential, card.total], [true, "SHOPBOT_CONNECTION_CODE", 2]);
  assert.ok(!JSON.stringify(overview).includes(key));
  assert.deepEqual(overview.available.map(s => s.code), ["prodseller"]);

  await db.execute(sql`update shop_provider_budget set hits = (select jsonb_agg((extract(epoch from clock_timestamp()) * 1000)::bigint) from generate_series(1, 25)) where scope = 'shopbot-v1'`);
  await assert.rejects(supplierReader(db, "shopbot", transport).getProducts(), /HTTP_429/);
});

test("the configure route accepts live suppliers only and records the actor", async () => {
  const app = billingRoutes(db, async h => h.get("x-actor") === "admin" ? { id: "admin", role: "admin", email: "admin@example.org", name: "Admin" } : null);
  const send = (code: string, who = "admin") => app.request(`/admin/shop/suppliers/${code}/configure`, { method: "POST",
    headers: { "x-actor": who, Origin: "http://localhost:3000", "Content-Type": "application/json" }, body: '{"active":false}' });
  assert.equal((await send("shopbot", "none")).status, 401);
  assert.equal((await send("demo")).status, 400);
  assert.equal((await send("shopbot")).status, 200);
  const [row] = await db.select().from(providers).where(eq(providers.code, "shopbot"));
  assert.equal(row.isActive, false);
  assert.equal((await db.select().from(schema.financialAudit)).at(-1)!.entity, "supplier:shopbot");
});

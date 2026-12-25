import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, mkdtempSync, cpSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../../db/schema/index.js";
import { testDatabase } from "./database.js";
import { evaluateAlerts, listAlerts } from "../admin/alerts.js";
import * as goods from "../admin/catalog.js";
import { exportReport, toCsv, toXlsx } from "../admin/export.js";
import { localDay, record } from "../admin/finance.js";
import { createRecurring, occurrence, postRecurring } from "../admin/recurring.js";
import { bucketOf, finance } from "../admin/report.js";
import { changeSettlement, createSettlement, receiveSettlement } from "../admin/settlement.js";
import { checkBalance, configureSupplier, resolveBalance, scheduledSync } from "../admin/supplier.js";
import { createInvoice, createQuote } from "../billing/checkout.js";
import { decideRefund, recheckRefund, refundNext, requestRefund } from "../billing/refunds.js";
import { billingRoutes } from "../billing/routes.js";
import { seedBilling } from "../billing/seed.js";
import { simulate } from "../billing/simulator.js";
import { offer } from "../checkout.js";
import { assertShopConfig, guardEffect } from "../config.js";
import { CatalogFeed, pollSupplier, refreshSupply, verifyLive } from "../live.js";
import { purchaseForOwner, resolveReview, workOnce } from "../fulfillment.js";
import { accounts, balanceOf, catchUp, post, reverse } from "../journal.js";
import { saveStaff } from "../permissions.js";
import { allocate, price } from "../pricing.js";
import { ProviderError, type DigitalProductProvider } from "../providers/contract.js";
import { demoProvider } from "../providers/demo.js";
import { Circuit } from "../providers/http.js";
import { supplierReader } from "../providers/index.js";
import { ProdSellerProvider } from "../providers/prodseller.js";
import { fetchRate, refreshRate } from "../rates.js";
import { seedShop } from "../seed.js";
import { readSettings, saveSettings } from "../settings.js";
import { mergeCart, publicCatalog, publicProduct, readCart } from "../store.js";
import { pruneSyncLogs, synchronize } from "../sync.js";

const { db, migrate: applyMigrations, close } = await testDatabase();
const { orders, payments, variants, methods, providerOrders, orderItems, deliveries, refunds, mockLedger, journals, journalLines, providerProducts, providers, productProviders, shopAlerts, exchangeRates, user } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" }, other = { id: "other", email: "other@example.org", name: "Other" };
const admin = { id: "admin", role: "admin", email: "admin@example.org", name: "Admin" }, clerk = { id: "clerk", email: "clerk@example.org", name: "Clerk" };
process.env.NODE_ENV = "test";
process.env.SHOP_DEMO = "true";
process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.SHOP_MOCK_WEBHOOK_SECRET = randomBytes(32).toString("hex");
const people: Record<string, typeof admin | typeof buyer> = { buyer, other, admin, clerk };
const app = billingRoutes(db, async h => people[h.get("x-actor") ?? ""] ?? null);
const call = (path: string, body?: object, who = "admin", method = body ? "POST" : "GET") => app.request(path, { method,
  headers: { "x-actor": who, Origin: "http://localhost:3001", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const today = localDay(new Date()), range = { from: today, to: today };
let qris = 0, demoId = 0;
const variantOf = async (slug: string) => (await db.select().from(variants).where(eq(variants.sku, "SHOP-" + slug)))[0];
async function buy(slug: string, quantity = 1, scenario: Parameters<typeof simulate>[2] | null = "SUCCESS") {
  const p = await createInvoice(db, buyer, { idempotencyKey: randomUUID(), paymentMethodId: qris, lines: [{ productVariantId: (await variantOf(slug)).id, quantity }] });
  if (scenario) await simulate(db, p, scenario, buyer.id);
  const [order] = await db.select().from(orders).where(eq(orders.id, p.orderId));
  return { p, order };
}
const orderOf = async (id: number) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const jobOf = async (orderId: number) => (await db.select({ j: providerOrders }).from(providerOrders).innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId)).where(eq(orderItems.orderId, orderId)))[0].j;
const book = (account: typeof accounts[keyof typeof accounts], where = {}) => balanceOf(db, account, { origin: "DEMO", ...where });
async function balanced() {
  const [row] = await db.select({ d: sql<string>`coalesce(sum(debit),0)::text`, c: sql<string>`coalesce(sum(credit),0)::text` }).from(journalLines);
  assert.equal(row.d, row.c);
}
// Supplier tanpa jaminan replay, seperti kontrak ProdSeller yang terdokumentasi.
const strict = (patch: Partial<DigitalProductProvider> = {}): DigitalProductProvider => ({ ...demoProvider, replaySafe: false, ...patch });

before(async () => {
  await applyMigrations("src/db/migrations");
  await db.insert(user).values([buyer, other, admin, clerk]);
  await seedShop(db);
  await seedBilling(db);
  qris = (await db.select().from(methods).where(eq(methods.code, "QRIS")))[0].id;
  demoId = (await db.select().from(providers).where(eq(providers.code, "demo")))[0].id;
});
after(close);
beforeEach(async () => {
  await db.execute(sql`truncate shop_orders, shop_mock_ledger, shop_finance_entries, shop_journals, shop_settlements, shop_supplier_balances, shop_alerts, shop_settings, shop_staff, shop_cart_items, shop_wishlist_items, shop_recurring_expenses cascade`);
  await db.update(providerProducts).set({ inStock: true, isActive: true, stock: null, price: "5" });
  await db.update(providerProducts).set({ price: "1.5" }).where(eq(providerProducts.externalProductId, "demo-lite"));
  await db.update(productProviders).set({ approvedCost: null });
  await db.update(variants).set({ overrideUntil: null });
});

test("P0-004 upgrade keeps legacy orders and posts each legacy event exactly once", async () => {
  const folder = mkdtempSync(join(tmpdir(), "shop-migrations-"));
  cpSync("src/db/migrations", folder, { recursive: true });
  const journalFile = join(folder, "meta/_journal.json");
  const full = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { idx: number }[] };
  writeFileSync(journalFile, JSON.stringify({ ...full, entries: full.entries.filter(e => e.idx < 30) }));
  const engine = new PGlite(), old = drizzle(engine, { schema });
  await migrate(old, { migrationsFolder: folder });
  await engine.exec(`
    insert into "user"(id,name,email) values ('u','U','u@example.org');
    insert into shop_providers(id,code,name,base_url,currency,is_active) values (1,'demo','Demo','mock://demo','USDT',true);
    insert into shop_provider_products(id,provider_id,external_product_id,name,price,currency,in_stock,delivery_type,external_delivery,requires_email_activation,last_sync_at) values (1,1,'demo-key','K',5,'USDT',true,'INSTANT','instant',false,now());
    insert into shop_categories(id,name,slug,is_active) values (1,'C','c',true);
    insert into shop_products(id,category_id,name,slug,is_active) values (1,1,'P','p',true),(2,1,'Q','q',false);
    insert into shop_product_variants(id,product_id,name,sku,pricing_type,selling_price) values (1,1,'V','V','FIXED',99000);
    insert into shop_product_providers(id,product_variant_id,provider_product_id) values (1,1,1);
    insert into shop_orders(id,invoice_number,customer_id,customer_email,status,payment_status,checkout_key,subtotal,discount,grand_total,expired_at,paid_at,completed_at) values (1,'PW-OLD','u','u@example.org','COMPLETED','PAID','k',99000,9000,90000,now(),now(),now());
    insert into shop_order_items(id,order_id,product_variant_id,sku,product_name,variant_name,quantity,unit_price,subtotal,estimated_cost,actual_cost,status) values (1,1,1,'V','P','V',1,99000,99000,82500,82500,'DELIVERED');
    insert into shop_payments(id,order_id,payment_gateway,amount,fee,total_amount,status,accepted,paid_at) values (1,1,'mock',90000,1500,90000,'PAID',true,now());
    insert into shop_provider_orders(id,order_item_id,product_provider_id,provider_id,product_variant_id,provider_product_id,external_product_id,external_order_id,idempotency_key,quantity,unit_cost,delivery_type,amount,currency,exchange_rate,status,delivered_at) values (1,1,1,1,1,1,'demo-key','X','ik',1,5,'INSTANT',5,'USDT',16500,'DELIVERED',now());
    insert into shop_order_deliveries(provider_order_id,unit_index,delivery_type,payload_encrypted,status,delivered_at) values (1,0,'INSTANT','v1','DELIVERED',now());
    insert into shop_finance_entries(id,kind,category,note,amount,usdt,provider_id,occurred_at,actor,idempotency_key) values (1,'TOPUP','Top up','old',165000,10,1,now(),'u','e1'),(2,'EXPENSE','Server','old',5000,0,null,now(),'u','e2');
    insert into shop_finance_entries(id,kind,category,note,amount,occurred_at,actor,idempotency_key,reversal_of) values (3,'EXPENSE','Server','salah',5000,now(),'u','e3',2);`);
  await migrate(old, { migrationsFolder: "src/db/migrations" });
  const [published, draft] = await old.select().from(schema.shopProducts).orderBy(schema.shopProducts.id);
  assert.ok(published.publishedAt);
  assert.equal(draft.publishedAt, null);
  assert.deepEqual((await catchUp(old, "DEMO")).failures, []);
  const first = await old.select().from(journals);
  assert.deepEqual(await catchUp(old, "DEMO"), { posted: 0, failures: [] });
  assert.equal((await old.select().from(journals)).length, first.length);
  const report = await finance(old, range);
  assert.deepEqual([report.total.sales, report.total.cost, report.total.merchantFees, report.total.expenses, report.total.profit], ["90000", "82500", "1500", "0", "6000"]);
  assert.equal(report.accounts[0].balance, "5");
  assert.equal(report.position.receivable, "88500");
  await engine.close();
});

test("P0-005 unsafe environment combinations are refused without printing values", () => {
  const good = { NODE_ENV: "development", SHOP_DEMO: "true", SHOP_ENCRYPTION_KEY: "a".repeat(64), SHOP_MOCK_WEBHOOK_SECRET: "s".repeat(32) };
  assert.equal(assertShopConfig(good).demo, true);
  assert.equal(assertShopConfig({ NODE_ENV: "production" }).demo, false);
  assert.throws(() => assertShopConfig({ ...good, NODE_ENV: "production" }), /SHOP_DEMO_IN_PRODUCTION/);
  assert.throws(() => assertShopConfig({ SHOP_DEMO: "true" }), /SHOP_DEMO_IN_PRODUCTION/);
  for (const flag of ["PURCHASE", "PAYMENT", "REFUND"]) assert.throws(() => assertShopConfig({ ...good, ["SHOP_ALLOW_" + flag]: "true" }), /NOT_SUPPORTED/);
  assert.throws(() => assertShopConfig({ ...good, SHOP_ENCRYPTION_KEY: "private-value" }), e => e instanceof Error && !e.message.includes("private-value"));
  assert.throws(() => assertShopConfig({ ...good, SHOP_SYNC_INTERVAL_MINUTES: "0" }), /SHOP_CONFIG_INVALID/);
  guardEffect("purchase", "DEMO", "mock");
  assert.throws(() => guardEffect("purchase", "DEMO", "live"), /EFFECT_BLOCKED/);
  assert.throws(() => guardEffect("refund", "LIVE", "mock"), /EFFECT_BLOCKED/);
});

test("P0-005 a job from another origin never reaches the supplier", async () => {
  const { order } = await buy("mono");
  await db.update(orders).set({ origin: "LIVE" }).where(eq(orders.id, order.id));
  let calls = 0;
  await workOnce(db, strict({ createOrder: async () => { calls++; throw Error("x"); } }));
  assert.equal(calls, 0);
  assert.equal((await jobOf(order.id)).lastError, "SUPPLIER_MODE_0");
});

test("P1-003 reads retry with backoff, writes never do, and the circuit opens", async () => {
  const budget = { take: async () => {}, block: async () => {} }, waits: number[] = [];
  let calls = 0;
  const failing: typeof fetch = async () => { calls++; return new Response("{}", { status: 503 }); };
  const circuit = new Circuit(5, 60_000, () => 1000);
  const api = new ProdSellerProvider("k", budget, failing, { retries: 2, circuit, pause: async ms => { waits.push(ms); } });
  await assert.rejects(api.getBalance(), /HTTP_503/);
  assert.equal(calls, 3);
  assert.ok(waits[0] >= 200 && waits[0] <= 600 && waits[1] >= 400 && waits[1] <= 1200);
  const purchase = { productId: "a", quantity: 1, idempotencyKey: "k1", requiresEmailActivation: false, emails: [] };
  await assert.rejects(api.createOrder(purchase), /HTTP_503/);
  assert.equal(calls, 4);
  await assert.rejects(api.getProducts(), /CIRCUIT/);
  assert.equal(calls, 5);
  await assert.rejects(api.createOrder(purchase), /CIRCUIT/);
  assert.equal(calls, 5);
  assert.equal(new ProviderError("CIRCUIT").ambiguous, false);
});

test("P2-003 import is idempotent, fails per row and never overwrites custom data", async () => {
  const [supply] = await db.insert(providerProducts).values(["imp-1", "imp-2"].map(id => ({ providerId: demoId, externalProductId: id, name: "Impor " + id, price: "2", currency: "USDT", inStock: true, stock: 5,
    deliveryType: "INSTANT" as const, externalDelivery: "instant", requiresEmailActivation: false, lastSyncAt: new Date(), isActive: true }))).returning();
  const row = { providerProductId: supply.id, target: { type: "NEW", name: "Aset impor", category: { name: "Kategori Baru" } }, variant: { name: "Personal" }, rule: { pricingType: "PERCENTAGE", markupValue: "20", sellingPrice: null }, publish: true };
  const body = { rows: [row, { ...row, providerProductId: 999999 }] };
  const preview = await (await call("/admin/shop/import/preview", body)).json() as { unitPrice: string; unitCost: string; error?: string }[];
  assert.deepEqual([preview[0].unitCost, preview[0].unitPrice, preview[1].error], ["33000", "39600", "NOT_FOUND"]);
  const send = async () => await (await call("/admin/shop/import", body)).json() as { status: string; productId: number; variantId: number; error?: string }[];
  const first = await send();
  assert.deepEqual(first.map(r => r.status), ["CREATED", "FAILED"]);
  // Pratinjau, simulator, katalog dan checkout menghasilkan harga yang sama.
  assert.equal((await offer(db, first[0].variantId, 1)).unitPrice, preview[0].unitPrice);
  await goods.updateProduct(db, admin.id, first[0].productId, { name: "Nama kustom" });
  const second = await send();
  assert.deepEqual([second[0].status, second[0].variantId], ["EXISTS", first[0].variantId]);
  await synchronize(db, "demo", { getProducts: async () => [...await demoProvider.getProducts(), { id: "imp-1", name: "Nama supplier", price: "2.1", delivery: { type: "instant" }, requiresEmailActivation: false, inStock: true, stock: 0 }, { id: "imp-2", name: "Lain", price: "2", delivery: { type: "instant" }, requiresEmailActivation: false, inStock: true }] });
  const detail = await goods.productDetail(db, first[0].productId);
  assert.deepEqual([detail.name, detail.state], ["Nama kustom", "OUT_OF_STOCK"]);
  assert.equal((await goods.supplyDetail(db, supply.id)).history[0].price, "2.1000000000");
  assert.equal((await db.select().from(productProviders).where(eq(productProviders.providerProductId, supply.id))).length, 1);
});

test("P2-002/004/005 catalog filters, product states and safe category archive", async () => {
  const page = await goods.supplyList(db, { q: "demo", stock: "unknown", activation: "email", supplier: "demo" });
  assert.deepEqual(page.rows.map(r => [r.externalId, r.stock, r.inStock]), [["demo-email", null, true]]);
  const category = await goods.saveCategory(db, admin.id, null, { name: "Uji Kategori" });
  await assert.rejects(goods.saveCategory(db, admin.id, null, { name: "Uji Kategori" }), /SLUG_USED/);
  const product = await goods.createProduct(db, admin.id, { name: "Produk uji", categoryId: category.id });
  const state = async () => (await goods.productDetail(db, product.id)).state;
  assert.equal(await state(), "DRAFT");
  await assert.rejects(goods.changeProductState(db, admin.id, product.id, "PUBLISH"), /NOT_SELLABLE/);
  const [supply] = await db.select().from(providerProducts).where(eq(providerProducts.externalProductId, "demo-key"));
  const variant = await goods.createVariant(db, admin.id, product.id, { name: "V", sku: "UJI-1", providerProductId: supply.id, rule: { pricingType: "FIXED", markupValue: "0", sellingPrice: "100000" } });
  await goods.changeProductState(db, admin.id, product.id, "PUBLISH");
  assert.equal(await state(), "PUBLISHED");
  assert.equal((await publicProduct(db, "produk-uji")).variants[0].id, variant.id);
  const stock = async () => (await goods.productList(db, { q: "Produk uji" })).rows[0].stock;
  const [source] = await db.select().from(providers).where(eq(providers.id, supply.providerId));
  assert.equal((await goods.productList(db, { q: "Produk uji" })).rows[0].suppliers, source.name);
  const refill = (value: number | null, inStock = true) => db.update(providerProducts).set({ stock: value, inStock }).where(eq(providerProducts.id, supply.id));
  await refill(7);
  assert.equal(await stock(), 7);
  // Varian kedua dari sumber yang sama tidak menggandakan stok.
  await goods.createVariant(db, admin.id, product.id, { name: "V2", sku: "UJI-2", providerProductId: supply.id, rule: { pricingType: "FIXED", markupValue: "0", sellingPrice: "100000" } });
  assert.equal(await stock(), 7);
  assert.equal((await publicProduct(db, "produk-uji")).stock, 7);
  await refill(null);
  assert.equal(await stock(), null);
  await refill(5, false);
  assert.equal(await stock(), 0);
  await refill(supply.stock, supply.inStock);
  await assert.rejects(goods.archiveCategory(db, admin.id, category.id), /CATEGORY_USED/);
  await goods.saveCategory(db, admin.id, category.id, { isActive: false });
  await assert.rejects(publicProduct(db, "produk-uji"), /NOT_FOUND/);
  await goods.changeProductState(db, admin.id, product.id, "UNPUBLISH");
  assert.equal(await state(), "INACTIVE");
  await goods.changeProductState(db, admin.id, product.id, "ARCHIVE");
  assert.equal(await state(), "ARCHIVED");
  await goods.archiveCategory(db, admin.id, category.id);
});

test("P2-004 bulk state change reports each product and keeps the good ones", async () => {
  const { productId } = await variantOf("forma");
  const [{ categoryId }] = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, productId));
  const empty = await goods.createProduct(db, admin.id, { name: "Tanpa varian", categoryId });
  const send = (action: string, ids: number[], who?: string) => call("/admin/shop/products/state", { action, ids }, who);
  const change = async (action: string, ids: number[]) => await (await send(action, ids)).json();
  const states = async () => [(await goods.productDetail(db, productId)).state, (await goods.productDetail(db, empty.id)).state];
  assert.deepEqual(await change("UNPUBLISH", [productId, empty.id]), [{ id: productId, error: null }, { id: empty.id, error: null }]);
  assert.deepEqual(await states(), ["INACTIVE", "DRAFT"]);
  assert.deepEqual(await change("PUBLISH", [empty.id, 999999, productId]), [{ id: empty.id, error: "NOT_SELLABLE" }, { id: 999999, error: "NOT_FOUND" }, { id: productId, error: null }]);
  assert.deepEqual(await states(), ["PUBLISHED", "DRAFT"]);
  await change("ARCHIVE", [empty.id]);
  assert.deepEqual(await change("RESTORE", [productId, empty.id]), [{ id: productId, error: "INVALID_STATE" }, { id: empty.id, error: null }]);
  assert.deepEqual(await states(), ["PUBLISHED", "DRAFT"]);
  for (const ids of [[], [productId, productId], Array.from({ length: 101 }, (_, i) => i + 1)]) assert.equal((await send("PUBLISH", ids)).status, 400);
  assert.equal((await send("PUBLISH", [productId], "nobody")).status, 401);
  await change("ARCHIVE", [empty.id]);
});

test("P2-004 a draft shows its price to staff but still cannot be bought", async () => {
  const variant = await variantOf("forma");
  await goods.changeProductState(db, "admin", variant.productId, "UNPUBLISH");
  const detail = await goods.productDetail(db, variant.productId);
  assert.equal(detail.variants.find(v => v.id === variant.id)?.selling?.unitPrice, "189000");
  await assert.rejects(offer(db, variant.id, 1), /UNAVAILABLE/);
  await goods.changeProductState(db, "admin", variant.productId, "PUBLISH");
});
test("P2-006/007 partial catalog is rejected, two schedulers run one sync, stale results lose", async () => {
  const products = (await demoProvider.getProducts());
  const many = [...products, ...["x1", "x2", "x3"].map(id => ({ ...products[0], id }))];
  await synchronize(db, "demo", { getProducts: async () => many });
  await assert.rejects(synchronize(db, "demo", { getProducts: async () => many.slice(0, 2) }), /HTTP_206/);
  let release = () => {};
  const slow = synchronize(db, "demo", { getProducts: () => new Promise(r => { release = () => r(many.map(p => ({ ...p, price: "1" }))); }) });
  await new Promise(r => setTimeout(r, 20));
  await synchronize(db, "demo", { getProducts: async () => many });
  release();
  await assert.rejects(slow, /INVALID/);
  assert.equal((await db.select().from(providerProducts).where(eq(providerProducts.externalProductId, "x1")))[0].price, "5.0000000000");
  await db.update(providers).set({ nextSyncAt: null });
  let runs = 0;
  const go = () => scheduledSync(db, "demo", 60, async () => { runs++; });
  assert.deepEqual((await Promise.all([go(), go()])).sort(), [false, true]);
  assert.equal(await go(), false);
  assert.equal(runs, 1);
});

test("live price and stock: polling, detail quantities, checkout verification and the change feed", async t => {
  const key = process.env.PRODSELLER_API_KEY;
  process.env.SHOP_DEMO = "false";
  process.env.PRODSELLER_API_KEY = "test-fixture";
  t.after(async () => {
    process.env.SHOP_DEMO = "true";
    if (key === undefined) delete process.env.PRODSELLER_API_KEY; else process.env.PRODSELLER_API_KEY = key;
    await db.delete(schema.priceHistory).where(sql`provider_product_id in (select p.id from shop_provider_products p join shop_providers s on s.id = p.provider_id where s.code = 'prodseller')`);
    await db.execute(sql`delete from shop_product_providers where provider_product_id in (select p.id from shop_provider_products p join shop_providers s on s.id = p.provider_id where s.code = 'prodseller')`);
    await db.execute(sql`update shop_providers set is_active = false where code = 'prodseller'`);
  });
  let price = 5, inStock = true, stock: number | null = 7, status = 200;
  const calls: string[] = [];
  const item = (id: string) => ({ id, name: id, price, delivery: { type: "instant" }, requiresEmailActivation: false });
  const transport = (async (url: string) => {
    calls.push(url.replace("https://prodseller.com/v1", ""));
    if (status !== 200) return new Response("", { status });
    return Response.json(url.endsWith("/products") ? { products: [{ ...item("live-1"), inStock }, { ...item("live-2"), inStock }] } : { ...item(url.split("/").at(-1)!), stock });
  }) as unknown as typeof fetch;
  await configureSupplier(db, "prodseller", true);
  const lapse = () => db.update(providers).set({ nextSyncAt: null }).where(eq(providers.code, "prodseller"));
  const supply = async () => (await db.select().from(providerProducts).where(eq(providerProducts.externalProductId, "live-1")))[0];
  assert.equal(await pollSupplier(db, "prodseller", 1, transport), true);
  assert.equal(await pollSupplier(db, "prodseller", 1, transport), false);
  assert.deepEqual(calls, ["/products", "/products/live-1", "/products/live-2"]);

  const v = await variantOf("mono"), first = await supply();
  const [link] = await db.insert(productProviders).values({ productVariantId: v.id, providerProductId: first.id, approvedCost: "5", isActive: true }).returning();
  let events = 0;
  const feed = new CatalogFeed(db, 60_000), stop = feed.subscribe(() => { events++; });
  while (Reflect.get(feed, "state") === undefined) await new Promise(r => setTimeout(r, 5));
  await feed.check();
  assert.equal(events, 0);

  // Produk yang dijual dicek lebih dulu, lalu sisanya. Daftar berikutnya tidak menghapus angka stoknya.
  calls.length = 0;
  stock = 9;
  await lapse();
  await pollSupplier(db, "prodseller", 1, transport);
  assert.deepEqual(calls, ["/products", "/products/live-1", "/products/live-2"]);
  assert.equal((await supply()).stock, 9);
  assert.equal((await publicProduct(db, "mono")).stock, 9);
  await feed.check();
  assert.equal(events, 1);
  await synchronize(db, "prodseller", { getProducts: async () => [{ ...item("live-1"), price: "5", inStock: true }, { ...item("live-2"), price: "5", inStock: true }] });
  assert.equal((await supply()).stock, 9);

  // Kenaikan harga wajar tercatat dan diikuti. Stok nol langsung menutup penjualan.
  price = 5.5; stock = 0;
  await refreshSupply(db, first, supplierReader(db, "prodseller", transport));
  assert.deepEqual([(await supply()).price, (await supply()).inStock], ["5.5000000000", false]);
  assert.equal((await db.select().from(productProviders).where(eq(productProviders.id, link.id)))[0].approvedCost, "5.5000000000");
  await assert.rejects(offer(db, v.id, 1), /UNAVAILABLE/);
  await feed.check();
  await feed.check();
  assert.equal(events, 2);
  stop();
  assert.equal(feed.size, 0);

  // Checkout: hasil yang baru saja dibaca dipakai ulang, gangguan singkat ditoleransi, data tua ditolak.
  calls.length = 0;
  await verifyLive(db, [v.id], transport);
  assert.deepEqual(calls, []);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 20_000 });
  status = 500;
  await verifyLive(db, [v.id], transport);
  assert.equal(calls.length, 1);
  t.mock.timers.setTime(Date.now() + 200_000);
  await assert.rejects(verifyLive(db, [v.id], transport), /UNAVAILABLE/);
  status = 200; stock = 3;
  await verifyLive(db, [v.id], transport);
  assert.equal((await supply()).stock, 3);
  status = 404;
  await refreshSupply(db, first, supplierReader(db, "prodseller", transport));
  assert.equal((await supply()).inStock, false);
  t.mock.timers.reset();

  const old = { providerId: first.providerId, status: "SUCCESS" as const, trigger: "SCHEDULE", startedAt: new Date(Date.now() - 2 * 86400000) };
  const [quiet, notable] = await db.insert(schema.syncLogs).values([old, { ...old, priceChanges: 1 }]).returning();
  await pruneSyncLogs(db);
  const left = (await db.select().from(schema.syncLogs)).map(l => l.id);
  assert.ok(!left.includes(quiet.id) && left.includes(notable.id));
});

test("the public stream opens without a session and releases its listener", async () => {
  const abort = new AbortController();
  const response = await app.request("/shop/catalog/stream", { signal: abort.signal });
  assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
  const reader = response.body!.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: ready/);
  await reader.cancel();
  abort.abort();
});

test("P3-001 strategies match the reference figures", () => {
  const rule = (pricingType: "PERCENTAGE" | "TARGET_MARGIN" | "NOMINAL" | "FIXED", markupValue: string, sellingPrice: string | null = null) => ({ pricingType, markupValue, sellingPrice });
  const markup = price(rule("PERCENTAGE", "20"), "5", "16500");
  assert.deepEqual([markup.unitCost, markup.unitPrice, markup.grossMargin, markup.markup], ["82500", "99000", "16.6667", "20.0000"]);
  assert.equal(price(rule("TARGET_MARGIN", "20"), "5", "16500").unitPrice, "103125");
  const rounded = price(rule("TARGET_MARGIN", "20"), "5", "16500", { roundingStep: 1000, feeFlat: "1500", feePercentage: "1.5", discount: "10000", otherCost: "500" });
  assert.equal(rounded.unitPrice, "118000");
  assert.ok(Number(rounded.netMargin) >= 20);
  const even = price(rule("FIXED", "0", rounded.breakEven), "5", "16500", { feeFlat: "1500", feePercentage: "1.5", discount: "10000", otherCost: "500" });
  assert.ok(BigInt(even.netProfit) >= 0n && BigInt(even.netProfit) < 1000n);
  assert.ok(BigInt(price(rule("FIXED", "0", "50000"), "5", "16500").netProfit) < 0n);
  assert.throws(() => price(rule("TARGET_MARGIN", "99"), "5", "16500", { feePercentage: "1" }), /TARGET_IMPOSSIBLE/);
  assert.equal(price(rule("PERCENTAGE", "20"), "0", "16500").markup, null);
  assert.equal(price(rule("PERCENTAGE", "0"), "0.0000000001", "16500").unitPrice, "1");
  assert.deepEqual(allocate("100", ["1", "1", "1"]), ["34", "33", "33"]);
  assert.throws(() => allocate("1", ["0"]), /ALLOCATION_BASIS/);
});

test("P3-003/004 rates expire, limits follow product over category over global, override is audited", async () => {
  const v = await variantOf("mono");
  const save = async (settings: object) => { const now = await readSettings(db); return saveSettings(db, admin.id, { version: now.version, settings: { ...now.settings, ...settings } }); };
  await save({ minimumMargin: "50" });
  await assert.rejects(offer(db, v.id, 1), /MARGIN_BLOCKED/);
  await db.update(schema.shopProducts).set({ minimumMargin: "10" }).where(eq(schema.shopProducts.id, v.productId));
  assert.equal((await offer(db, v.id, 1)).unitPrice, "129000");
  await db.update(schema.shopProducts).set({ minimumMargin: null }).where(eq(schema.shopProducts.id, v.productId));
  await call(`/admin/shop/variants/${v.id}/override`, { hours: 1, reason: "Promo terbatas" });
  assert.equal((await offer(db, v.id, 1)).override, true);
  await db.update(variants).set({ overrideUntil: null });
  await assert.rejects(saveSettings(db, admin.id, { version: 0, settings: {} }), /VERSION_CONFLICT/);
  await save({ minimumMargin: "0" });
  await db.insert(exchangeRates).values({ baseCurrency: "USDT", targetCurrency: "IDR", source: "admin", rate: "99999", effectiveAt: new Date(Date.now() + 86400000) });
  assert.equal((await offer(db, v.id, 1)).rate, "16500.0000000000");
  await db.delete(exchangeRates).where(eq(exchangeRates.rate, "99999"));
  const [fx] = await db.select().from(exchangeRates).orderBy(desc(exchangeRates.id)).limit(1);
  await db.update(exchangeRates).set({ effectiveAt: new Date(Date.now() - 200 * 3600000) }).where(eq(exchangeRates.id, fx.id));
  await assert.rejects(offer(db, v.id, 1), /RATE_STALE/);
  assert.equal((await publicCatalog(db, {})).total, 0);
  await db.update(exchangeRates).set({ effectiveAt: new Date() }).where(eq(exchangeRates.id, fx.id));
  await db.update(productProviders).set({ approvedCost: "3" }).where(eq(productProviders.productVariantId, v.id));
  await assert.rejects(offer(db, v.id, 1), /COST_REVIEW/);
});

test("P3-003 automatic rate stores fresh values, falls back, holds jumps and can be switched off", async () => {
  const now = Math.floor(Date.now() / 1000), json = (body: unknown, status = 200) => Response.json(body, { status });
  const market = (sell: string | null, idr: number | null, at = now) => (async (url: string) => url.includes("indodax")
    ? json({ ticker: { sell, server_time: at } }, sell ? 200 : 503) : json({ tether: { idr, last_updated_at: now } }, idr ? 200 : 429)) as unknown as typeof fetch;
  const later = (minutes: number) => db.update(schema.heartbeats).set({ at: new Date(Date.now() - minutes * 60000) }).where(eq(schema.heartbeats.name, "rate"));
  const latest = async () => (await db.select().from(exchangeRates).orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id)).limit(1))[0];
  const kinds = async () => (await listAlerts(db)).map(a => a.kind);
  const before = await latest();

  assert.deepEqual(await fetchRate(market("16.6", 16600)), { source: "coingecko", rate: "16600" });
  assert.deepEqual(await fetchRate(market("16700", 16600, now - 7200)), { source: "coingecko", rate: "16600" });
  assert.equal(await refreshRate(db, market("16700", 1)), "OK");
  assert.deepEqual([(await latest()).source, (await latest()).rate], ["indodax", "16700.0000000000"]);
  assert.equal(await refreshRate(db, market("16800", 1)), "WAIT");
  await later(60);
  assert.equal(await refreshRate(db, market(null, 16650.5)), "OK");
  assert.equal((await latest()).source, "coingecko");
  await later(60);
  assert.equal(await refreshRate(db, market("18000", 1)), "HELD");
  assert.equal((await latest()).rate, "16650.5000000000");
  assert.ok((await kinds()).includes("RATE_JUMP"));
  await call("/admin/shop/rates", { rate: "17900" });
  await later(5);
  assert.equal(await refreshRate(db, market("18000", 1)), "OK");
  assert.ok(!(await kinds()).includes("RATE_JUMP"));
  await later(60);
  assert.equal(await refreshRate(db, market(null, null)), "SOURCE_FAILED");
  assert.equal((await latest()).rate, "18000.0000000000");
  assert.ok((await kinds()).includes("RATE_SOURCE"));
  const saved = await readSettings(db);
  await saveSettings(db, admin.id, { version: saved.version, settings: { ...saved.settings, autoRate: false } });
  await later(60);
  assert.equal(await refreshRate(db, market("18100", 1)), "OFF");

  const off = await readSettings(db);
  await saveSettings(db, admin.id, { version: off.version, settings: saved.settings });
  await db.delete(exchangeRates).where(sql`${exchangeRates.id} > ${before.id}`);
  await db.delete(schema.heartbeats).where(eq(schema.heartbeats.name, "rate"));
  await evaluateAlerts(db);
});

test("P3-005/P5-004 quote binds the bill, expires, and snapshots allocate exactly", async () => {
  const lines = [{ productVariantId: (await variantOf("mono")).id, quantity: 3 }, { productVariantId: (await variantOf("folio")).id, quantity: 1 }];
  const data = { paymentMethodId: qris, voucherCode: "PAWA10", lines };
  const quote = await createQuote(db, buyer, data);
  await assert.rejects(createInvoice(db, other, { ...data, quoteId: quote.quoteId, idempotencyKey: randomUUID() }), /QUOTE_INVALID/);
  await assert.rejects(createInvoice(db, buyer, { ...data, lines: [lines[0]], quoteId: quote.quoteId, idempotencyKey: randomUUID() }), /QUOTE_INVALID/);
  const key = randomUUID();
  const [a, b] = await Promise.all([1, 2].map(() => createInvoice(db, buyer, { ...data, quoteId: quote.quoteId, idempotencyKey: key })));
  assert.equal(a.id, b.id);
  await assert.rejects(createInvoice(db, buyer, { ...data, quoteId: quote.quoteId, idempotencyKey: randomUUID() }), /QUOTE_INVALID/);
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, a.orderId)).orderBy(orderItems.id);
  assert.equal(items.reduce((n, i) => n + BigInt(i.discountShare), 0n), 10000n);
  const snap = items[0].pricingSnapshot!;
  await db.update(providerProducts).set({ price: "4" });
  assert.equal(price({ pricingType: snap.pricingType as "FIXED", markupValue: String(snap.markupValue), sellingPrice: String(snap.sellingPrice) }, String(snap.supplierPrice), String(snap.rate)).unitCost, "82500");
  const late = await createQuote(db, buyer, data);
  await db.update(schema.quotes).set({ expiresAt: new Date(0) }).where(eq(schema.quotes.id, late.quoteId));
  await assert.rejects(createInvoice(db, buyer, { ...data, quoteId: late.quoteId, idempotencyKey: randomUUID() }), /QUOTE_EXPIRED/);
});

test("P4 public responses carry no internal fields and work without a session", async () => {
  const get = (path: string) => app.request(path);
  const list = await get("/shop/catalog/products?limit=4&sort=price-asc");
  assert.equal(list.status, 200);
  const body = await list.json() as { rows: { price: string; slug: string }[]; next: number; total: number };
  assert.equal(body.rows.length, 4);
  assert.ok(body.rows.every((r, i) => !i || BigInt(r.price) >= BigInt(body.rows[i - 1].price)));
  assert.equal(body.next, 4);
  const detail = await (await get("/shop/catalog/products/mono")).text();
  assert.doesNotMatch(JSON.stringify(body) + detail, /cost|margin|supplier|provider|rate|profit|markup|external|sku/i);
  assert.equal((await get("/shop/catalog/products/none")).status, 404);
  assert.equal((await get("/shop/cart")).status, 401);
  await db.update(providerProducts).set({ inStock: false });
  const sold = await (await get("/shop/catalog/products/mono")).json() as { available: boolean; variants: { maxQuantity: number }[] };
  assert.deepEqual([sold.available, sold.variants[0].maxQuantity], [false, 0]);
  assert.equal((await (await get("/shop/catalog/products?stock=available")).json() as { total: number }).total, 0);
});

test("P4-003/004 cart and wishlist merge idempotently, stay private and flag changes", async () => {
  const mono = await variantOf("mono"), folio = await variantOf("folio");
  const guest = { lines: [{ variantId: mono.id, quantity: 2, seenPrice: "129000" }, { variantId: 999999, quantity: 1 }] };
  await mergeCart(db, buyer.id, guest);
  const twice = await mergeCart(db, buyer.id, guest);
  assert.deepEqual(twice.rows.map(r => [r.variantId, r.quantity]), [[mono.id, 2]]);
  assert.equal(twice.ready, true);
  assert.equal((await readCart(db, other.id)).rows.length, 0);
  await db.update(variants).set({ sellingPrice: "139000" }).where(eq(variants.id, mono.id));
  const changed = await readCart(db, buyer.id);
  assert.deepEqual([changed.rows[0].status, changed.rows[0].price, changed.ready], ["PRICE_CHANGED", "139000", false]);
  await db.update(variants).set({ sellingPrice: "129000" }).where(eq(variants.id, mono.id));
  await db.update(providerProducts).set({ stock: 1 });
  assert.equal((await readCart(db, buyer.id)).rows[0].status, "LIMITED");
  await db.update(providerProducts).set({ stock: null });
  await db.update(variants).set({ isActive: false }).where(eq(variants.id, mono.id));
  assert.equal((await readCart(db, buyer.id)).rows[0].status, "UNAVAILABLE");
  await db.update(variants).set({ isActive: true }).where(eq(variants.id, mono.id));
  const wish = (who: string) => call("/shop/wishlist", { productIds: [mono.productId, folio.productId] }, who);
  await wish("buyer");
  assert.equal((await (await wish("buyer")).json() as unknown[]).length, 2);
  assert.deepEqual(await (await call("/shop/wishlist", undefined, "other")).json(), []);
});

test("P6-003 timeout, invalid body and crash after intent stop at review without a second purchase", async () => {
  for (const failure of [() => { throw new ProviderError("NETWORK"); }, () => { throw new ProviderError("HTTP", 502); }, async () => ({}) as never]) {
    const { order } = await buy("mono");
    let calls = 0;
    const api = strict({ createOrder: async () => { calls++; return failure(); } });
    await workOnce(db, api);
    await db.update(providerOrders).set({ nextRetryAt: new Date(0) });
    await workOnce(db, api);
    assert.equal(calls, 1);
    assert.equal((await jobOf(order.id)).lastError, "PURCHASE_UNCERTAIN");
    assert.deepEqual([(await orderOf(order.id)).status, (await orderOf(order.id)).paymentStatus], ["MANUAL_REVIEW", "PAID"]);
    await db.execute(sql`truncate shop_orders cascade`);
  }
  const { order } = await buy("mono");
  await db.update(providerOrders).set({ status: "CLAIMED", claimToken: "dead", purchaseStartedAt: new Date(), nextRetryAt: new Date(0) });
  let calls = 0;
  await workOnce(db, strict({ createOrder: async () => { calls++; throw Error(); } }));
  assert.equal(calls, 0);
  assert.equal((await jobOf(order.id)).lastError, "PURCHASE_UNCERTAIN");
  const item = (await jobOf(order.id)).orderItemId;
  await assert.rejects(resolveReview(db, admin.id, item, { action: "RETRY", reason: "coba lagi saja" }), /CONFIRMATION_REQUIRED/);
  // Penolakan pasti dari supplier boleh dicoba lagi karena pembelian terbukti tidak terjadi.
  await resolveReview(db, admin.id, item, { action: "RETRY", confirmedNotPurchased: true, reason: "Dicek di dashboard supplier" });
  await workOnce(db, strict({ createOrder: async () => { throw new ProviderError("HTTP", 429); } }));
  assert.deepEqual([(await jobOf(order.id)).status, (await jobOf(order.id)).purchaseStartedAt], ["READY", null]);
});

test("P6-001/003 a stale worker cannot overwrite the review but leaves its reference as evidence", async () => {
  const { order } = await buy("mono");
  let finish = () => {};
  const slow = workOnce(db, strict({ createOrder: input => new Promise(r => { finish = () => r(demoProvider.createOrder(input)); }) }));
  while (!(await jobOf(order.id)).purchaseStartedAt) await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setTimeout(r, 20));
  await db.update(providerOrders).set({ nextRetryAt: new Date(0) });
  await workOnce(db, strict());
  finish();
  await slow;
  const job = await jobOf(order.id);
  assert.deepEqual([job.status, job.lastError], ["REVIEW", "LATE_RESULT"]);
  assert.equal((await db.select().from(deliveries)).length, 0);
  await assert.rejects(resolveReview(db, admin.id, job.orderItemId, { action: "RETRY", confirmedNotPurchased: true, reason: "salah pilih" }), /ALREADY_PURCHASED/);
  await resolveReview(db, admin.id, job.orderItemId, { action: "ATTACH", reason: "Referensi ditemukan" });
  await workOnce(db, strict({ createOrder: async () => { throw Error("second purchase"); } }));
  assert.equal((await orderOf(order.id)).status, "COMPLETED");
  await balanced();
});

test("P6-002 stock, balance, price rise, mapping and maintenance stop before the purchase intent", async () => {
  const cases: [string, Partial<DigitalProductProvider>, (() => Promise<unknown>)?, (() => Promise<unknown>)?][] = [
    ["SUPPLIER_HTTP_409", { getProductById: async id => ({ ...await demoProvider.getProductById(id), stock: 0 }) }],
    ["SUPPLIER_HTTP_402", { getBalance: async () => ({ telegramId: 0, balance: "0.01" }) }],
    ["SUPPLIER_PRICE_0", { getProductById: async id => ({ ...await demoProvider.getProductById(id), price: "7" }) }],
    ["SUPPLIER_MAPPING_0", {}, () => db.update(productProviders).set({ isActive: false }), () => db.update(productProviders).set({ isActive: true })],
    ["SUPPLIER_DISABLED_0", {}, () => db.update(providers).set({ isActive: false }), () => db.update(providers).set({ isActive: true })],
  ];
  for (const [code, patch, setup, restore] of cases) {
    const { order } = await buy("mono");
    await setup?.();
    let calls = 0;
    await workOnce(db, strict({ ...patch, createOrder: async () => { calls++; throw Error(); } }));
    await restore?.();
    const job = await jobOf(order.id);
    assert.deepEqual([job.lastError, job.purchaseStartedAt, calls], [code, null, 0]);
    assert.equal((await orderOf(order.id)).paymentStatus, "PAID");
    await db.execute(sql`truncate shop_orders cascade`);
  }
});

test("Kasus wajib: five licences paid, three delivered, two uncertain", async () => {
  const v = await variantOf("mono");
  await db.update(variants).set({ sellingPrice: "100000" }).where(eq(variants.id, v.id));
  const { p, order } = await buy("mono", 5);
  await db.update(variants).set({ sellingPrice: "129000" }).where(eq(variants.id, v.id));
  let calls = 0;
  const partial = strict({ createOrder: async input => { calls++; return { ...await demoProvider.createOrder(input), deliveredKeys: ["A-1", "A-2", "A-3"] }; } });
  await workOnce(db, partial);
  await db.update(providerOrders).set({ nextRetryAt: new Date(0) });
  await workOnce(db, partial);
  assert.equal(calls, 1);
  const info = (await purchaseForOwner(db, buyer.id, order.invoiceNumber))!;
  assert.deepEqual([info.status, info.paymentStatus, info.lines[0].delivered, info.lines[0].quantity], ["MANUAL_REVIEW", "PAID", 3, 5]);
  assert.equal(-(await book(accounts.customer)).idr, 200000n);
  assert.equal(-(await book(accounts.sales)).idr, 300000n);
  assert.equal((await book(accounts.cogs)).idr, 247500n);
  assert.equal((await book(accounts.inProcess)).idr, 165000n);
  // Refund dua unit yang belum terkirim. Tiga unit yang berhasil tidak dibeli ulang atau ikut direfund.
  const itemId = info.lines[0].id;
  const ask = (quantity: number, amount: string) => requestRefund(db, admin.id, { paymentId: p.id, amount, reason: "Unit tidak terkirim", idempotencyKey: randomUUID(), lines: [{ orderItemId: itemId, quantity, amount }] });
  await assert.rejects(ask(2, "200001"), /REFUND_LIMIT/);
  const refund = await ask(2, "200000");
  await assert.rejects(ask(4, "100000"), /REFUND_LIMIT/);
  await decideRefund(db, admin.id, refund.id, { approve: true, note: "Sisa unit gagal" });
  assert.equal((await orderOf(order.id)).status, "PARTIALLY_COMPLETED");
  assert.equal(await workOnce(db, partial), false);
  await refundNext(db);
  assert.equal((await orderOf(order.id)).paymentStatus, "PARTIALLY_REFUNDED");
  assert.equal((await book(accounts.customer)).idr, 0n);
  assert.equal((await finance(db, range)).total.sales, "300000");
  await balanced();
});

test("P5-007 refund separation of duties, rejection, uncertainty and confirmed failure", async () => {
  const { p } = await buy("mono");
  await workOnce(db, demoProvider);
  const ask = () => requestRefund(db, admin.id, { paymentId: p.id, amount: p.totalAmount!, reason: "Permintaan pembeli", idempotencyKey: randomUUID() });
  const now = await readSettings(db);
  await saveSettings(db, admin.id, { version: now.version, settings: { ...now.settings, refundFourEyes: true } });
  const first = await ask();
  await assert.rejects(decideRefund(db, admin.id, first.id, { approve: true, note: "Setuju" }), /FOUR_EYES/);
  await decideRefund(db, clerk.id, first.id, { approve: false, note: "Ditolak dulu" });
  const second = await ask();
  await decideRefund(db, clerk.id, second.id, { approve: true, note: "Setuju" });
  assert.equal(-(await book(accounts.refundPayable)).idr, BigInt(p.totalAmount!));
  await db.update(mockLedger).set({ scenario: "TIMEOUT" });
  for (let i = 0; i < 8; i++) { await db.update(refunds).set({ retryAt: new Date(0) }).where(eq(refunds.id, second.id)); await refundNext(db); }
  const held = async () => (await db.select().from(refunds).where(eq(refunds.id, second.id)))[0];
  assert.deepEqual([(await held()).status, (await held()).reviewReason, (await held()).retryAt], ["PROCESSING", "REFUND_UNCERTAIN", null]);
  await db.update(mockLedger).set({ scenario: null, credits: {} });
  await recheckRefund(db, admin.id, second.id, { failIfMissing: true, note: "Gateway tidak mencatat" });
  assert.equal((await held()).status, "FAILED");
  assert.equal((await book(accounts.refundPayable)).idr, 0n);
  const third = await ask();
  await decideRefund(db, clerk.id, third.id, { approve: true, note: "Ulang" });
  await refundNext(db);
  assert.equal((await db.select().from(payments).where(eq(payments.id, p.id)))[0].status, "REFUNDED");
  await balanced();
});

test("P7-001 unbalanced or edited journals are rejected by the database itself", async () => {
  const header = { kind: "TEST", memo: "uji", sourceType: "test", sourceId: 1, origin: "DEMO" as const, occurredAt: new Date(), actor: "test", originalAmount: "10" };
  await assert.rejects(post(db, { ...header, key: "a" }, [{ account: "1100", debit: "10" }, { account: "3100", credit: "9" }]), /UNBALANCED/);
  await assert.rejects(db.transaction(async tx => {
    const [j] = await tx.insert(journals).values({ ...header, key: "b" }).returning();
    await tx.insert(journalLines).values({ journalId: j.id, account: "1100", debit: "10", credit: "0" });
  }));
  assert.equal((await db.select().from(journals)).length, 0);
  const [one, two] = await Promise.all([1, 2].map(() => post(db, { ...header, key: "c" }, [{ account: "1100", debit: "10" }, { account: "3100", credit: "10" }])));
  assert.equal(one!.id, two!.id);
  await assert.rejects(db.update(journalLines).set({ debit: "11" }).where(and(eq(journalLines.journalId, one!.id), eq(journalLines.account, "1100"))));
  await assert.rejects(db.delete(journals));
  await reverse(db, one!.id, "test", "koreksi");
  await assert.rejects(reverse(db, one!.id, "test", "koreksi", "lain"), /INVALID_STATE/);
  assert.equal((await book(accounts.bank)).idr, 0n);
});

test("P7-001 a job polled over several passes books the same cost and empties the in-process account", async () => {
  // Dua pesanan membuat ID jurnal dan ID baris jurnal berbeda, kondisi yang dulu menukar modal.
  for (const quantity of [1, 2]) {
    const p = await createInvoice(db, buyer, { idempotencyKey: randomUUID(), paymentMethodId: qris,
      lines: [{ productVariantId: (await variantOf("launch")).id, quantity, activationEmails: Array.from({ length: quantity }, (_, i) => `aktivasi${i}@example.org`) }] });
    await simulate(db, p, "SUCCESS", buyer.id);
    const order = await orderOf(p.orderId);
    for (let pass = 0; pass < 6 && (await orderOf(order.id)).status !== "COMPLETED"; pass++) {
      await workOnce(db, demoProvider);
      await db.update(providerOrders).set({ nextRetryAt: new Date(0) }).where(eq(providerOrders.status, "POLLING"));
    }
    assert.equal((await orderOf(order.id)).status, "COMPLETED");
    const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    assert.equal(item.actualCost, item.estimatedCost);
  }
  assert.equal((await book(accounts.inProcess)).idr, 0n);
  const report = await finance(db, range);
  assert.equal(report.total.cost, report.total.purchases);
  await balanced();
});
test("P7-002 weighted average cost, supplier refund and reversal", async () => {
  const topup = (usdt: string, amount: string) => record(db, admin.id, { kind: "TOPUP", providerId: demoId, usdt, amount, fee: "0", note: "Isi saldo", date: today, idempotencyKey: randomUUID() });
  await topup("10", "160000");
  const second = await topup("10", "180000");
  assert.equal((await finance(db, range)).total.cost, "0");
  const { order } = await buy("mono");
  await workOnce(db, demoProvider);
  assert.equal((await jobOf(order.id)).amountIdr, "85000");
  assert.deepEqual([(await book(accounts.supplier, { providerId: demoId })).idr, Number((await book(accounts.supplier, { providerId: demoId })).usdt)], [255000n, 15]);
  await record(db, admin.id, { kind: "SUPPLIER_REFUND", providerId: demoId, usdt: "5", amount: "85000", note: "Saldo kembali", date: today, idempotencyKey: randomUUID() });
  assert.equal((await finance(db, range)).total.cost, "0");
  await record(db, admin.id, { reversalOf: second.id, note: "Salah input", idempotencyKey: randomUUID() });
  assert.equal((await book(accounts.supplier, { providerId: demoId })).idr, 160000n);
  await balanced();
});

test("P7-003 balance checks store differences and only adjust on an audited decision", async () => {
  const before = (await db.select().from(journals)).length;
  const check = await checkBalance(db, "demo");
  assert.deepEqual([check.balance, check.resolution], ["10000", "OPEN"]);
  assert.equal((await db.select().from(journals)).length, before);
  assert.equal((await call(`/admin/shop/balances/${check.id}/resolve`, { action: "ADJUST", note: "" })).status, 400);
  await resolveBalance(db, admin.id, check.id, { action: "ADJUST", note: "Saldo awal terverifikasi" });
  await assert.rejects(resolveBalance(db, admin.id, check.id, { action: "ADJUST", note: "Dua kali" }), /INVALID_STATE/);
  assert.equal((await checkBalance(db, "demo")).resolution, "MATCHED");
  const { order } = await buy("mono");
  await workOnce(db, strict({ createOrder: async () => { throw new ProviderError("NETWORK"); } }));
  await db.update(providerOrders).set({ unitCost: "5" });
  await record(db, admin.id, { kind: "TOPUP", providerId: demoId, usdt: "1", amount: "16500", note: "Isi saldo", date: today, idempotencyKey: randomUUID() });
  const uncertain = await checkBalance(db, "demo");
  await assert.rejects(resolveBalance(db, admin.id, uncertain.id, { action: "ADJUST", note: "Koreksi dini" }), /PENDING_PURCHASES/);
  assert.equal((await orderOf(order.id)).status, "MANUAL_REVIEW");
});

test("P7-004 recurring expenses clamp month ends and post once", async () => {
  assert.deepEqual([0, 1, 2].map(i => occurrence("2026-01-31", "MONTHLY", i)), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  assert.equal(occurrence("2024-02-29", "YEARLY", 1), "2025-02-28");
  await createRecurring(db, admin.id, { category: "Hosting", amount: "50000", note: "VPS bulanan", every: "MONTHLY", startsOn: "2026-01-31" });
  assert.equal((await Promise.all([postRecurring(db, "2026-03-31"), postRecurring(db, "2026-03-31")])).reduce((a, b) => a + b), 3);
  assert.equal(await postRecurring(db, "2026-03-31"), 0);
  const report = await finance(db, { from: "2026-01-01", to: "2026-03-31", group: "month" });
  assert.deepEqual(report.daily.map(d => d.expenses), ["50000", "50000", "50000"]);
});

test("P7-005 settlement: net of fee, partial, over, refund before and after payout, no second sale", async () => {
  await db.update(methods).set({ feeBearer: "MERCHANT" }).where(eq(methods.id, qris));
  const { p } = await buy("mono");
  await db.update(methods).set({ feeBearer: "CUSTOMER" }).where(eq(methods.id, qris));
  await workOnce(db, demoProvider);
  const sales = (await finance(db, range)).total.sales;
  const gatewayId = p.paymentGatewayId!;
  const batch = await createSettlement(db, admin.id, { gatewayId, reference: "B-1", paymentIds: [p.id] });
  assert.equal(batch.expected, "127500");
  await assert.rejects(createSettlement(db, admin.id, { gatewayId, reference: "B-2", paymentIds: [p.id] }), /ALREADY_SETTLED/);
  const receive = (id: number, amount: string, kind: "RECEIPT" | "ADJUSTMENT" = "RECEIPT", idempotencyKey = randomUUID()) => receiveSettlement(db, admin.id, id, { kind, amount, date: today, reference: "BANK", note: "mutasi bank", idempotencyKey });
  const key = randomUUID();
  await receive(batch.id, "100000", "RECEIPT", key);
  assert.equal((await receive(batch.id, "100000", "RECEIPT", key)).status, "PARTIALLY_SETTLED");
  await assert.rejects(changeSettlement(db, admin.id, batch.id, { action: "RECONCILE", note: "cocok" }), /INVALID_STATE/);
  assert.equal((await receive(batch.id, "28000")).status, "DISPUTED");
  assert.equal((await receive(batch.id, "-500", "ADJUSTMENT")).status, "SETTLED");
  assert.equal((await changeSettlement(db, admin.id, batch.id, { action: "RECONCILE", note: "cocok" })).status, "RECONCILED");
  const report = await finance(db, range);
  assert.deepEqual([report.total.sales, report.position.receivable, report.position.cash], [sales, "0", "128000"]);
  const refund = await requestRefund(db, admin.id, { paymentId: p.id, amount: "20000", reason: "Sesudah cair", idempotencyKey: randomUUID() });
  await decideRefund(db, admin.id, refund.id, { approve: true, note: "Setuju" });
  await refundNext(db);
  const clawback = await createSettlement(db, admin.id, { gatewayId, reference: "B-3", refundIds: [refund.id] });
  assert.equal(clawback.expected, "-20000");
  assert.equal((await receive(clawback.id, "-20000")).status, "SETTLED");
  assert.equal((await finance(db, range)).position.receivable, "0");
  await balanced();
});

test("P7-007 exports cover every page, group by Makassar dates and neutralise formulas", async () => {
  assert.deepEqual([bucketOf("2026-12-24", "week"), bucketOf("2026-12-27", "week"), bucketOf("2026-12-24", "month")], ["2026-12-21", "2026-12-21", "2026-12-01"]);
  for (let i = 0; i < 30; i++) await record(db, admin.id, { kind: "EXPENSE", category: "Lainnya", amount: "1", note: i ? "baris " + i : '=HYPERLINK("x"), "kutip"', date: today, idempotencyKey: randomUUID() });
  const csv = (await exportReport(db, { ...range, report: "expenses", format: "csv" })).body.toString("utf8");
  assert.equal(csv.trim().split("\r\n").length, 31);
  assert.match(csv, /"'=HYPERLINK\(""x""\), ""kutip"""/);
  const sheet = { title: "T", columns: [{ title: "A" }, { title: "B", numeric: true }], rows: [["@cmd", "-5"], ["é & <b>", "+1"]] };
  assert.equal(toCsv(sheet).toString("utf8"), "\uFEFFA,B\r\n'@cmd,-5\r\né & <b>,'+1\r\n");
  assert.equal(toXlsx(sheet).subarray(0, 4).toString("latin1"), "PK\u0003\u0004");
  const response = await call(`/admin/shop/export?from=${today}&to=${today}&report=profit-loss&format=pdf`);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  assert.equal((await call(`/admin/shop/export?from=${today}&to=${today}&report=products&format=pdf`)).status, 409);
  // 16:00 UTC adalah tengah malam di Makassar.
  await post(db, { key: "tz-a", kind: "EXPENSE", memo: "a", sourceType: "t", sourceId: 1, origin: "DEMO", occurredAt: new Date("2026-03-30T15:59:59Z"), actor: "t", originalAmount: "1" }, [{ account: "6200", debit: "1" }, { account: "1100", credit: "1" }]);
  await post(db, { key: "tz-b", kind: "EXPENSE", memo: "b", sourceType: "t", sourceId: 2, origin: "DEMO", occurredAt: new Date("2026-03-30T16:00:00Z"), actor: "t", originalAmount: "2" }, [{ account: "6200", debit: "2" }, { account: "1100", credit: "2" }]);
  assert.deepEqual((await finance(db, { from: "2026-03-30", to: "2026-03-31" })).daily.map(d => d.expenses), ["1", "2"]);
});

test("P7-009 alerts respect thresholds, deduplicate and recover", async () => {
  await checkBalance(db, "demo");
  await evaluateAlerts(db);
  await evaluateAlerts(db);
  const open = async () => (await listAlerts(db)).map(a => a.kind).sort();
  assert.deepEqual(await open(), ["BALANCE_DIFFERENCE"]);
  const now = await readSettings(db);
  await saveSettings(db, admin.id, { version: now.version, settings: { ...now.settings, alerts: { ...now.settings.alerts, supplierBalance: "10001" } } });
  await evaluateAlerts(db);
  assert.deepEqual(await open(), ["BALANCE_DIFFERENCE", "LOW_BALANCE"]);
  const v = await variantOf("mono");
  await db.update(productProviders).set({ approvedCost: "4.6" }).where(eq(productProviders.productVariantId, v.id));
  await evaluateAlerts(db);
  assert.ok(!(await open()).includes("PRICE_INCREASE"));
  await db.update(productProviders).set({ approvedCost: "4.5" }).where(eq(productProviders.productVariantId, v.id));
  await evaluateAlerts(db);
  assert.ok((await open()).includes("PRICE_INCREASE"));
  await db.update(productProviders).set({ approvedCost: "5" }).where(eq(productProviders.productVariantId, v.id));
  await evaluateAlerts(db);
  assert.ok(!(await open()).includes("PRICE_INCREASE"));
  assert.equal((await db.select().from(shopAlerts).where(isNull(shopAlerts.resolvedAt))).length, 2);
});

test("permissions separate staff duties and protect delivery contents", async () => {
  const { order } = await buy("mono");
  await workOnce(db, demoProvider);
  const [unit] = await db.select().from(deliveries);
  const reveal = (who: string) => call(`/admin/shop/deliveries/${unit.id}/reveal`, { reason: "Bantuan pelanggan" }, who);
  assert.equal((await reveal("admin")).status, 403);
  assert.equal((await call("/admin/shop/me", undefined, "clerk")).status, 403);
  await saveStaff(db, admin, { email: clerk.email, permissions: ["shop.order.review", "shop.refund.request", "shop.delivery.reveal"] });
  assert.equal((await call("/admin/shop/orders", undefined, "clerk")).status, 200);
  for (const path of ["/admin/shop/settings", `/admin/shop/finance?from=${today}&to=${today}`, "/admin/shop/products", "/admin/shop/suppliers"]) assert.equal((await call(path, undefined, "clerk")).status, 403);
  assert.equal((await call("/admin/shop/refunds/1/decision", { approve: true, note: "coba" }, "clerk")).status, 403);
  assert.equal((await call("/admin/shop/staff", { email: clerk.email, permissions: ["shop.settings.manage"] }, "clerk", "PUT")).status, 403);
  const opened = await reveal("clerk");
  assert.equal((await opened.json() as { deliveredKey: string }).deliveredKey, "DEMO-1");
  assert.equal(opened.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await (await call("/admin/shop/orders/" + order.id)).text(), /DEMO-1/);
  assert.equal((await call(`/shop/deliveries/${unit.id}/reveal`, {}, "other")).status, 404);
  const audit = await (await call("/admin/shop/audit")).text();
  assert.match(audit, /DELIVERY_REVEAL/);
  assert.doesNotMatch(audit, /DEMO-1/);
});

test("P8 one correlation ID links checkout to every journal, and admin pages answer", async () => {
  const { order } = await buy("mono");
  await workOnce(db, demoProvider);
  const rows = await db.select().from(journals).where(eq(journals.orderId, order.id));
  assert.deepEqual(rows.map(r => r.kind).sort(), ["COGS", "PAYMENT", "PAYMENT_FEE", "PURCHASE", "SALE"]);
  assert.ok(order.correlationId && rows.every(r => r.correlationId === order.correlationId));
  for (const path of ["operations", "suppliers", "supplies", "products", "categories", "payments?q=PW-&status=PAID&settlement=NONE", "refunds", "settlements", "settlements/unsettled", "recurring", "settings", "staff", "alerts", "rates", "orders/" + order.id,
    `journal?from=${today}&to=${today}&account=4100`]) {
    const res = await call("/admin/shop/" + path);
    assert.equal(res.status, 200, path);
    assert.doesNotMatch(await res.text(), /Encrypted|idempotencyKey|credentialReference/, path);
  }
  assert.equal((await app.request("/shop/health")).status, 200);
  for (const report of ["profit-loss", "cash-flow", "daily", "products", "categories", "payment-methods", "supplier", "expenses", "refunds", "settlements", "payments", "journal"]) {
    assert.equal((await call(`/admin/shop/export?from=${today}&to=${today}&report=${report}&format=xlsx`)).status, 200, report);
  }
});

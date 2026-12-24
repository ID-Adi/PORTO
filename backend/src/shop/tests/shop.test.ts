import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { testDatabase } from "./database.js";
import { checkout, offer } from "../checkout.js";
import { purchaseForOwner, revealDelivery, workOnce } from "../fulfillment.js";
import { orderMargin } from "../margin.js";
import { MockPayment, verifyPayment } from "./legacy-receipts.js";
import { requestBudget } from "../providers/budget.js";
import { ProviderError } from "../providers/contract.js";
import { demoProvider } from "../providers/demo.js";
import { seedShop } from "../seed.js";
import { synchronize } from "../sync.js";

const { providers, providerProducts, variants, providerOrders, orderItems, orders, payments,
  deliveries, statusHistory, syncLogs, user, providerBudget } = schema;
const { db, migrate: applyMigrations, close } = await testDatabase();
const customer = { id: "u1", email: "demo@example.org", name: "Demo" };
const gateway = new MockPayment(db);
const emails = ["alice@example.org", "bob@example.org"];

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.SHOP_DEMO = "true";
  process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  await applyMigrations("src/db/migrations");
  await db.insert(user).values(customer);
  await seedShop(db);
});
after(close);
beforeEach(async () => {
  await db.execute(sql`truncate shop_orders, shop_payments, shop_order_items, shop_provider_orders,
    shop_order_deliveries, shop_order_status_history, shop_provider_budget cascade`);
  await seedShop(db);
});
async function line(activation = false) {
  const [variant] = await db.select().from(variants).where(eq(variants.sku, activation ? "DEMO-EMAIL" : "DEMO-KEY"));
  return { variantId: variant.id, quantity: activation ? 2 : 1, emails: activation ? emails : [], expectedPrice: "99000" };
}
async function start(activation = false) {
  const data = { checkoutKey: randomUUID(), lines: [await line(activation)] };
  const { invoiceNumber } = await checkout(db, customer, data);
  await verifyPayment(db, gateway, invoiceNumber);
  return invoiceNumber;
}
const due = () => db.update(providerOrders).set({ nextRetryAt: new Date(0) });

test("migration and seed are repeatable, sync keeps local edits and only retires missing rows after success", async () => {
  await applyMigrations("src/db/migrations");
  assert.equal((await db.select().from(variants)).length, 2);
  const [first] = await demoProvider.getProducts();
  await db.update(variants).set({ name: "Custom" });
  await assert.rejects(synchronize(db, "demo", { getProducts: async () => [first, first] }));
  assert.equal((await db.select().from(syncLogs).where(eq(syncLogs.status, "FAILED"))).length, 1);
  assert.equal((await db.select().from(providerProducts).where(eq(providerProducts.isActive, true))).length, 3);
  const result = await synchronize(db, "demo", { getProducts: async () => [{ ...first, id: "unknown" }] });
  assert.equal(result.createdProducts, 1);
  assert.equal((await db.select().from(providerProducts).where(eq(providerProducts.isActive, true))).length, 1);
  assert.deepEqual((await db.select().from(variants)).map(v => v.name), ["Custom", "Custom"]);
  // P2-006: respons kosong mempertahankan katalog terakhir kecuali admin mengonfirmasi.
  await assert.rejects(synchronize(db, "demo", { getProducts: async () => [] }), /HTTP_206/);
  assert.equal((await db.select().from(providerProducts).where(eq(providerProducts.isActive, true))).length, 1);
  await synchronize(db, "demo", { getProducts: async () => [] }, { confirmMissing: true });
  assert.equal((await db.select().from(providerProducts).where(eq(providerProducts.isActive, true))).length, 0);
});

test("unpaid checkout is idempotent, snapshots do not follow price changes, conflicting receipt is rejected", async () => {
  const data = { checkoutKey: randomUUID(), lines: [await line()] };
  const a = await checkout(db, customer, data);
  assert.deepEqual(await checkout(db, customer, data), a);
  assert.equal(await workOnce(db, demoProvider), false);
  assert.equal((await db.select().from(providerOrders)).length, 1);
  await db.update(providerProducts).set({ price: "10" });
  assert.equal((await offer(db, data.lines[0].variantId, 1)).unitPrice, "198000");
  assert.equal((await db.select().from(orderItems))[0].estimatedCost, "82500");
  await assert.rejects(checkout(db, customer, { ...data, checkoutKey: randomUUID() }), /PRICE_CHANGED/);
  await assert.rejects(verifyPayment(db, {
    name: "mock", verify: async ref => ({ ...await gateway.verify(ref), amount: "1" }),
  }, a.invoiceNumber), /AMOUNT_MISMATCH/);
  assert.equal((await db.select().from(payments)).length, 0);
  await verifyPayment(db, gateway, a.invoiceNumber);
  await verifyPayment(db, gateway, a.invoiceNumber);
  assert.equal((await db.select().from(payments)).length, 1);
  await assert.rejects(db.delete(orders));
});

test("paid activation polls with GET and stores encrypted units, owner only", async () => {
  const input = await line(true);
  await assert.rejects(checkout(db, customer, { checkoutKey: randomUUID(), lines: [{ ...input, emails: [] }] }));
  const invoice = await start(true);
  await workOnce(db, demoProvider);
  const [job] = await db.select().from(providerOrders);
  assert.equal(job.status, "POLLING");
  assert(!job.activationEmailsEncrypted?.includes(emails[0]));
  assert.equal(await workOnce(db, demoProvider), false);
  assert.equal(await purchaseForOwner(db, "other", invoice), null);
  const pending = await purchaseForOwner(db, customer.id, invoice);
  assert.equal(pending?.lines[0].deliveries[0].maskedKey, null);
  await due();
  await workOnce(db, { ...demoProvider, createOrder: async () => { throw Error("double charge"); } });
  const owned = await purchaseForOwner(db, customer.id, invoice);
  assert.equal(owned?.status, "COMPLETED");
  assert.doesNotMatch(JSON.stringify(owned), /DEMO-\d|Simulasi aktivasi/);
  const opened = [];
  for (const d of owned.lines[0].deliveries) opened.push(await revealDelivery(db, customer, d.id, "owner"));
  await assert.rejects(revealDelivery(db, { id: "other" }, owned.lines[0].deliveries[0].id, "owner"), /NOT_FOUND/);
  assert.deepEqual(opened.map(d => d.deliveredKey), ["DEMO-1", "DEMO-2"]);
  assert.deepEqual(owned.lines[0].deliveries.map(d => d.activationEmail), emails);
  assert.deepEqual(opened[1].activationInstructions, ["Simulasi aktivasi"]);
  assert(!JSON.stringify(owned).includes("actualCost"));
  const rows = await db.select().from(deliveries);
  assert.equal(rows.length, 2);
  assert(!JSON.stringify(rows).match(/example.org|DEMO-|Simulasi aktivasi/));
  await assert.rejects(db.insert(deliveries).values({ ...rows[0], id: 999 }));
  assert.equal(await workOnce(db, demoProvider), false);
});

test("timeout retries stable key, concurrent workers claim just once and use actual cost", async () => {
  const invoice = await start();
  const keys: string[] = [];
  const provider: typeof demoProvider = {
    ...demoProvider,
    async createOrder(input) {
      keys.push(input.idempotencyKey);
      if (keys.length === 1) throw new ProviderError("NETWORK");
      return { ...await demoProvider.createOrder(input), amount: "4.75", deliveredKey: "private", deliveredKeys: null };
    },
  };
  await Promise.all([workOnce(db, provider), workOnce(db, provider)]);
  assert.equal(keys.length, 1);
  await due();
  await workOnce(db, provider);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal((await db.select().from(orderItems))[0].profit, "20625");
  assert.equal((await purchaseForOwner(db, customer.id, invoice))?.status, "COMPLETED");
  assert.equal((await db.select().from(statusHistory)).length, 3);
});

test("supplier conflict goes to review, no fallback or repeat charge", async () => {
  await start();
  await workOnce(db, { ...demoProvider, async createOrder() { throw new ProviderError("HTTP", 409); } });
  assert.equal((await db.select().from(orders))[0].status, "REVIEW");
  assert.equal(await workOnce(db, demoProvider), false);
});

test("mock payment rejects a real provider and cannot run in production", async () => {
  const { invoiceNumber } = await checkout(db, customer, { checkoutKey: randomUUID(), lines: [await line()] });
  try {
    await db.update(providers).set({ code: "prodseller" });
    await assert.rejects(verifyPayment(db, gateway, invoiceNumber), /DEMO_ONLY/);
    process.env.NODE_ENV = "production";
    await assert.rejects(gateway.verify(invoiceNumber), /DEMO_DISABLED/);
    await assert.rejects(workOnce(db, demoProvider), /DEMO_DISABLED/);
  } finally {
    process.env.NODE_ENV = "test";
    await db.update(providers).set({ code: "demo" });
  }
});

test("shared budget rejects request 301 and enforces a supplier cooldown", async () => {
  const budget = requestBudget(db);
  await db.insert(providerBudget).values({ scope: "prodseller-v1", hits: Array(299).fill(Date.now()) });
  await budget.take();
  await assert.rejects(budget.take(), /HTTP_429/);
  await db.delete(providerBudget);
  await budget.block(60000);
  await assert.rejects(requestBudget(db).take(), /HTTP_429/);
});

test("mixed cart completes only after all units arrive and the fee is deducted once", async () => {
  const { invoiceNumber } = await checkout(db, customer, {
    checkoutKey: randomUUID(), lines: [await line(), await line(true)],
  });
  await verifyPayment(db, {
    name: "mock", verify: async ref => ({ ...await gateway.verify(ref), fee: "2500" }),
  }, invoiceNumber);
  await workOnce(db, demoProvider);
  await workOnce(db, demoProvider);
  assert.equal((await orderMargin(db, invoiceNumber))?.final, null);
  await due();
  await workOnce(db, demoProvider);
  assert.deepEqual(await orderMargin(db, invoiceNumber), {
    estimatedCost: "247500", estimatedProfit: "49500",
    final: { actualCost: "247500", grossProfit: "49500", netProfit: "47000" },
  });
});

test("late verified payment requires review and never causes automatic fulfillment", async () => {
  const { invoiceNumber } = await checkout(db, customer, { checkoutKey: randomUUID(), lines: [await line()] });
  await db.update(orders).set({ expiredAt: new Date(0) });
  await verifyPayment(db, gateway, invoiceNumber);
  assert.equal((await db.select().from(orders))[0].status, "REVIEW");
  assert.equal(await workOnce(db, demoProvider), false);
});

test("repeated upstream errors exhaust the retry budget", async () => {
  await start();
  for (let attempt = 1; attempt <= 6; attempt++) {
    await due();
    await workOnce(db, { ...demoProvider, async createOrder() { throw new ProviderError("HTTP", 500); } });
    const [row] = await db.select().from(providerOrders);
    assert.equal(row.retryCount, attempt);
    assert.equal(row.status, attempt === 6 ? "REVIEW" : "READY");
  }
});

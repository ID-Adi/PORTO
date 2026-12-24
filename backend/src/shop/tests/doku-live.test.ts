import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { createInvoice } from "../billing/checkout.js";
import { gateway, gatewayAvailable } from "../billing/gateway.js";
import { sweep } from "../billing/reconcile.js";
import { billingRoutes } from "../billing/routes.js";
import { ensureLiveMethods, seedBilling } from "../billing/seed.js";
import { assertShopConfig, guardEffect } from "../config.js";
import { detail } from "../admin/store.js";
import { sendNext } from "../billing/notices.js";
import { purchaseForOwner, resolveReview, revealDelivery } from "../fulfillment.js";
import { seedShop } from "../seed.js";
import { testDatabase } from "./database.js";

// Mode production dengan DOKU tiruan. Tidak ada permintaan yang keluar dari proses ini.
const { db, migrate, close } = await testDatabase();
const { gateways, methods, notices, orderItems, orders, payments, providerOrders, providers, variants } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" };
const client = "BRN-LIVE-1", secret = "SK-" + randomBytes(12).toString("hex"), path = "/api/shop/payments/webhooks/doku-live";
const live = { NODE_ENV: "production", SHOP_DEMO: "false", SHOP_ALLOW_PAYMENT: "true", DOKU_CLIENT_ID: client, DOKU_SECRET_KEY: secret, SHOP_STOREFRONT_URL: "https://shop.example.org" };
const app = billingRoutes(db, async h => h.get("x-actor") === "buyer" ? buyer : null);

function sign(id: string, at: string, target: string, body?: string) {
  const text = `Client-Id:${client}\nRequest-Id:${id}\nRequest-Timestamp:${at}\nRequest-Target:${target}`
    + (body === undefined ? "" : `\nDigest:${createHash("sha256").update(body).digest("base64")}`);
  return "HMACSHA256=" + createHmac("sha256", secret).update(text).digest("base64");
}
const sales = new Map<string, { amount: number; status: string; date: string }>();
let inactive = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string, init: RequestInit) => {
  const url = new URL(input), h = new Headers(init.headers), body = init.body as string | undefined;
  assert.equal(url.origin, "https://api.doku.com");
  assert.equal(h.get("signature"), sign(h.get("request-id")!, h.get("request-timestamp")!, url.pathname, body));
  if (body && inactive) return Response.json({ message: ["PAYMENT CHANNEL IS INACTIVE"] }, { status: 400 });
  if (body) {
    const { order } = JSON.parse(body);
    sales.set(order.invoice_number, { amount: order.amount, status: "PENDING", date: "" });
    return Response.json({ response: { order, payment: { url: "https://jokul.doku.com/checkout-link-v2/x" } } });
  }
  const ref = url.pathname.replace("/orders/v1/status/", ""), sale = sales.get(ref)!;
  return Response.json({ order: { invoice_number: ref, amount: sale.amount }, transaction: { status: sale.status, date: sale.date } });
}) as typeof fetch;

let variantId: number;
const now = () => new Date().toISOString().replace(/\.\d+Z/, "Z");
const order = async () => (await db.select().from(orders))[0];
const bri = async () => (await db.select().from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId)))
  .find(r => r.shop_payment_gateways.code === "doku-live" && r.shop_payment_methods.code === "VIRTUAL_ACCOUNT_BRI")!.shop_payment_methods;
const buy = async () => createInvoice(db, buyer, { idempotencyKey: randomUUID(), paymentMethodId: (await bri()).id, lines: [{ productVariantId: variantId, quantity: 1 }] });
const pay = (ref: string) => sales.set(ref, { ...sales.get(ref)!, status: "SUCCESS", date: now() });
const listed = async () => (await (await app.request("/shop/payment-methods", { headers: { "x-actor": "buyer" } })).json() as { name: string }[]).map(m => m.name);

before(async () => {
  Object.assign(process.env, { NODE_ENV: "test", SHOP_DEMO: "true", SHOP_ENCRYPTION_KEY: randomBytes(32).toString("hex"), SHOP_MOCK_WEBHOOK_SECRET: randomBytes(32).toString("hex") });
  await migrate("src/db/migrations");
  await db.insert(schema.user).values([buyer]);
  await seedShop(db); await seedBilling(db);
  variantId = (await db.select().from(variants).where(eq(variants.sku, "SHOP-mono")))[0].id;
  Object.assign(process.env, live);
  // Supplier selain demo supaya produk boleh dijual dalam mode live.
  await db.update(providers).set({ code: "supplier-uji" }).where(eq(providers.code, "demo"));
  await ensureLiveMethods(db);
});
after(async () => { globalThis.fetch = realFetch; await close(); });
beforeEach(async () => {
  Object.assign(process.env, live);
  await db.execute(sql`truncate shop_orders, shop_payment_webhooks cascade`);
  await db.update(methods).set({ isActive: true }).where(eq(methods.id, (await bri()).id));
  sales.clear();
});

test("live banks start switched off, admin changes survive a restart, and only VA is offered", async () => {
  await db.update(methods).set({ isActive: false }).where(eq(methods.id, (await bri()).id));
  assert.deepEqual(await listed(), []);
  await db.update(methods).set({ isActive: true, feeFlat: "4440" }).where(eq(methods.id, (await bri()).id));
  await ensureLiveMethods(db);
  assert.deepEqual([(await bri()).isActive, (await bri()).feeFlat], [true, "4440"]);
  assert.deepEqual(await listed(), ["BRI Virtual Account"]);
  await db.update(methods).set({ feeFlat: "4000" }).where(eq(methods.id, (await bri()).id));
  assert.equal((await gateway(db, "doku-live").getPaymentMethods()).includes("QRIS"), false);
});

test("a paid live order waits for an admin and never reaches a supplier", async () => {
  const p = await buy();
  assert.deepEqual([p.status, p.paymentGateway, (await order()).origin], ["PENDING", "doku-live", "LIVE"]);
  pay(p.merchantReference!);
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(db);
  const o = await order(), [item] = await db.select().from(orderItems), [job] = await db.select().from(providerOrders);
  assert.deepEqual([o.status, o.paymentStatus, item.status, job.status, job.lastError], ["MANUAL_REVIEW", "PAID", "REVIEW", "REVIEW", "MANUAL_FULFILLMENT"]);
  assert.equal(job.purchaseStartedAt, null);
  const kinds = (await db.select().from(notices)).map(n => n.kind);
  assert.ok(kinds.includes("FULFILL") && kinds.includes("PAID") && !kinds.includes("PROCESSING"));
  await assert.rejects(resolveReview(db, "admin", item.id, { action: "RETRY", confirmedNotPurchased: true, reason: "Uji coba" }), /CAPABILITY_UNAVAILABLE/);
  await assert.rejects(resolveReview(db, "admin", item.id, { action: "ATTACH", externalOrderId: "X1", reason: "Uji coba" }), /CAPABILITY_UNAVAILABLE/);
  assert.equal((await order()).status, "MANUAL_REVIEW");
});

test("an admin delivers by hand once, the buyer opens it, and the books carry the real cost", async () => {
  const p = await createInvoice(db, buyer, { idempotencyKey: randomUUID(), paymentMethodId: (await bri()).id, lines: [{ productVariantId: variantId, quantity: 2 }] });
  const [item] = await db.select().from(orderItems);
  const send = (keys: string[], cost = "3.5") => resolveReview(db, "admin", item.id, { action: "DELIVER", keys, cost, externalOrderId: "SUP-1" });
  await assert.rejects(send(["a", "b"]), /INVALID_STATE/);
  pay(p.merchantReference!);
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await detail(db, p.orderId)).lines[0].product, (await db.select().from(providerOrders))[0].externalProductId);
  assert.doesNotMatch(JSON.stringify(await detail(db, p.orderId)), /sealed|sealKey|idempotencyKey/);
  await assert.rejects(send(["satu"]), /UNIT_COUNT/);
  await assert.rejects(send(["sama", "sama"]));
  await assert.rejects(send(["a", "b"], "0"));
  const done = await Promise.allSettled([send(["user1@x|pw1", "user2@x|pw2\nPIN 12"]), send(["user1@x|pw1", "user2@x|pw2\nPIN 12"])]);
  assert.deepEqual(done.map(r => r.status).sort(), ["fulfilled", "rejected"]);
  const o = await order(), mine = (await purchaseForOwner(db, buyer.id, o.invoiceNumber))!;
  assert.deepEqual([o.status, mine.lines[0].delivered], ["COMPLETED", 2]);
  assert.equal((await revealDelivery(db, buyer, mine.lines[0].deliveries[1].id, "owner")).deliveredKey, "user2@x|pw2\nPIN 12");
  const [saved] = await db.select().from(orderItems), [job] = await db.select().from(providerOrders);
  assert.ok(BigInt(saved.actualCost!) > BigInt(0));
  assert.deepEqual([Number(job.amount), job.externalOrderId, job.status, job.nextRetryAt], [3.5, "SUP-1", "DELIVERED", null]);
  const booked = await db.execute(sql`select kind, count(*)::int as n from shop_journals where order_id = ${o.id} group by kind order by kind`);
  const totals = Object.fromEntries((Array.isArray(booked) ? booked : (booked as unknown as { rows: { kind: string; n: number }[] }).rows).map(r => [r.kind, r.n]));
  assert.deepEqual([totals.PURCHASE, totals.SALE, totals.COGS], [1, 2, 2]);
  assert.doesNotMatch(JSON.stringify(await db.select().from(schema.financialAudit)), /pw1|pw2/);
  process.env.ADMIN_EMAIL = "staff@example.org";
  const mails: { to: string; text: string }[] = [];
  while (await sendNext(db, async m => { mails.push(m); }));
  assert.match(mails.find(m => m.to === "staff@example.org")!.text, /menunggu dikirim[^]*admin\/shop/);
  assert.ok(mails.some(m => m.to === buyer.email && /Produk sudah siap/.test(m.text)));
  assert.doesNotMatch(JSON.stringify(mails), /pw1|pw2/);
});

test("a bank that is not active at DOKU is named as the problem, and the same order works once it is", async () => {
  const dto = { idempotencyKey: randomUUID(), paymentMethodId: (await bri()).id, lines: [{ productVariantId: variantId, quantity: 1 }] };
  inactive = true;
  try { await assert.rejects(createInvoice(db, buyer, dto), /METHOD_UNAVAILABLE/); } finally { inactive = false; }
  assert.equal((await createInvoice(db, buyer, dto)).status, "PENDING");
  assert.equal((await db.select().from(orders)).length, 1);
});

test("a bank added later appears switched off and leaves the admin's choices alone", async () => {
  const [sinarmas] = await db.select().from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId))
    .where(and(eq(gateways.code, "doku-live"), eq(methods.code, "VIRTUAL_ACCOUNT_SINARMAS")));
  await db.delete(methods).where(eq(methods.id, sinarmas.shop_payment_methods.id));
  await ensureLiveMethods(db);
  const [again] = await db.select().from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId))
    .where(and(eq(gateways.code, "doku-live"), eq(methods.code, "VIRTUAL_ACCOUNT_SINARMAS")));
  assert.equal(again.shop_payment_methods.isActive, false);
  assert.equal((await bri()).isActive, true);
});

test("live notifications need the live path in their signature", async () => {
  const p = await buy(), ref = p.merchantReference!;
  pay(ref);
  const send = (target: string, route = "doku-live") => {
    const body = JSON.stringify({ order: { invoice_number: ref, amount: Number(p.totalAmount) }, transaction: { status: "SUCCESS", date: now() } }), id = randomUUID(), at = now();
    return app.request("/shop/payments/webhooks/" + route, { method: "POST", body, headers: { "Client-Id": client, "Request-Id": id, "Request-Timestamp": at, Signature: sign(id, at, target, body) } });
  };
  assert.equal((await send("/api/shop/payments/webhooks/doku")).status, 401);
  assert.equal((await send(path, "doku")).status, 404);
  assert.equal((await order()).status, "WAITING_PAYMENT");
  assert.equal((await send(path)).status, 200);
  assert.equal((await order()).paymentStatus, "PAID");
});

test("switching payments off stops new orders but still settles open ones", async () => {
  const p = await buy();
  process.env.SHOP_ALLOW_PAYMENT = "false";
  assert.deepEqual(await listed(), []);
  await assert.rejects(buy(), /METHOD_UNAVAILABLE/);
  pay(p.merchantReference!);
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).paymentStatus, "PAID");
});

test("live payments refuse unsafe settings, and purchases and refunds stay blocked", () => {
  const good = { ...live };
  assert.doesNotThrow(() => assertShopConfig(good));
  assert.throws(() => assertShopConfig({ ...good, DOKU_SECRET_KEY: "" }), /DOKU_INCOMPLETE/);
  assert.throws(() => assertShopConfig({ ...good, DOKU_CLIENT_ID: "", DOKU_SECRET_KEY: "" }), /DOKU_SECRET_KEY/);
  assert.throws(() => assertShopConfig({ ...good, SHOP_STOREFRONT_URL: "" }), /SHOP_STOREFRONT_URL/);
  assert.throws(() => assertShopConfig({ ...good, DOKU_SANDBOX_CLIENT_ID: "x", DOKU_SANDBOX_SECRET_KEY: secret }), /DOKU_KEYS_REUSED/);
  assert.throws(() => assertShopConfig({ ...good, NODE_ENV: "development" }), /SHOP_ALLOW_PAYMENT_NOT_SUPPORTED/);
  for (const flag of ["PURCHASE", "REFUND"]) assert.throws(() => assertShopConfig({ ...good, ["SHOP_ALLOW_" + flag]: "true" }), /NOT_SUPPORTED/);
  guardEffect("payment", "LIVE", "live");
  for (const [effect, origin, target] of [["purchase", "LIVE", "live"], ["refund", "LIVE", "live"], ["payment", "DEMO", "live"], ["payment", "LIVE", "sandbox"]] as const) {
    assert.throws(() => guardEffect(effect, origin, target), /EFFECT_BLOCKED/);
  }
  assert.deepEqual([gatewayAvailable("doku-live", true), gatewayAvailable("doku", false), gatewayAvailable("doku-live", false)], [false, false, true]);
  process.env.NODE_ENV = "development";
  assert.throws(() => gateway(db, "doku-live"), /DISABLED/);
});

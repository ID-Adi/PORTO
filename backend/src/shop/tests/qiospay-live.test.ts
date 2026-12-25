import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { createInvoice, retryPayment } from "../billing/checkout.js";
import { gateway, gatewayAvailable, liveGatewayConfigured } from "../billing/gateway.js";
import { sweep } from "../billing/reconcile.js";
import { billingRoutes } from "../billing/routes.js";
import { qrisAmount } from "../billing/qiospay.js";
import { ensureLiveMethods, seedBilling } from "../billing/seed.js";
import { assertShopConfig } from "../config.js";
import { seedShop } from "../seed.js";
import { testDatabase } from "./database.js";

// Mode production dengan QiosPay tiruan. Tidak ada permintaan yang keluar dari proses ini.
const { db, migrate, close } = await testDatabase();
const { gateways, journalLines, methods, orders, payments, providerOrders, providers, variants } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" };
const key = "qp_live_" + randomBytes(12).toString("hex"), secret = "whsec_" + randomBytes(16).toString("hex");
const live = { NODE_ENV: "production", SHOP_DEMO: "false", SHOP_ALLOW_PAYMENT: "true", QIOSPAY_API_KEY: key, QIOSPAY_PRIVATE_KEY: secret, SHOP_STOREFRONT_URL: "https://shop.example.org" };
const app = billingRoutes(db, async h => h.get("x-actor") === "buyer" ? buyer : null);

type Bill = Record<string, unknown> & { id: string; ref_id: string };
const bills = new Map<string, Bill>();
let change: object = {}, code = 123;
const tag = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;
const qr = (total: number) => tag("00", "01") + tag("01", "12") + tag("53", "360") + tag("54", String(total)) + tag("58", "ID") + tag("63", "A1B2");
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string, init: RequestInit) => {
  const url = new URL(input);
  assert.equal(url.origin, "https://my.qiospay.com");
  assert.equal(new Headers(init.headers).get("x-api-key"), key);
  if (init.method === "POST") {
    const body = JSON.parse(init.body as string), id = randomUUID();
    const bill = { id, ref_id: body.order_id, mode: "live", channel: "personal", status: "pending", amount: body.amount, unique_code: code, total_amount: body.amount + code, pay_url: "https://my.qiospay.com/pay/" + id, qris_content: qr(body.amount + code), ...change };
    bills.set(body.order_id, bill);
    return Response.json({ data: bill }, { status: 201 });
  }
  const bill = [...bills.values()].find(b => url.pathname === "/v1/invoices/" + b.id);
  return bill ? Response.json({ data: bill }) : Response.json({}, { status: 404 });
}) as typeof fetch;

let variantId: number;
const order = async () => (await db.select().from(orders))[0];
const qris = async () => (await db.select({ m: methods }).from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId)).where(eq(gateways.code, "qiospay-live")))[0].m;
const buy = async () => createInvoice(db, buyer, { idempotencyKey: randomUUID(), paymentMethodId: (await qris()).id, lines: [{ productVariantId: variantId, quantity: 1 }] });
const pay = (ref: string) => Object.assign(bills.get(ref)!, { status: "paid", paid_at: new Date().toISOString() });
const due = () => db.update(payments).set({ nextCheckAt: new Date(0) });
const listed = async () => (await (await app.request("/shop/payment-methods", { headers: { "x-actor": "buyer" } })).json() as { name: string }[]).map(m => m.name);

before(async () => {
  Object.assign(process.env, { NODE_ENV: "test", SHOP_DEMO: "true", SHOP_ENCRYPTION_KEY: randomBytes(32).toString("hex"), SHOP_MOCK_WEBHOOK_SECRET: randomBytes(32).toString("hex") });
  await migrate("src/db/migrations");
  await db.insert(schema.user).values([buyer]);
  await seedShop(db); await seedBilling(db);
  variantId = (await db.select().from(variants).where(eq(variants.sku, "SHOP-mono")))[0].id;
  Object.assign(process.env, live);
  await db.update(providers).set({ code: "supplier-uji" }).where(eq(providers.code, "demo"));
  await ensureLiveMethods(db);
});
after(async () => { globalThis.fetch = realFetch; await close(); });
beforeEach(async () => {
  Object.assign(process.env, live);
  await db.execute(sql`truncate shop_orders, shop_payment_webhooks cascade`);
  await db.update(methods).set({ isActive: true }).where(eq(methods.id, (await qris()).id));
  bills.clear(); change = {}; code = 123;
});

test("live QRIS starts switched off and survives a restart without DOKU keys", async () => {
  await db.delete(methods).where(eq(methods.id, (await qris()).id));
  await ensureLiveMethods(db);
  assert.equal((await qris()).isActive, false);
  assert.deepEqual(await listed(), []);
  await db.update(methods).set({ isActive: true }).where(eq(methods.id, (await qris()).id));
  await ensureLiveMethods(db);
  assert.deepEqual(await listed(), ["QRIS (ditambah kode unik)"]);
  assert.equal(liveGatewayConfigured(), true);
});

test("the buyer total includes the unique code, and a paid order waits for an admin with balanced books", async () => {
  const p = await buy();
  assert.deepEqual([p.paymentGateway, p.totalAmount, (await order()).grandTotal, (await order()).origin], ["qiospay-live", "129123", "129123", "LIVE"]);
  pay(p.merchantReference!);
  await due(); await sweep(db);
  const o = await order(), [job] = await db.select().from(providerOrders);
  assert.deepEqual([o.status, o.paymentStatus, o.grandTotal, job.status, job.purchaseStartedAt], ["MANUAL_REVIEW", "PAID", "129123", "REVIEW", null]);
  const lines = await db.select().from(journalLines);
  const sum = (side: "debit" | "credit") => lines.reduce((n, l) => n + BigInt(l[side]), BigInt(0));
  assert.ok(lines.length > 0);
  assert.equal(sum("debit"), sum("credit"));
});

test("a retry gets a fresh unique code instead of adding to the old one", async () => {
  const p = await buy();
  Object.assign(bills.get(p.merchantReference!)!, { status: "expired" });
  await due(); await sweep(db);
  assert.equal((await order()).status, "EXPIRED");
  code = 45;
  const next = await retryPayment(db, buyer.id, p.orderId, { idempotencyKey: randomUUID(), paymentMethodId: (await qris()).id });
  assert.deepEqual([next.totalAmount, (await order()).grandTotal], ["129045", "129045"]);
});

test("bills held by QiosPay, test bills and oversized codes never reach the buyer", async () => {
  for (const [bad, error] of [[{ channel: "platform" }, /METHOD_UNAVAILABLE/], [{ channel: undefined }, /METHOD_UNAVAILABLE/], [{ mode: "test" }, /MISMATCH/]] as const) {
    change = bad;
    await assert.rejects(buy(), error);
  }
  change = {}; code = 5000;
  await assert.rejects(buy(), /MISMATCH/);
  assert.equal((await db.select().from(payments)).some(p => p.paymentUrl), false);
});

test("the shop shows the QR only when its locked amount matches the bill", async () => {
  const p = await buy();
  assert.equal(p.qrCode, qr(129123));
  const view = await (await app.request("/shop/payments/" + p.id, { headers: { "x-actor": "buyer" } })).text();
  assert.ok(view.includes(qr(129123)));
  for (const bad of [qr(129000), qr(129123).slice(0, -3), "bukan qris", null]) {
    change = { qris_content: bad };
    const next = await buy();
    assert.deepEqual([next.status, next.qrCode], ["PENDING", null]);
    assert.ok(next.paymentUrl);
  }
  assert.equal(qrisAmount(tag("54", "4615.00")), 4615);
});

test("live notifications settle, and sandbox ones never do", async () => {
  const p = await buy(), ref = p.merchantReference!;
  pay(ref);
  const send = (body: object, headers: Record<string, string> = {}, route = "qiospay-live") => {
    const raw = JSON.stringify(body), t = Math.floor(Date.now() / 1000), v1 = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
    return app.request("/shop/payments/webhooks/" + route, { method: "POST", body: raw, headers: { "X-QiosPay-Signature": `t=${t},v1=${v1}`, ...headers } });
  };
  const good = { event: "invoice.paid", data: bills.get(ref)! };
  assert.equal((await send(good, { "X-QiosPay-Mode": "test" })).status, 401);
  assert.equal((await send({ ...good, mode: "test" })).status, 401);
  assert.equal((await send(good, {}, "qiospay")).status, 404);
  assert.equal((await order()).status, "WAITING_PAYMENT");
  assert.equal((await send(good)).status, 200);
  assert.equal((await order()).paymentStatus, "PAID");
});

test("switching payments off stops new orders but still settles open ones", async () => {
  const p = await buy();
  process.env.SHOP_ALLOW_PAYMENT = "false";
  assert.deepEqual(await listed(), []);
  await assert.rejects(buy(), /METHOD_UNAVAILABLE/);
  pay(p.merchantReference!);
  await due(); await sweep(db);
  assert.equal((await order()).paymentStatus, "PAID");
});

test("unsafe live settings are refused", () => {
  assert.doesNotThrow(() => assertShopConfig(live));
  assert.throws(() => assertShopConfig({ ...live, QIOSPAY_PRIVATE_KEY: "" }), /QIOSPAY_INCOMPLETE/);
  assert.throws(() => assertShopConfig({ ...live, QIOSPAY_API_KEY: "", QIOSPAY_PRIVATE_KEY: "" }), /QIOSPAY_PRIVATE_KEY/);
  assert.throws(() => assertShopConfig({ ...live, QIOSPAY_API_KEY: "qp_test_x" }), /QIOSPAY_KEY_NOT_LIVE/);
  assert.throws(() => assertShopConfig({ ...live, QIOSPAY_SANDBOX_API_KEY: "qp_test_x", QIOSPAY_SANDBOX_SECRET: secret }), /QIOSPAY_KEYS_REUSED/);
  assert.deepEqual([gatewayAvailable("qiospay-live", true), gatewayAvailable("qiospay", false), gatewayAvailable("qiospay-live", false)], [false, false, true]);
  process.env.NODE_ENV = "development";
  assert.throws(() => gateway(db, "qiospay-live"), /DISABLED/);
});

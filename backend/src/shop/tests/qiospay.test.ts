import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { createInvoice } from "../billing/checkout.js";
import { gateway } from "../billing/gateway.js";
import { reconcile, sweep } from "../billing/reconcile.js";
import { billingRoutes } from "../billing/routes.js";
import { seedBilling } from "../billing/seed.js";
import { assertShopConfig, guardEffect } from "../config.js";
import { seedShop } from "../seed.js";
import { testDatabase } from "./database.js";

const { db, migrate, close } = await testDatabase();
const { gateways, methods, orders, payments, variants, webhooks } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" };
const key = "qp_test_" + randomBytes(12).toString("hex"), secret = "whsec_" + randomBytes(16).toString("hex");
Object.assign(process.env, { NODE_ENV: "test", SHOP_DEMO: "true", SHOP_ENCRYPTION_KEY: randomBytes(32).toString("hex"), SHOP_MOCK_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
  QIOSPAY_SANDBOX_API_KEY: key, QIOSPAY_SANDBOX_SECRET: secret, SHOP_STOREFRONT_URL: "https://shop.example.org" });
const app = billingRoutes(db, async h => h.get("x-actor") === "buyer" ? buyer : null);

// QiosPay tiruan menurut dokumentasi. order_id yang sama mengembalikan tagihan yang sama.
type Bill = Record<string, unknown> & { id: string; ref_id: string; status: string; amount: number };
const bills = new Map<string, Bill>(), created: Record<string, any>[] = [];
let mode: "ok" | "lost" | "denied" | "hijack" | "total" | "platform" = "ok";
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string, init: RequestInit) => {
  const url = new URL(input);
  assert.equal(url.origin, "https://my.qiospay.com");
  assert.equal(new Headers(init.headers).get("x-api-key"), key);
  if (mode === "denied") return Response.json({ error: { code: "UNAUTHORIZED", message: "x" } }, { status: 401 });
  if (init.method === "POST") {
    assert.equal(url.pathname, "/v1/invoices");
    const body = JSON.parse(init.body as string);
    let bill = bills.get(body.order_id);
    if (!bill) {
      created.push(body);
      const id = randomUUID();
      bill = { id, mode: "test", channel: mode === "platform" ? "platform" : "personal", ref_id: body.order_id, status: "pending", amount: body.amount, unique_code: 123, total_amount: body.amount + (mode === "total" ? 999 : 123),
        pay_url: (mode === "hijack" ? "https://my.qiospay.com.evil.example/pay/" : "https://my.qiospay.com/pay/") + id, qris_content: "QIOSPAY-SANDBOX:" + id };
      bills.set(body.order_id, bill);
    }
    if (mode === "lost") throw new TypeError("fetch failed");
    return Response.json({ data: bill }, { status: 201 });
  }
  // Server asli menjawab 404 untuk order_id berbentuk UUID, jadi hanya ID tagihan yang dikenali.
  const bill = [...bills.values()].find(b => url.pathname === "/v1/invoices/" + b.id);
  return bill ? Response.json({ data: bill }) : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 });
}) as typeof fetch;

let variantId: number, methodId: number;
before(async () => {
  await migrate("src/db/migrations");
  await db.insert(schema.user).values([buyer]);
  await seedShop(db); await seedBilling(db); await seedBilling(db);
  variantId = (await db.select().from(variants).where(eq(variants.sku, "SHOP-mono")))[0].id;
  const found = await db.select({ id: methods.id }).from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId)).where(and(eq(gateways.code, "qiospay"), eq(methods.code, "QRIS")));
  assert.equal(found.length, 1);
  methodId = found[0].id;
});
after(async () => { globalThis.fetch = realFetch; await close(); });
beforeEach(async () => {
  await db.execute(sql`truncate shop_orders, shop_payment_webhooks cascade`);
  bills.clear(); created.length = 0; mode = "ok";
});
const input = () => ({ idempotencyKey: randomUUID(), paymentMethodId: methodId, lines: [{ productVariantId: variantId, quantity: 1 }] });
const pay = (ref: string, change: object = {}) => Object.assign(bills.get(ref)!, { status: "paid", paid_at: new Date().toISOString(), paid_by: "NAMA PEMBAYAR" }, change);
const order = async () => (await db.select().from(orders))[0];
async function send(body: object, o: { secret?: string; at?: number; mode?: string; signed?: string } = {}) {
  const raw = JSON.stringify(body), t = o.at ?? Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", o.secret ?? secret).update(`${t}.${o.signed ?? raw}`).digest("hex");
  return app.request("/shop/payments/webhooks/qiospay", { method: "POST", body: raw, headers: { "X-QiosPay-Signature": `t=${t},v1=${v1}`, "X-QiosPay-Mode": o.mode ?? "test", "X-QiosPay-Delivery": randomUUID() } });
}
const notice = (ref: string, change: object = {}) => ({ event: "invoice.paid", mode: "test", data: { ...bills.get(ref)!, status: "paid", ...change } });

test("checkout opens the hosted page, shows the exact total, and sends no buyer data", async () => {
  const p = await createInvoice(db, buyer, input());
  assert.equal(p.status, "PENDING");
  assert.deepEqual([p.totalAmount, p.customerFee, p.netAmount], ["129123", "123", "128563"]);
  assert.deepEqual([(await order()).grandTotal, (await order()).customerFee], ["129123", "123"]);
  assert.match(p.paymentUrl!, /^https:\/\/my\.qiospay\.com\/pay\//);
  assert.match(p.paymentInstructions!, /Rp129\.123.*Rp123/);
  assert.match(p.qrCode!, /^QIOSPAY-SANDBOX:/);
  assert.equal(created[0].amount, 129000);
  assert.equal(created[0].expired_menit, 60);
  assert.equal(created[0].redirect_url, "https://shop.example.org/payment/" + (await order()).invoiceNumber);
  assert.doesNotMatch(JSON.stringify(created[0]), /buyer/i);
  const view = await (await app.request("/shop/payments/" + p.id, { headers: { "x-actor": "buyer" } })).text();
  assert.match(view, /my\.qiospay\.com\/pay/);
  assert.equal(view.includes(key) || view.includes(secret), false);
  assert.equal((await reconcile(db, p, "test")).status, "PENDING");
});

test("a lost response reuses the first bill, and a foreign link or wrong total is refused", async () => {
  mode = "lost";
  const dto = input();
  await assert.rejects(createInvoice(db, buyer, dto), /GATEWAY_TIMEOUT/);
  mode = "ok";
  assert.equal((await createInvoice(db, buyer, dto)).status, "PENDING");
  assert.equal(created.length, 1);
  for (const [bad, error] of [["hijack", /MISMATCH/], ["total", /MISMATCH/], ["denied", /GATEWAY_TIMEOUT/], ["platform", /METHOD_UNAVAILABLE/]] as const) {
    mode = bad;
    await assert.rejects(createInvoice(db, buyer, input()), error);
  }
});

test("only a signed, fresh sandbox event settles the order, and only once", async () => {
  const p = await createInvoice(db, buyer, input()), ref = p.merchantReference!;
  pay(ref);
  const good = notice(ref);
  for (const bad of [{ secret: "whsec_live" }, { mode: "live" }, { signed: "{}" }, { at: Math.floor(Date.now() / 1000) - 900 }]) {
    assert.equal((await send(good, bad)).status, 401);
  }
  assert.equal((await order()).status, "WAITING_PAYMENT");
  const sent = await Promise.all([send(good), send(good)]);
  assert.deepEqual(sent.map(r => r.status), [200, 200]);
  assert.equal((await order()).status, "PROCESSING");
  assert.equal((await db.select().from(webhooks).where(eq(webhooks.signatureValid, true))).length, 1);
  assert.doesNotMatch(JSON.stringify(await db.select().from(webhooks)), /NAMA PEMBAYAR/);
});

test("a signed claim the API does not confirm, or with another amount, pays nothing", async () => {
  const p = await createInvoice(db, buyer, input()), ref = p.merchantReference!;
  await send(notice(ref));
  assert.equal((await order()).paidAt, null);
  assert.equal((await db.select().from(webhooks))[0].processingStatus, "DONE");
  await send({ ...notice(ref, { total_amount: 1 }), event: "invoice.expired" });
  assert.equal((await db.select().from(webhooks).where(eq(webhooks.errorMessage, "MISMATCH"))).length, 1);
  pay(ref, { total_amount: 1000 });
  await assert.rejects(reconcile(db, p, "test"), /MISMATCH/);
  assert.equal((await order()).paidAt, null);
});

test("the connection test is answered but stored nowhere, and still needs a signature", async () => {
  const res = await send({ event: "ping" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { duplicate: false, status: "IGNORED" });
  assert.equal((await db.select().from(webhooks)).length, 0);
  assert.equal((await send({ event: "ping" }, { secret: "x" })).status, 401);
});

test("polling settles without a webhook, and expired or cancelled bills close the order", async () => {
  const p = await createInvoice(db, buyer, input());
  pay(p.merchantReference!);
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "PROCESSING");
  for (const [remote, local] of [["expired", "EXPIRED"], ["cancelled", "CANCELLED"]]) {
    await db.execute(sql`truncate shop_orders cascade`);
    const next = await createInvoice(db, buyer, input());
    bills.get(next.merchantReference!)!.status = remote;
    await reconcile(db, next, "test");
    assert.equal((await order()).status, local);
  }
});

test("QiosPay stays off outside demo mode, without both keys, and with a live key", async () => {
  assertShopConfig();
  assert.throws(() => guardEffect("payment", "LIVE", "sandbox"), /EFFECT_BLOCKED/);
  try {
    process.env.QIOSPAY_SANDBOX_API_KEY = "qp_live_x";
    assert.throws(() => assertShopConfig(), /QIOSPAY_SANDBOX_KEY_NOT_TEST/);
    assert.throws(() => gateway(db, "qiospay"), /DISABLED/);
    process.env.QIOSPAY_SANDBOX_API_KEY = "";
    assert.throws(() => assertShopConfig(), /QIOSPAY_SANDBOX_INCOMPLETE/);
    process.env.QIOSPAY_SANDBOX_API_KEY = key;
    process.env.NODE_ENV = "production";
    assert.throws(() => gateway(db, "qiospay"), /DISABLED/);
  } finally { Object.assign(process.env, { NODE_ENV: "test", QIOSPAY_SANDBOX_API_KEY: key }); }
});

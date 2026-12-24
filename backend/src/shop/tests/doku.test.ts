import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { createInvoice, retryPayment } from "../billing/checkout.js";
import { gateway } from "../billing/gateway.js";
import { reconcile, sweep } from "../billing/reconcile.js";
import { requestRefund } from "../billing/refunds.js";
import { billingRoutes } from "../billing/routes.js";
import { seedBilling } from "../billing/seed.js";
import { assertShopConfig, guardEffect } from "../config.js";
import { seedShop } from "../seed.js";
import { testDatabase } from "./database.js";

const { db, migrate, close } = await testDatabase();
const { gateways, methods, orders, payments, providerOrders, variants, webhooks } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" };
const client = "BRN-TEST-1", secret = "SK-" + randomBytes(12).toString("hex"), path = "/api/shop/payments/webhooks/doku";
Object.assign(process.env, { NODE_ENV: "test", SHOP_DEMO: "true", SHOP_ENCRYPTION_KEY: randomBytes(32).toString("hex"), SHOP_MOCK_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
  DOKU_SANDBOX_CLIENT_ID: client, DOKU_SANDBOX_SECRET_KEY: secret, SHOP_STOREFRONT_URL: "https://shop.example.org" });
const app = billingRoutes(db, async h => h.get("x-actor") === "buyer" ? buyer : null);

/** Ditulis ulang dari dokumentasi, terpisah dari kode yang diuji. */
function sign(h: { id: string; at: string }, target: string, body?: string) {
  const text = `Client-Id:${client}\nRequest-Id:${h.id}\nRequest-Timestamp:${h.at}\nRequest-Target:${target}`
    + (body === undefined ? "" : `\nDigest:${createHash("sha256").update(body).digest("base64")}`);
  return "HMACSHA256=" + createHmac("sha256", secret).update(text).digest("base64");
}

// DOKU tiruan. Request-Id yang sama mengembalikan balasan pertama dengan status 409.
type Sale = { amount: unknown; status?: string; date?: string };
const sales = new Map<string, Sale>(), replies = new Map<string, { sent: string; reply: object }>(), created: Record<string, any>[] = [];
let mode: "ok" | "lost" | "denied" | "hijack" = "ok", reads = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string, init: RequestInit) => {
  const url = new URL(input), h = new Headers(init.headers), body = init.body as string | undefined;
  assert.equal(url.origin, "https://api-sandbox.doku.com");
  assert.match(h.get("request-timestamp")!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(h.get("client-id"), client);
  assert.equal(h.get("signature"), sign({ id: h.get("request-id")!, at: h.get("request-timestamp")! }, url.pathname, body));
  if (mode === "denied") return Response.json({ error_messages: ["invalid signature"] }, { status: 401 });
  if (body) {
    const id = h.get("request-id")!, known = replies.get(id);
    if (known) { assert.equal(body, known.sent); return Response.json(known.reply, { status: 409 }); }
    const data = JSON.parse(body), ref = data.order.invoice_number;
    created.push(data);
    sales.set(ref, { amount: data.order.amount });
    const reply = { message: ["SUCCESS"], response: { order: { amount: String(data.order.amount), invoice_number: ref, currency: "IDR" },
      payment: { url: mode === "hijack" ? "https://doku.com.evil.example/x" : "https://sandbox.doku.com/checkout-link-v2/" + ref } } };
    replies.set(id, { sent: body, reply });
    if (mode === "lost") throw new TypeError("fetch failed");
    return Response.json(reply);
  }
  reads++;
  const ref = url.pathname.replace("/orders/v1/status/", ""), sale = sales.get(ref);
  if (!sale?.status) return Response.json({ message: ["Not Found"] }, { status: 404 });
  return Response.json({ order: { invoice_number: ref, amount: sale.amount }, transaction: { status: sale.status, date: sale.date }, channel: { id: "QRIS" } });
}) as typeof fetch;

let variantId: number, methodId: number;
before(async () => {
  await migrate("src/db/migrations");
  await db.insert(schema.user).values([buyer]);
  await seedShop(db); await seedBilling(db); await seedBilling(db);
  variantId = (await db.select().from(variants).where(eq(variants.sku, "SHOP-mono")))[0].id;
  methodId = (await db.select({ id: methods.id }).from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId)).where(and(eq(gateways.code, "doku"), eq(methods.code, "QRIS"))))[0].id;
});
after(async () => { globalThis.fetch = realFetch; await close(); });
beforeEach(async () => {
  await db.execute(sql`truncate shop_orders, shop_payment_webhooks cascade`);
  sales.clear(); replies.clear(); created.length = 0; mode = "ok"; reads = 0;
});
const input = () => ({ idempotencyKey: randomUUID(), paymentMethodId: methodId, lines: [{ productVariantId: variantId, quantity: 1 }] });
const now = () => new Date().toISOString().replace(/\.\d+Z/, "Z");
const paid = (ref: string, change: Partial<Sale> = {}) => sales.set(ref, { ...sales.get(ref)!, status: "SUCCESS", date: now(), ...change });
const order = async () => (await db.select().from(orders))[0];
const payment = async () => (await db.select().from(payments).orderBy(payments.id))[0];
async function notify(ref: string, o: { status?: string; amount?: unknown; id?: string; at?: string; target?: string; signature?: string; client?: string } = {}) {
  const body = JSON.stringify({ order: { invoice_number: ref, amount: o.amount ?? 129000 }, transaction: { status: o.status ?? "SUCCESS", date: now(), original_request_id: "1" }, channel: { id: "QRIS" }, new_field: { a: 1 } });
  const h = { id: o.id ?? randomUUID(), at: o.at ?? now() };
  return app.request("/shop/payments/webhooks/doku", { method: "POST", body, headers: { "Client-Id": o.client ?? client, "Request-Id": h.id, "Request-Timestamp": h.at,
    Signature: o.signature ?? sign(h, o.target ?? path, body) } });
}

test("DOKU checkout opens a hosted payment and only exposes it to the buyer", async () => {
  const p = await createInvoice(db, buyer, input());
  assert.equal(p.status, "PENDING");
  assert.equal(p.paymentUrl, "https://sandbox.doku.com/checkout-link-v2/" + p.merchantReference);
  assert.equal(created[0].order.amount, 129000);
  assert.equal(created[0].order.callback_url, "https://shop.example.org/payment/" + (await order()).invoiceNumber);
  assert.deepEqual(created[0].payment, { payment_due_date: 60, payment_method_types: ["QRIS"] });
  assert.doesNotMatch(JSON.stringify(created[0]), /buyer/i);
  const res = await app.request("/shop/payments/" + p.id, { headers: { "x-actor": "buyer" } });
  const view = JSON.stringify(await res.json());
  assert.match(view, /checkout-link-v2/);
  assert.match(view, /"canCancel":false/);
  assert.equal(view.includes(secret) || view.includes(client), false);
  // Belum memilih kanal di halaman DOKU dijawab 404, artinya masih menunggu.
  assert.equal((await reconcile(db, p, "test")).status, "PENDING");
  await assert.rejects(reconcile(db, p, "cancel", true), /INVALID_STATE/);
});

test("a lost create response is replayed with the same request instead of a second payment", async () => {
  mode = "lost";
  const dto = input();
  await assert.rejects(createInvoice(db, buyer, dto), /GATEWAY_TIMEOUT/);
  assert.equal((await payment()).status, "CREATED");
  mode = "ok";
  const p = await createInvoice(db, buyer, dto);
  assert.equal(p.status, "PENDING");
  assert.equal(created.length, 1);
});

test("a payment link outside DOKU is refused and rejected credentials never leave an order waiting forever", async () => {
  mode = "hijack";
  await assert.rejects(createInvoice(db, buyer, input()), /MISMATCH/);
  await db.execute(sql`truncate shop_orders cascade`);
  mode = "denied";
  await assert.rejects(createInvoice(db, buyer, input()), /GATEWAY_TIMEOUT/);
  await db.update(payments).set({ expiredAt: new Date(Date.now() - 1000), nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "EXPIRED");
});

test("signed notification settles once, and forged, stale, foreign or altered ones do nothing", async () => {
  const p = await createInvoice(db, buyer, input()), ref = p.merchantReference!;
  paid(ref);
  for (const bad of [{ signature: "HMACSHA256=" + randomBytes(32).toString("base64") }, { client: "BRN-OTHER" }, { target: "/api/other" }, { at: "2020-08-11T08:45:42Z" }]) {
    assert.notEqual((await notify(ref, bad)).status, 200);
  }
  assert.equal((await order()).status, "WAITING_PAYMENT");
  await notify(ref, { amount: 1 });
  assert.equal((await order()).status, "WAITING_PAYMENT");
  assert.equal((await db.select().from(webhooks).where(eq(webhooks.errorMessage, "MISMATCH"))).length, 1);
  const id = randomUUID();
  const sent = await Promise.all([notify(ref, { id }), notify(ref, { id })]);
  assert.deepEqual(sent.map(r => r.status), [200, 200]);
  assert.equal((await notify(ref)).status, 200);
  assert.equal((await order()).status, "PROCESSING");
  assert.equal((await db.select().from(providerOrders).where(eq(providerOrders.status, "READY"))).length, 1);
  const settled = await payment();
  assert.equal(settled.status, "PAID");
  await assert.rejects(requestRefund(db, "admin", { paymentId: p.id, idempotencyKey: randomUUID(), amount: settled.totalAmount!, reason: "Uji refund" }), /INVALID_STATE|CAPABILITY_UNAVAILABLE/);
});

test("a notification ahead of the status API is retried and a claim the API never confirms pays nothing", async () => {
  const p = await createInvoice(db, buyer, input()), ref = p.merchantReference!;
  await notify(ref);
  assert.equal((await order()).status, "WAITING_PAYMENT");
  const [event] = await db.select().from(webhooks);
  assert.equal(event.processingStatus, "RETRY");
  paid(ref, { amount: "129000.0" });
  await db.update(webhooks).set({ retryAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "PROCESSING");
});

test("failed attempts stay open, polling works without notifications, and expiry waits for late reports", async () => {
  const p = await createInvoice(db, buyer, input()), ref = p.merchantReference!;
  sales.get(ref)!.status = "FAILED";
  await notify(ref, { status: "FAILED" });
  assert.equal((await order()).status, "WAITING_PAYMENT");
  // Lewat batas waktu, tetapi masih di masa tunggu laporan.
  const expiredAt = new Date(Date.now() - 30000);
  await db.update(payments).set({ expiredAt, nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "WAITING_PAYMENT");
  paid(ref, { date: new Date(expiredAt.getTime() - 5000).toISOString() });
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "PROCESSING");
});

test("an unpaid order expires, can be retried with a new reference, and a wrong amount is never accepted", async () => {
  const p = await createInvoice(db, buyer, input());
  await db.update(payments).set({ expiredAt: new Date(Date.now() - 200000), nextCheckAt: new Date(0) });
  await sweep(db);
  assert.equal((await order()).status, "EXPIRED");
  const next = await retryPayment(db, buyer.id, p.orderId, { idempotencyKey: randomUUID(), paymentMethodId: methodId });
  assert.notEqual(next.merchantReference, p.merchantReference);
  paid(next.merchantReference!, { amount: 1000 });
  await assert.rejects(reconcile(db, next, "test"), /MISMATCH/);
  paid(next.merchantReference!, { amount: 129000.5 });
  await assert.rejects(reconcile(db, next, "test"), /MISMATCH/);
  assert.equal((await order()).paidAt, null);
});

test("DOKU stays off without both keys, outside demo mode, and for live effects", async () => {
  const listed = async () => (await (await app.request("/shop/payment-methods", { headers: { "x-actor": "buyer" } })).json() as { name: string }[]).filter(m => m.name.includes("DOKU")).length;
  assert.equal(await listed(), 7);
  guardEffect("payment", "DEMO", "sandbox");
  assert.throws(() => guardEffect("refund", "DEMO", "sandbox"), /EFFECT_BLOCKED/);
  assert.throws(() => guardEffect("purchase", "DEMO", "sandbox"), /EFFECT_BLOCKED/);
  assert.throws(() => guardEffect("payment", "LIVE", "sandbox"), /EFFECT_BLOCKED/);
  try {
    delete process.env.DOKU_SANDBOX_SECRET_KEY;
    assert.equal(await listed(), 0);
    assert.throws(() => gateway(db, "doku"), /DISABLED/);
    assert.throws(() => assertShopConfig(), /DOKU_SANDBOX_INCOMPLETE/);
    process.env.DOKU_SANDBOX_SECRET_KEY = secret;
    process.env.NODE_ENV = "production";
    assert.throws(() => gateway(db, "doku"), /DISABLED/);
  } finally { Object.assign(process.env, { NODE_ENV: "test", DOKU_SANDBOX_SECRET_KEY: secret }); }
});

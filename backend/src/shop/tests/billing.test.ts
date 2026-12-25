import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { Hono } from "hono";
import { createAuth } from "../../auth/create-auth.js";
import { createShopAuthRoutes } from "../auth-routes.js";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema/index.js";
import { testDatabase } from "./database.js";
import { demoProvider } from "../providers/demo.js";
import { seedShop } from "../seed.js";
import { workOnce } from "../fulfillment.js";
import { createInvoice, retryPayment } from "../billing/checkout.js";
import { gateway, mockSignature, type Payment } from "../billing/gateway.js";
import { calculateFee } from "../billing/money.js";
import { sendNext } from "../billing/notices.js";
import { reconcile, sweep } from "../billing/reconcile.js";
import { decideRefund, refundNext, requestRefund } from "../billing/refunds.js";
import { billingRoutes } from "../billing/routes.js";
import { seedBilling } from "../billing/seed.js";
import { simulate } from "../billing/simulator.js";

const { db, migrate: applyMigrations, close, reopen } = await testDatabase();
const { orders, payments, variants, methods, providerOrders, deliveries, mockLedger, webhooks, refunds } = schema;
const buyer = { id: "buyer", email: "buyer@example.org", name: "Buyer" };
const admin = { id: "admin", role: "admin", email: "admin@example.org", name: "Admin" };
let productVariantId: number, paymentMethodId: number;
process.env.NODE_ENV = "test";
process.env.SHOP_DEMO = "true";
process.env.SHOP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.SHOP_MOCK_WEBHOOK_SECRET = randomBytes(32).toString("hex");
const app = billingRoutes(db, async headers => {
  switch (headers.get("x-actor")) {
    case "buyer": return buyer;
    case "admin": return admin;
    default: return null;
  }
});
before(async () => {
  await applyMigrations("src/db/migrations");
  await db.insert(schema.user).values([buyer, admin]);
  await seedShop(db);
  await seedBilling(db);
  await seedBilling(db);
  productVariantId = (await db.select().from(variants).where(eq(variants.sku, "SHOP-mono")))[0].id;
  paymentMethodId = (await db.select().from(methods).where(eq(methods.code, "QRIS")))[0].id;
});
after(close);
beforeEach(async () => {
  await db.execute(sql`truncate shop_orders, shop_mock_ledger cascade`);
  await db.update(methods).set({ feeFlat: "1500" }).where(eq(methods.id, paymentMethodId));
});
const input = () => ({ idempotencyKey: randomUUID(), paymentMethodId, voucherCode: "PAWA10",
  lines: [{ productVariantId, quantity: 1 }] });
const start = () => createInvoice(db, buyer, input());
const invoice = async () => (await db.select().from(orders))[0];
const call = async (path: string, body?: object, who = "buyer", method = body ? "POST" : "GET") =>
  app.request(path, { method, headers: { "x-actor": who, Origin: "http://localhost:3001", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined });
const sim = (p: Payment, scenario: Parameters<typeof simulate>[2]) => simulate(db, p, scenario, buyer.id);

test("IDR fee rounding and split reconcile exactly", () => {
  const rule = { feeType: "FIXED", feeBearer: "CUSTOMER", feeFlat: "1500", feePercentage: "1.5",
    minimumAmount: "1", maximumAmount: "999999999999999999999999" } as const;
  assert.deepEqual(calculateFee("100000","10000",rule), { amount: "90000", fee: "1500", totalAmount: "91500",
    netAmount: "90000", merchantFee: "0", customerFee: "1500" });
  const split = calculateFee("100","0",{ ...rule, feeType: "FIXED_AND_PERCENTAGE", feeFlat: "1", feeBearer: "SHARED" });
  assert.equal(split.customerFee, "2");
  assert.equal(split.merchantFee, "1");
  assert.equal(calculateFee("999999999999999999","0",{ ...rule, feeType:"PERCENTAGE", feeBearer:"MERCHANT" }).merchantFee, "15000000000000000");
});

test("order tabs cover every status, count per owner and show the products", async () => {
  const p = await start();
  const list = async (tab = "") => await (await call("/shop/orders" + tab)).json() as { status: string; expiredAt: string; items: { name: string; quantity: number; delivered: number }[] }[];
  const counts = async (who = "buyer") => await (await call("/shop/order-counts", undefined, who)).json() as Record<string, number>;
  const [row] = await list();
  assert.equal(row.items.length, 1);
  assert.deepEqual([row.items[0].quantity, row.items[0].delivered], [1, 0]);
  assert.ok(row.items[0].name && row.expiredAt);
  for (const status of schema.orderStatus.enumValues) {
    await db.update(orders).set({ status }).where(eq(orders.id, p.orderId));
    const { all, ...tabs } = await counts();
    assert.equal(all, 1);
    const [match, ...rest] = Object.keys(tabs).filter(t => tabs[t]);
    assert.ok(match && !rest.length, status);
    for (const t of Object.keys(tabs)) assert.equal((await list("?tab=" + t)).length, t === match ? 1 : 0, status + " " + t);
  }
  assert.equal((await counts("admin")).all, 0);
  assert.equal((await call("/shop/orders?tab=lain")).status, 400);
  assert.equal((await call("/shop/order-counts", undefined, "none")).status, 401);
});

test("authenticated checkout, replay, strict price rejection, ownership and immutable snapshots", async () => {
  const dto = input();
  assert.equal((await call("/shop/checkout", dto, "none")).status, 401);
  assert.equal((await call("/shop/checkout", { ...dto, amount: "1" })).status, 400);
  assert.equal((await call("/shop/checkout", { ...dto, voucherCode: "unknown" })).status, 409);
  assert.equal((await call("/shop/checkout", { ...dto, lines: [{ ...dto.lines[0], price: 1 }] })).status, 400);
  const [a,b] = await Promise.all([call("/shop/checkout", dto),call("/shop/checkout", dto)]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const output = await a.json() as { invoiceNumber: string; payment: { id: number; totalAmount: string } };
  assert.equal(output.payment.totalAmount, "120500");
  assert.equal((await db.select().from(mockLedger)).length, 1);
  assert.equal((await call("/shop/orders/" + output.invoiceNumber, undefined, "admin")).status, 404);
  assert.equal((await call("/shop/payments/" + output.payment.id, undefined, "admin")).status, 404);
  assert.equal((await call("/admin/shop/payments")).status, 403);
  assert.equal((await call("/admin/shop/payment-methods/" + paymentMethodId, { feeFlat: "5555" }, "admin", "PATCH")).status, 200);
  assert.equal((await db.select().from(payments))[0].feeSnapshot?.feeFlat, "1500");
  assert.equal((await call("/shop/checkout", { ...dto, voucherCode: "" })).status, 409);
  assert.equal((await call("/shop/payment-methods").then(r => r.json()) as unknown[]).length, 14);
});

test("signature, timestamp, amount, concurrent webhook replay and recovered worker lease", async () => {
  const p = await start();
  await assert.rejects(sim(p,"INVALID_SIGNATURE"), /SIGNATURE/);
  await sim(p,"INVALID_AMOUNT");
  const invalid = await db.select().from(webhooks).orderBy(webhooks.id);
  assert.deepEqual(invalid.map(e => e.errorMessage), ["SIGNATURE", "MISMATCH"]);
  assert.equal(invalid[0].signatureValid, false);
  assert.deepEqual(invalid[0].sanitizedPayload, {});
  assert.equal((await invoice()).paymentStatus,"PENDING");
  const event = { reference: p.merchantReference, externalId: p.externalPaymentId, eventId: randomUUID(),
    amount: p.totalAmount, currency: "IDR", status: "PAID", timestamp: Date.now() };
  const send = (raw: string) => app.request("/shop/payments/webhooks/mock", { method: "POST",
    body: raw, headers: { "x-mock-signature": mockSignature(raw) } });
  assert.equal((await send(JSON.stringify({ ...event, timestamp: 1 }))).status,401);
  await send(JSON.stringify({ ...event, eventId: randomUUID() }));
  assert.equal((await invoice()).paymentStatus,"PENDING");
  await db.update(mockLedger).set({ status:"PAID", paidAt: new Date() });
  const results = await Promise.all([send(JSON.stringify(event)),send(JSON.stringify(event))]);
  assert.ok(results.every(r => r.ok));
  assert.equal((await db.select().from(webhooks).where(eq(webhooks.externalEventId, event.eventId))).length,1);
  assert.equal((await invoice()).paymentStatus,"PAID");
  const [job] = await db.select().from(providerOrders);
  await db.update(providerOrders).set({ status: "CLAIMED", claimToken: "dead", nextRetryAt: new Date(0) });
  const keys: string[] = [];
  const client = { ...demoProvider, async createOrder(data: Parameters<typeof demoProvider.createOrder>[0]) {
    keys.push(data.idempotencyKey);
    return demoProvider.createOrder(data);
  }};
  await Promise.all([workOnce(db,client),workOnce(db,client)]);
  assert.deepEqual(keys,[job.idempotencyKey]);
  assert.equal((await invoice()).status,"COMPLETED");
  await send(JSON.stringify({ ...event, eventId: randomUUID(), status:"PENDING" }));
  assert.equal(await workOnce(db,client), false);
  const mail: string[] = [];
  while (await sendNext(db, async m => { mail.push(m.text); })) { /* drain */ }
  assert.equal(new Set(mail).size,4);
  assert.equal(mail.length,4);
  assert.ok(mail.every(t => !t.includes("DEMO-1")));
});

test("expiry sweep, retry and two successful attempts only fulfill once", async () => {
  const p = await start();
  await db.update(mockLedger).set({ expires:new Date(0) });
  await db.update(payments).set({ nextCheckAt:new Date(0) });
  await sweep(db);
  assert.equal((await invoice()).status,"EXPIRED");
  const second = await retryPayment(db, buyer.id, p.orderId, { idempotencyKey:randomUUID(), paymentMethodId });
  await sim(second,"SUCCESS");
  await sim(p,"LATE");
  assert.equal((await db.select().from(payments).where(eq(payments.id,p.id)))[0].reviewReason,"DUPLICATE_PAYMENT");
  assert.equal((await report()).counts.review,1);
  const flagged = await call("/admin/shop/orders?status=MANUAL_REVIEW",undefined,"admin");
  assert.match(await flagged.text(), /"doublePaid":true/);
  await workOnce(db,demoProvider);
  assert.equal((await db.select().from(deliveries)).length,1);
  assert.equal((await invoice()).status,"COMPLETED");
});

for (const scenario of ["LATE","INSUFFICIENT_BALANCE","SUPPLIER_FAILURE"] as const) {
  test(scenario + " keeps funds paid for manual review", async () => {
    const p = await start();
    await sim(p,scenario);
    await workOnce(db,demoProvider);
    assert.equal((await invoice()).paymentStatus,"PAID");
    assert.equal((await invoice()).status,"MANUAL_REVIEW");
    assert.equal((await db.select().from(deliveries)).length,0);
  });
}

test("partial and full refunds reserve amounts under lock, idempotent retries", async () => {
  const p = await start();
  await sim(p,"SUCCESS");
  await workOnce(db,demoProvider);
  const first = { paymentId:p.id, amount:"20000", reason:"Pengembalian", idempotencyKey: randomUUID() };
  const pending = await requestRefund(db,admin.id,first);
  await requestRefund(db,admin.id,first);
  assert.equal((await db.select().from(refunds)).length,1);
  assert.equal(pending.status,"REQUESTED");
  assert.equal(await refundNext(db),false);
  const approve = (id: number) => decideRefund(db,admin.id,id,{ approve:true, note:"Disetujui" });
  assert.deepEqual((await Promise.allSettled([approve(pending.id),approve(pending.id)])).map(r => r.status).sort(),["fulfilled","rejected"]);
  await refundNext(db);
  assert.equal((await invoice()).paymentStatus,"PARTIALLY_REFUNDED");
  const more = () => requestRefund(db,admin.id,{ ...first, amount:"100500", idempotencyKey:randomUUID() });
  const results = await Promise.allSettled([more(),more()]);
  assert.equal(results.filter(r => r.status === "fulfilled").length,1);
  await approve(results.flatMap(r => r.status === "fulfilled" ? [r.value.id] : [])[0]);
  await refundNext(db);
  assert.equal((await invoice()).status,"REFUNDED");
  assert.equal(await refundNext(db),false);
  await reconcile(db,p,"scheduler");
  assert.equal((await invoice()).paymentStatus,"REFUNDED");
});

test("timeouts, retries and cancellation use remote truth, simulator fails closed in production", async () => {
  const p = await start();
  await sim(p,"TIMEOUT");
  assert.equal((await db.select().from(webhooks))[0].processingStatus,"RETRY");
  await sim(p,"PENDING");
  await db.update(webhooks).set({ retryAt:new Date(0) });
  await sweep(db);
  assert.equal((await db.select().from(webhooks).where(eq(webhooks.processingStatus,"DONE"))).length,2);
  await reconcile(db,p,"cancel",true);
  assert.equal((await invoice()).status,"CANCELLED");
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => gateway(db,"mock"), /DISABLED/);
    await assert.rejects(sim(p,"SUCCESS"), /DISABLED/);
  } finally { process.env.NODE_ENV = "test"; }
});

test("real Better Auth cookie, activation, logout before payment, server delivery and new login", async () => {
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
  process.env.BETTER_AUTH_URL = "http://localhost:4002";
  const auth = createAuth(db);
  let code = "";
  const server = new Hono();
  server.route("/api/shop/auth", createShopAuthRoutes(db, auth, async m => { code = m.text.match(/^\d{6}$/m)![0]; }));
  server.route("/api", billingRoutes(db, async headers => (await auth.api.getSession({ headers }))?.user ?? null));
  let cookie = "";
  const request = async (path: string, data?: object) => {
    const response = await server.request("http://localhost:4002/api/shop/" + path, {
      method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined,
      headers: { Cookie: cookie, Origin: "http://localhost:3001", "Content-Type": "application/json" },
    });
    if (response.headers.has("set-cookie")) cookie = response.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
    return response;
  };
  const email = "activation@example.org", password = "Test-only/123";
  assert.equal((await request("checkout", input())).status, 401);
  await request("auth/register-code", { email });
  assert.equal((await request("auth/register", { email, password, code })).status, 201);
  const [launch] = await db.select().from(variants).where(eq(variants.sku, "SHOP-launch"));
  const body = { ...input(), lines: [{ productVariantId: launch.id, quantity: 1, activationEmails: [email] }] };
  assert.equal((await request("checkout", { ...body, lines: [{ productVariantId: launch.id, quantity: 1 }] })).status,409);
  const checkout = await request("checkout", body);
  assert.equal(checkout.status,200);
  const saved = await checkout.json() as { invoiceNumber: string; payment: { id: number } };
  await request("auth/logout", {});
  const path = "orders/" + saved.invoiceNumber;
  assert.equal((await request(path)).status,401);
  const [p] = await db.select().from(payments).where(eq(payments.id, saved.payment.id));
  await sim(p,"DUPLICATE");
  assert.equal(await workOnce(db,demoProvider),true);
  await db.update(providerOrders).set({ nextRetryAt:new Date(0) });
  assert.equal(await workOnce(db,demoProvider),true);
  assert.equal((await request("auth/login", { email, password })).status, 200);
  const result = await request(path);
  assert.equal(result.status, 200);
  const detail = await result.json() as { status: string; lines: { deliveries: { activationEmail: string }[] }[] };
  assert.equal(detail.status,"COMPLETED");
  assert.equal(detail.lines[0].deliveries[0].activationEmail,email);
  assert.doesNotMatch(JSON.stringify(detail), /merchantFee|payloadEncrypted|idempotencyKey|netAmount|unitCost/);
});

test("REST simulator, failed attempt, retry replay and cancellation", async () => {
  const p = await start();
  assert.equal((await call("/shop/payments/" + p.id + "/simulate", {scenario:"FAILED"})).status,200);
  assert.equal((await invoice()).status,"FAILED");
  const path = "/shop/orders/" + p.orderId;
  const retry = { paymentMethodId, idempotencyKey: randomUUID() };
  assert.equal((await call(path + "/retry-payment", retry)).status,200);
  assert.equal((await call(path + "/retry-payment", retry)).status,200);
  assert.equal((await db.select().from(payments)).length,2);
  assert.equal((await call(path + "/cancel",{})).status,200);
  assert.equal((await invoice()).paymentStatus,"CANCELLED");
  assert.equal(await workOnce(db,demoProvider),false);
});

test("missed event reconciles on restart without a browser, checkout aggregates supplier stock", async () => {
  const [other] = await db.select().from(variants).where(eq(variants.sku, "SHOP-forma"));
  await assert.rejects(createInvoice(db,buyer,{ ...input(), lines: [
    { productVariantId, quantity: 30 }, { productVariantId: other.id, quantity:30 },
  ] }), /UNAVAILABLE/);
  const p = await start();
  await db.update(mockLedger).set({ status:"PAID", paidAt:new Date() });
  await db.update(payments).set({ nextCheckAt: new Date(0) });
  await sweep(reopen());
  assert.equal((await invoice()).paymentStatus,"PAID");
  await workOnce(db,demoProvider);
  await sim(p,"REFUNDED");
  await refundNext(db);
  assert.equal((await invoice()).status,"REFUNDED");
});

const day = () => new Date(Date.now()+28800000).toISOString().slice(0,10);
const report = async () => {
  const res = await call("/admin/shop/finance?from="+day()+"&to="+day(),undefined,"admin");
  assert.equal(res.status,200);
  return await res.json() as Awaited<ReturnType<typeof import("../admin/report.js").finance>>;
};

test("admin report separates receipts, delivery, costs, merchant fees and later refunds", async () => {
  await db.update(methods).set({ feeBearer:"MERCHANT" }).where(eq(methods.id,paymentMethodId));
  const payment = await start();
  await sim(payment,"DUPLICATE");
  const pending = await report();
  assert.equal(pending.total.receipts,"119000");
  assert.equal(pending.total.sales,"0");
  assert.equal(pending.counts.processing,1);
  await workOnce(db,demoProvider);
  const { total, accounts } = await report();
  assert.equal(total.sales,"119000");
  assert.equal(total.cost,"82500");
  assert.equal(total.profit,"35000");
  assert.equal(accounts[0].balance,"-5");
  const credit = { paymentId: payment.id, idempotencyKey: randomUUID(), amount: "20000", reason: "Refund parsial" };
  const requested = await call("/admin/shop/refunds",credit,"admin");
  assert.equal(requested.status,202);
  const { id: refundId } = await requested.json() as { id: number };
  assert.equal((await call("/admin/shop/refunds/"+refundId+"/decision",{ approve:true, note:"Disetujui" },"admin")).status,200);
  assert.equal((await report()).total.refunds,"0");
  await refundNext(db);
  const settled = await report();
  assert.equal(settled.total.refunds,"20000");
  assert.equal(settled.total.profit,"15000");
  // Tanggal order tidak lagi menentukan pengakuan. Jurnal yang sudah terposting tetap di periodenya.
  await db.update(orders).set({completedAt:new Date("2026-03-30T16:00:00.000Z")});
  assert.equal((await report()).total.sales,"99000");
  await db.update(methods).set({ feeBearer:"CUSTOMER" }).where(eq(methods.id,paymentMethodId));
});

test("finance entries are admin-only, idempotent and corrected by a single offset", async () => {
  const data = { kind:"EXPENSE", amount:"12345", category:"Server", note:"Hosting bulan ini",date:day(), idempotencyKey:randomUUID() };
  const path = "/admin/shop/entries";
  assert.equal((await call(path,data)).status,403);
  assert.equal((await call("/admin/shop/finance?from="+day()+"&to="+day())).status,403);
  assert.equal((await call(path,{ ...data, amount:"-1" },"admin")).status,400);
  const entry = await call(path,data,"admin");
  assert.equal(entry.status,201);
  const { id } = await entry.json() as { id:number };
  assert.equal((await call(path,data,"admin")).status,201);
  assert.equal((await call(path,{ ...data,amount:"23" },"admin")).status,409);
  const providerId = (await report()).accounts[0].id;
  const deposit = { kind:"TOPUP", providerId, usdt:"10.0000000001", amount:"165001", note:"Deposit demo", date:day(),idempotencyKey:randomUUID() };
  assert.equal((await call(path,deposit,"admin")).status,201);
  const r = await report();
  assert.equal(r.accounts[0].balance,deposit.usdt);
  assert.equal(r.total.profit,"-12345");
  const reason = { note:"Salah jumlah", idempotencyKey:randomUUID() };
  assert.equal((await call(path+"/"+id+"/reverse",reason,"admin")).status,201);
  assert.equal((await call(path+"/"+id+"/reverse",{...reason,idempotencyKey:randomUUID()},"admin")).status,409);
  const after = await report();
  assert.equal(after.total.profit,"0");
  assert.equal(after.adjustments.length,3);
  assert.equal((await call("/admin/shop/finance?from=2020-01-01&to=2026-09-01",undefined,"admin")).status,400);
});

test("order search, margin warning and audited price edits never expose activation data", async () => {
  const p = await start();
  const stock = await call("/admin/shop/inventory?q=Linea",undefined,"admin");
  const { rows } = await stock.json() as { rows: {id:number;source:{estimated:string}}[] };
  assert.equal(rows[0].source.estimated,"24250");
  const edit = "/admin/shop/inventory/"+rows[0].id;
  // Harga di bawah modal tersimpan sebagai keputusan admin, tetapi penjualannya diblokir.
  assert.equal((await call(edit,{ active:true,price:"10000" },"admin","PATCH")).status,200);
  const loss = await (await call("/admin/shop/inventory?q=Linea",undefined,"admin")).json() as { rows: {source:null;blocked:string}[] };
  assert.deepEqual([loss.rows[0].source,loss.rows[0].blocked],[null,"MARGIN_BLOCKED"]);
  assert.equal((await call(edit,{ active:true,price:"100000" },"buyer","PATCH")).status,403);
  assert.equal((await call(edit,{ active:true,price:"100000" },"admin","PATCH")).status,200);
  const detail = await call("/admin/shop/orders/"+p.orderId,undefined,"admin");
  assert.equal(detail.status,200);
  assert.doesNotMatch(await detail.text(),/Encrypted|credential|idempotencyKey/);
  const list = await call("/admin/shop/orders?q=buyer",undefined,"admin");
  assert.match(await list.text(),/buyer@example/);
});

test("ProdSeller admin reads are explicit, sanitized and never publish or order", async t => {
  const previous = process.env.PRODSELLER_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.PRODSELLER_API_KEY;
    else process.env.PRODSELLER_API_KEY = previous;
  });
  delete process.env.PRODSELLER_API_KEY;
  const urls: string[] = [];
  let rejected = false;
  const supplier = billingRoutes(db, async h => h.get("x-actor") === "admin" ? admin : null, async (url, init) => {
    urls.push(String(url));
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("X-API-Key"), "test-fixture");
    if (rejected) return new Response("test-fixture", { status: 401 });
    if (String(url).endsWith("/balance")) {
      return Response.json({ telegramId: 421, username: "Private", balance: "1.000067" });
    }
    return Response.json({ products: [{ id: "sku-15", name: "Sample", price: "1.05", stock: 2, inStock: true,
      requiresEmailActivation: true, delivery: { type: "custom" }, description: "Private" }] });
  });
  const path = "/admin/shop/prodseller";
  const post = (action: string, body = {}) => supplier.request((action === "configure" ? path : "/admin/shop/suppliers/prodseller") + "/" + action, {
    method: "POST", headers: { Origin: "http://localhost:3000", "x-actor": "admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const get = (query = "") => supplier.request(path + query, { headers: { "x-actor": "admin" } });
  assert.equal((await call(path, undefined, "none")).status, 401);
  assert.equal((await call("/admin/shop/suppliers/prodseller/balance", {})).status, 403);
  assert.equal((await call(path + "/configure", { active:true })).status, 403);
  assert.equal((await call("/admin/shop/suppliers/prodseller/sync", {})).status, 403);
  assert.equal((await post("balance")).status, 409);
  assert.equal((await post("configure", { active: true })).status, 200);
  assert.equal((await post("sync")).status, 409);
  process.env.PRODSELLER_API_KEY = "test-fixture";
  assert.equal((await post("balance", { url: "https://example.org" })).status, 400);
  assert.equal((await post("orders")).status, 404);
  const initial = await get();
  assert.equal(initial.headers.get("cache-control"), "no-store");
  assert.deepEqual(await initial.json(), { configured: true, active: true, sync: null, total: 0, rows: [] });
  assert.deepEqual(urls, []);
  const balance = await (await post("balance")).json() as { balance:string; checkedAt:string; resolution:string };
  assert.ok(Date.parse(balance.checkedAt));
  assert.equal(balance.balance, "1.000067");
  assert.equal(balance.resolution, "OPEN");
  assert.doesNotMatch(JSON.stringify(balance), /Private|421/);
  const before = await db.select().from(variants);
  const synced = await (await post("sync")).json() as Record<string, number>;
  assert.deepEqual([synced.totalProducts, synced.createdProducts, synced.updatedProducts], [1, 1, 0]);
  const snapshot = await (await get("?q=sku-15")).json() as { rows: { name:string; stock:number }[] };
  assert.equal(snapshot.rows[0].name, "Sample");
  assert.equal(snapshot.rows[0].stock, 2);
  assert.doesNotMatch(JSON.stringify(snapshot), /Private|test-fixture/);
  assert.deepEqual(await db.select().from(variants), before);
  assert.deepEqual(await db.select().from(orders), []);
  assert.deepEqual(urls, ["https://prodseller.com/v1/balance", "https://prodseller.com/v1/products"]);
  rejected = true;
  const failure = await post("sync");
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { error:"SUPPLIER_AUTH" });
  assert.deepEqual(await (await get()).json(), snapshot);
  assert.equal((await post("configure", { active:false })).status, 200);
  assert.equal((await post("balance")).status, 409);
  assert.equal((await post("sync")).status, 409);
  assert.equal(urls.length, 3);
});

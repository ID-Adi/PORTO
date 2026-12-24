import { and, asc, desc, eq, gt } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { configureProdSeller, readSupplier, supplierSnapshot } from "../admin/supplier.js";
import { ProviderError } from "../providers/contract.js";
import { finance, record, period, entryDto, reversalDto } from "../admin/finance.js";
import { changeVariant, detail, inventory, orderList, priceDto, queryDto, rateDto, saveRate, syncDemo } from "../admin/store.js";
import { shopOrigins } from "../../auth/create-auth.js";
import { financialAudit, gateways, methods, orders, paymentHistory, payments, refunds, variants, webhooks } from "../../db/schema/shop.js";
import { SlidingWindowRateLimiter } from "../../lib/sliding-window-rate-limit.js";
import { offer } from "../checkout.js";
import type { ShopDb } from "../database.js";
import { purchaseForOwner } from "../fulfillment.js";
import { rupiah } from "../pricing.js";
import { demoEnabled } from "../providers/index.js";
import { createDto, createInvoice, preview, previewDto, retryDto, retryPayment } from "./checkout.js";
import { gatewayAvailable, type Payment } from "./gateway.js";
import { reconcile, webhook } from "./reconcile.js";
import { refundDto, requestRefund } from "./refunds.js";
import { scenarioDto, simulate } from "./simulator.js";

type Actor = { id: string; email: string; role?: string | null };
type Identity = (headers: Headers) => Promise<Actor | null>;
const numberId = z.coerce.number().int().positive().max(2147483647);
const paging = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(1000000).default(0) });
const methodPatch = z.strictObject({
  isActive: z.boolean(), feeType: z.enum(["FIXED","PERCENTAGE","FIXED_AND_PERCENTAGE"]),
  feeBearer: z.enum(["MERCHANT","SHARED","CUSTOMER"]), feeFlat: rupiah,
  feePercentage: z.string().regex(/^\d{1,3}(\.\d{1,6})?$/), minimumAmount: rupiah, maximumAmount: rupiah,
  expirationMinutes: z.int().min(1).max(10080), sortOrder: z.int().min(0).max(9999),
}).partial().refine(x => Object.keys(x).length > 0);
const allowed = new Set(["LIMIT","METHOD_UNAVAILABLE","UNAVAILABLE","INVALID_VOUCHER","KEY_CONFLICT","INVALID_STATE",
  "ACTIVATION_EMAILS_REQUIRED","REFUND_LIMIT","MISMATCH","DUPLICATE_LINE","PRICE_CHANGED","GATEWAY_TIMEOUT"]);
const page = (c: Context) => paging.parse(c.req.query());
const id = (c: Context) => numberId.parse(c.req.param("id"));
function customerPayment(p: Payment) {
  return { id: p.id, method: p.paymentMethod, paymentMethodId: p.paymentMethodId, status: p.status,
    totalAmount: p.totalAmount, customerFee: p.customerFee, expiredAt: p.expiredAt, paidAt: p.paidAt,
    paymentInstructions: p.paymentInstructions, qrCode: p.qrCode, virtualAccountNumber: p.virtualAccountNumber,
    paymentUrl: p.paymentUrl, simulator: p.paymentGateway === "mock" && demoEnabled() };
}

export function billingRoutes(db: ShopDb, identify: Identity, supplierTransport: typeof fetch = fetch) {
  const app = new Hono<{ Variables: { actor: Actor } }>();
  const requests = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 120 });
  const writes = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 30 });
  const hooks = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 600 });
  app.onError((e, c) => {
    if (e instanceof ProviderError) {
      if (e.code === "DISABLED") return c.json({ error: "SUPPLIER_DISABLED" }, 409);
      if (e.status === 429) return c.json({ error: "SUPPLIER_LIMIT" }, 429);
      if (e.status === 401 || e.status === 403) return c.json({ error: "SUPPLIER_AUTH" }, 502);
      return c.json({ error: "SUPPLIER_UNAVAILABLE" }, 502);
    }
    const key = e.message;
    if (key === "NOT_FOUND" || key === "DISABLED") return c.json({ error: "NOT_FOUND" }, 404);
    if (key === "SIGNATURE" || key === "STALE") return c.json({ error: key }, 401);
    if (e instanceof z.ZodError || e instanceof SyntaxError) return c.json({ error: "INVALID_INPUT" }, 400);
    if (allowed.has(key)) return c.json({ error: key }, 409);
    return c.json({ error: "UNAVAILABLE" }, 503);
  });

  app.post("/shop/payments/webhooks/:gateway", bodyLimit({ maxSize: 32768 }), async c => {
    if (!hooks.hit("inbound")) return c.json({ error: "LIMIT" }, 429);
    return c.json(await webhook(db, c.req.param("gateway"), await c.req.text(), c.req.raw.headers));
  });
  for (const path of ["/shop/*", "/admin/shop/*"]) {
    app.use(path, bodyLimit({ maxSize: 65536 }), async (c, next) => {
      c.header("Cache-Control", "no-store");
      const origin = c.req.header("Origin");
      const admin = path.startsWith("/admin");
      const origins = admin ? [...shopOrigins, "https://pawa.my.id",
        ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:3000"]), ...(process.env.FRONTEND_URL ?? "").split(",").map(s => s.trim())] : shopOrigins;
      if ((origin || c.req.method !== "GET") && (!origin || !origins.includes(origin))) return c.json({ error: "FORBIDDEN" }, 403);
      if (c.req.method !== "GET" && c.req.header("Content-Type")?.split(";")[0] !== "application/json") {
        return c.json({ error: "JSON_REQUIRED" }, 415);
      }
      const actor = await identify(c.req.raw.headers);
      if (!actor) return c.json({ error: "UNAUTHORIZED" }, 401);
      if (admin && actor.role !== "admin" && actor.email !== process.env.ADMIN_EMAIL) return c.json({ error: "FORBIDDEN" }, 403);
      if (!requests.hit(actor.id) || (c.req.method !== "GET" && !writes.hit(actor.id))) return c.json({ error: "LIMIT" }, 429);
      c.set("actor", actor);
      await next();
    });
  }
  async function lookup(paymentId: number, owner?: string) {
    const [row] = await db.select({ p: payments, order: orders }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(eq(payments.id, paymentId), owner === undefined ? undefined : eq(orders.customerId, owner)));
    if (!row) throw Error("NOT_FOUND");
    return row;
  }
  async function result(p: Payment) {
    const [order] = await db.select().from(orders).where(eq(orders.id, p.orderId));
    return { invoiceNumber: order.invoiceNumber, orderId: p.orderId, payment: customerPayment(p), serverTime: new Date() };
  }
  app.get("/shop/payment-methods", async c => {
    const list = await db.select({ gatewayCode: gateways.code, sandbox: gateways.isSandbox, id: methods.id, name: methods.name, category: methods.category, logo: methods.logo,
      minimumAmount: methods.minimumAmount, maximumAmount: methods.maximumAmount, expirationMinutes: methods.expirationMinutes })
      .from(methods).innerJoin(gateways, eq(gateways.id, methods.paymentGatewayId))
      .where(and(eq(gateways.isActive, true), eq(methods.isActive, true)))
      .orderBy(gateways.priority, methods.sortOrder);
    return c.json(list.flatMap(({ gatewayCode, sandbox, ...method }) => gatewayAvailable(gatewayCode, sandbox) ? [method] : []));
  });
  app.get("/shop/variants", async c => {
    const after = z.coerce.number().int().nonnegative().default(0).parse(c.req.query("after"));
    const ids = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.isActive, true), gt(variants.id, after)))
      .orderBy(asc(variants.id)).limit(100);
    const rows = [];
    for (const { id } of ids) {
      try {
        const item = await offer(db, id, 1);
        rows.push({ id, slug: item.product.slug, name: item.product.name, variant: item.variant.name, price: item.unitPrice,
          requiresEmailActivation: item.supply.requiresEmailActivation });
      } catch (e) {
        if (!(e instanceof Error && ["UNAVAILABLE","RATE_REQUIRED"].includes(e.message))) throw e;
      }
    }
    return c.json({ rows, after: ids.length === 100 ? ids.at(-1)?.id : null });
  });
  app.post("/shop/checkout/preview", async c => c.json(await preview(db, previewDto.parse(await c.req.json()))));
  app.post("/shop/checkout", async c => c.json(await result(await createInvoice(db, c.get("actor"), createDto.parse(await c.req.json())))));
  app.get("/shop/orders", async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select({ id: orders.id, invoiceNumber: orders.invoiceNumber, createdAt: orders.createdAt,
      total: orders.grandTotal, status: orders.status, paymentStatus: orders.paymentStatus })
      .from(orders).where(eq(orders.customerId, c.get("actor").id)).orderBy(desc(orders.id)).limit(limit).offset(offset));
  });
  app.get("/shop/orders/:invoiceNumber", async c => {
    const invoice = z.string().max(64).parse(c.req.param("invoiceNumber"));
    const info = await purchaseForOwner(db, c.get("actor").id, invoice);
    if (!info) throw Error("NOT_FOUND");
    const list = await db.select().from(payments).where(eq(payments.orderId, info.id)).orderBy(desc(payments.id));
    const main = list.find(p => p.accepted) ?? list[0];
    const credits = await db.select({ amount: refunds.amount, status: refunds.status }).from(refunds).where(eq(refunds.orderId, info.id));
    return c.json({ ...info, refunds: credits, payment: main ? customerPayment(main) : null, serverTime: new Date() });
  });
  app.get("/shop/payments/:id", async c => c.json(await result((await lookup(id(c), c.get("actor").id)).p)));
  app.post("/shop/payments/:id/check-status", async c => {
    const { p } = await lookup(id(c), c.get("actor").id);
    return c.json(await result(await reconcile(db, p, "customer")));
  });
  app.post("/shop/orders/:id/retry-payment", async c => c.json(await result(
    await retryPayment(db, c.get("actor").id, id(c), retryDto.parse(await c.req.json())))));
  app.post("/shop/orders/:id/cancel", async c => {
    const [found] = await db.select({ p: payments }).from(orders).innerJoin(payments, eq(orders.id, payments.orderId))
      .where(and(eq(orders.id, id(c)), eq(orders.customerId, c.get("actor").id), eq(orders.status, "WAITING_PAYMENT")))
      .orderBy(desc(payments.id)).limit(1);
    if (!found) throw Error("NOT_FOUND");
    return c.json(await result(await reconcile(db, found.p, "cancel", true)));
  });
  if (demoEnabled()) app.post("/shop/payments/:id/simulate", async c => {
    const actor = c.get("actor");
    const { p } = await lookup(id(c), actor.id);
    const { scenario } = z.strictObject({ scenario: scenarioDto }).parse(await c.req.json());
    return c.json(await simulate(db, p, scenario, actor.id));
  });

  app.get("/admin/shop/finance", async c => c.json(await finance(db, period.parse(c.req.query()))));
  app.post("/admin/shop/entries", async c =>
    c.json(await record(db,c.get("actor").id,entryDto.parse(await c.req.json())),201));
  app.post("/admin/shop/entries/:id/reverse", async c =>
    c.json(await record(db,c.get("actor").id,{ ...reversalDto.parse(await c.req.json()), reversalOf:id(c) }),201));
  app.get("/admin/shop/orders", async c => c.json(await orderList(db,queryDto.parse(c.req.query()))));
  app.get("/admin/shop/orders/:id", async c => c.json(await detail(db,id(c))));
  app.get("/admin/shop/inventory", async c => {
    const { q, offset } = queryDto.parse(c.req.query());
    return c.json(await inventory(db,q,offset));
  });
  app.patch("/admin/shop/inventory/:id", async c =>
    c.json(await changeVariant(db,c.get("actor").id,id(c),priceDto.parse(await c.req.json()))));
  app.post("/admin/shop/rates", async c =>
    c.json(await saveRate(db,c.get("actor").id,rateDto.parse(await c.req.json()).rate)));
  app.get("/admin/shop/prodseller", async c => {
    const { q, offset } = queryDto.parse(c.req.query());
    return c.json(await supplierSnapshot(db, q, offset));
  });
  app.post("/admin/shop/prodseller/configure", async c => {
    const { active } = z.strictObject({ active: z.boolean() }).parse(await c.req.json());
    return c.json(await configureProdSeller(db, active));
  });
  for (const action of ["balance", "sync"] as const) {
    app.post("/admin/shop/prodseller/" + action, async c => {
      z.strictObject({}).parse(await c.req.json());
      return c.json(await readSupplier(db, action, supplierTransport));
    });
  }
  app.post("/admin/shop/sync-demo", async c => c.json(await syncDemo(db)));
  app.get("/admin/shop/payments", async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(payments).orderBy(desc(payments.id)).limit(limit).offset(offset));
  });
  app.get("/admin/shop/payments/:id", async c => {
    const { p } = await lookup(id(c));
    const history = await db.select().from(paymentHistory).where(eq(paymentHistory.paymentId, p.id)).orderBy(paymentHistory.id);
    return c.json({ payment: p, history });
  });
  app.get("/admin/shop/payment-methods", async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(methods).orderBy(methods.sortOrder, methods.id).limit(limit).offset(offset));
  });
  app.patch("/admin/shop/payment-methods/:id", async c => {
    const patch = methodPatch.parse(await c.req.json());
    return c.json(await db.transaction(async tx => {
      const [before] = await tx.select().from(methods).where(eq(methods.id, id(c))).for("update");
      if (!before) throw Error("NOT_FOUND");
      const m = { ...before, ...patch };
      if (BigInt(m.minimumAmount) < BigInt(1) || BigInt(m.maximumAmount) < BigInt(m.minimumAmount) ||
          !/^(?:0*\d{1,2}(?:\.\d+)?|100(?:\.0+)?)$/.test(m.feePercentage)) throw Error("LIMIT");
      const [after] = await tx.update(methods).set(patch).where(eq(methods.id, before.id)).returning();
      await tx.insert(financialAudit).values({ actor: c.get("actor").id, action: "METHOD_UPDATE", entity: String(before.id), details: { before, after } });
      return after;
    }));
  });
  app.post("/admin/shop/payments/:id/reconcile", async c => {
    const { p } = await lookup(id(c));
    await db.insert(financialAudit).values({ actor: c.get("actor").id, action: "RECONCILE", entity: String(p.id) });
    return c.json(await reconcile(db, p, "admin"));
  });
  app.get("/admin/shop/refunds", async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(refunds).orderBy(desc(refunds.id)).limit(limit).offset(offset));
  });
  app.post("/admin/shop/refunds", async c => c.json(await requestRefund(db, c.get("actor").id, refundDto.parse(await c.req.json())), 202));
  app.get("/admin/shop/payment-webhooks", async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(webhooks).orderBy(desc(webhooks.id)).limit(limit).offset(offset));
  });
  return app;
}

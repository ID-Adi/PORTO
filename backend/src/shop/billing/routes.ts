import { and, asc, desc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Hono, type Context, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { acknowledge, evaluateAlerts, listAlerts } from "../admin/alerts.js";
import * as goods from "../admin/catalog.js";
import { exportReport } from "../admin/export.js";
import { record, entryDto, reversalDto } from "../admin/finance.js";
import { beat, measure, operations, ready } from "../admin/operations.js";
import { createRecurring, listRecurring, recurringDto, toggleRecurring } from "../admin/recurring.js";
import { finance, journalPage, journalQuery, reportDto } from "../admin/report.js";
import { changeSettlement, createSettlement, listSettlements, receiptDto, receiveSettlement, settlementDetail, settlementDto, settlementStateDto, unsettled } from "../admin/settlement.js";
import { changeVariant, detail, inventory, orderList, priceDto, queryDto, rateDto, saveRate } from "../admin/store.js";
import { balanceDecision, balanceHistory, checkBalance, configureSupplier, liveSupplierCodes, resolveBalance, supplierCodes, supplierOverview, supplierSnapshot, syncSupplier } from "../admin/supplier.js";
import { maxDeliveryBody, openFile } from "../attachments.js";
import { ProviderError } from "../providers/contract.js";
import { shopOrigins } from "../../auth/create-auth.js";
import { financialAudit, gateways, methods, orderItems, orders, shopProducts, paymentHistory, payments, refunds, variants, webhooks } from "../../db/schema/shop.js";
import { SlidingWindowRateLimiter } from "../../lib/sliding-window-rate-limit.js";
import { ChatFeed } from "../chat.js";
import { buyerChatRoutes, staffChatRoutes } from "../chat-routes.js";
import { isBlocked, offer } from "../checkout.js";
import type { ShopDb } from "../database.js";
import { CatalogFeed } from "../live.js";
import { isManual, purchaseForOwner, resolveReview, revealDelivery, reviewDto } from "../fulfillment.js";
import { canReveal, listStaff, permissionsOf, requirePermission, saveStaff, staffDto, type Actor, type Permission } from "../permissions.js";
import { readSettings, saveSettings, settingsDto } from "../settings.js";
import * as store from "../store.js";
import { rupiah } from "../pricing.js";
import { demoEnabled } from "../providers/index.js";
import { createDto, createInvoice, createQuote, previewDto, retryDto, retryPayment } from "./checkout.js";
import { gatewayAvailable, type Payment } from "./gateway.js";
import { invoiceForOwner } from "./invoice.js";
import { reconcile, webhook } from "./reconcile.js";
import { decideRefund, decisionDto, recheckDto, recheckRefund, refundDto, requestRefund } from "./refunds.js";
import { scenarioDto, simulate } from "./simulator.js";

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
  "ACTIVATION_EMAILS_REQUIRED","REFUND_LIMIT","MISMATCH","DUPLICATE_LINE","PRICE_CHANGED","GATEWAY_TIMEOUT",
  "QUOTE_INVALID","QUOTE_EXPIRED","REFUND_ALLOCATION","REFUND_EXISTS","FOUR_EYES","CAPABILITY_UNAVAILABLE","VERSION_CONFLICT",
  "SLUG_USED","SKU_USED","ARCHIVED","CATEGORY_USED","NOT_SELLABLE","TARGET_IMPOSSIBLE","REFERENCE_REQUIRED","REFERENCE_USED","ALREADY_PURCHASED",
  "CONFIRMATION_REQUIRED","UNIT_COUNT","FILE_TYPE","FILE_SIZE","ALREADY_SETTLED","PENDING_PURCHASES","STALE_BALANCE","FORMAT_UNAVAILABLE"]);
// Alasan proteksi harga hanya untuk admin. Pembeli melihat produk sebagai tidak tersedia.
const internal = new Set(["RATE_REQUIRED","RATE_STALE","MARGIN_BLOCKED","COST_REVIEW"]);
// Tab pesanan pembeli. Setiap status pesanan masuk tepat satu tab.
const orderTabs = {
  unpaid: ["UNPAID", "WAITING_PAYMENT"], processing: ["PROCESSING", "REVIEW", "MANUAL_REVIEW"], sent: ["PARTIALLY_COMPLETED"],
  completed: ["COMPLETED"], cancelled: ["CANCELLED", "EXPIRED", "FAILED", "REFUNDED"],
} satisfies Record<string, (typeof orders.$inferSelect)["status"][]>;
type OrderTab = keyof typeof orderTabs;
const tabNames = Object.keys(orderTabs) as [OrderTab, ...OrderTab[]];
const page = (c: Context) => paging.parse(c.req.query());
const id = (c: Context) => numberId.parse(c.req.param("id"));
function customerPayment(p: Payment) {
  return { id: p.id, method: p.paymentMethod, paymentMethodId: p.paymentMethodId, status: p.status,
    totalAmount: p.totalAmount, customerFee: p.customerFee, expiredAt: p.expiredAt, paidAt: p.paidAt,
    paymentInstructions: p.paymentInstructions, qrCode: p.qrCode, virtualAccountNumber: p.virtualAccountNumber,
    paymentUrl: p.paymentUrl, simulator: p.paymentGateway === "mock" && demoEnabled(),
    canCancel: p.paymentGateway === "mock" };
}

export function billingRoutes(db: ShopDb, identify: Identity, supplierTransport: typeof fetch = fetch) {
  const app = new Hono<{ Variables: { actor: Actor } }>();
  const requests = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 120 });
  // Satu halaman panel memuat beberapa laporan sekaligus.
  const panel = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 300 });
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
    if (key === "FORBIDDEN") return c.json({ error: key }, 403);
    if (allowed.has(key)) return c.json({ error: key }, 409);
    if (internal.has(key)) return c.json({ error: c.req.path.includes("/admin/") ? key : "UNAVAILABLE" }, 409);
    // Kode aman dan correlation ID saja. Pesan driver bisa memuat nilai query.
    console.error("[shop]", c.res.headers.get("X-Correlation-Id"), c.req.method, c.req.routePath, e.name);
    return c.json({ error: "UNAVAILABLE" }, 503);
  });

  app.post("/shop/payments/webhooks/:gateway", bodyLimit({ maxSize: 32768 }), async c => {
    if (!hooks.hit("inbound")) return c.json({ error: "LIMIT" }, 429);
    return c.json(await webhook(db, c.req.param("gateway"), await c.req.text(), c.req.raw.headers));
  });
  // Katalog publik didaftarkan sebelum middleware sesi. Hanya baca dan tanpa identitas.
  const visitors = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 240 });
  const open = async (c: Context, next: Next) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("Origin");
    if (c.req.method !== "GET" && (!origin || !shopOrigins.includes(origin))) return c.json({ error: "FORBIDDEN" }, 403);
    if (!visitors.hit(c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0].trim() ?? "direct")) return c.json({ error: "LIMIT" }, 429);
    await next();
  };
  app.get("/shop/health", async c => {
    c.header("Cache-Control", "no-store");
    const ok = await ready(db);
    return c.json({ status: ok ? "ready" : "unavailable" }, ok ? 200 : 503);
  });
  app.get("/shop/catalog/categories", open, async c => c.json(await store.publicCategories(db)));
  const feed = new CatalogFeed(db);
  app.get("/shop/catalog/stream", open, c => {
    if (feed.size >= 2000) return c.json({ error: "LIMIT" }, 503);
    // Cloudflare memutus koneksi yang diam 100 detik.
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async stream => {
      let changed = false, wake = () => {};
      const stop = feed.subscribe(() => { changed = true; wake(); });
      stream.onAbort(() => { stop(); wake(); });
      try {
        await stream.writeSSE({ event: "ready", data: "" });
        while (!stream.aborted) {
          if (!changed) await new Promise<void>(resolve => { const timer = setTimeout(resolve, 25_000); wake = () => { clearTimeout(timer); resolve(); }; });
          if (stream.aborted) break;
          await stream.writeSSE(changed ? { event: "change", data: "" } : { event: "ping", data: "" });
          changed = false;
        }
      } finally { stop(); }
    });
  });
  app.get("/shop/catalog/products", open, async c => c.json(await store.publicCatalog(db, store.catalogDto.parse(c.req.query()))));
  app.get("/shop/catalog/products/:slug", open, async c => c.json(await store.publicProduct(db, z.string().regex(/^[a-z0-9-]{1,150}$/).parse(c.req.param("slug")))));
  app.post("/shop/catalog/lookup", open, bodyLimit({ maxSize: 16384 }), async c => c.json(await store.publicLookup(db, store.wishDto.parse(await c.req.json()).productIds)));
  app.post("/shop/cart/validate", open, bodyLimit({ maxSize: 16384 }), async c => c.json(await store.resolveCart(db, store.cartDto.parse(await c.req.json()).lines)));
  // Chat pembeli juga terbuka untuk tamu, jadi memeriksa identitasnya sendiri.
  const chatFeed = new ChatFeed(), replies = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 120 });
  // Chat yang ramai tidak boleh menghabiskan jatah laporan panel, begitu juga sebaliknya.
  const chatPanel = new SlidingWindowRateLimiter({ windowMs: 60000, maxHits: 600 });
  buyerChatRoutes(app, db, identify, chatFeed);

  for (const path of ["/shop/*", "/admin/shop/*"]) {
    const small = bodyLimit({ maxSize: 65536 });
    // Pengiriman manual membawa lampiran. Batasnya sendiri dipasang di rute, sesudah izin diperiksa.
    app.use(path, (c, next) => /\/admin\/shop\/order-items\/\d+\/resolve$/.test(c.req.path) ? next() : small(c, next), async (c, next) => {
      c.header("Cache-Control", "no-store");
      const origin = c.req.header("Origin");
      const admin = path.startsWith("/admin");
      // Satu request memakai satu correlation ID di respons dan log.
      const correlation = randomUUID(), began = performance.now();
      c.header("X-Correlation-Id", correlation);
      const origins = admin ? [...shopOrigins, "https://pawa.my.id",
        ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:3000"]), ...(process.env.FRONTEND_URL ?? "").split(",").map(s => s.trim())] : shopOrigins;
      if ((origin || c.req.method !== "GET") && (!origin || !origins.includes(origin))) return c.json({ error: "FORBIDDEN" }, 403);
      if (c.req.method !== "GET" && c.req.header("Content-Type")?.split(";")[0] !== "application/json") {
        return c.json({ error: "JSON_REQUIRED" }, 415);
      }
      const actor = await identify(c.req.raw.headers);
      if (!actor) return c.json({ error: "UNAUTHORIZED" }, 401);
      if (admin && !(await permissionsOf(db, actor)).length) return c.json({ error: "FORBIDDEN" }, 403);
      const chatting = admin && /\/admin\/shop\/chats(\/|$)/.test(c.req.path);
      if (!(chatting ? chatPanel : admin ? panel : requests).hit(actor.id) || (c.req.method !== "GET" && !(chatting ? replies : writes).hit(actor.id))) return c.json({ error: "LIMIT" }, 429);
      c.set("actor", actor);
      await next();
      measure(Math.round(performance.now() - began), c.res.status);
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
        if (!isBlocked(e)) throw e;
      }
    }
    return c.json({ rows, after: ids.length === 100 ? ids.at(-1)?.id : null });
  });
  app.post("/shop/checkout/preview", async c => c.json(await createQuote(db, c.get("actor"), previewDto.parse(await c.req.json()))));
  app.post("/shop/checkout", async c => c.json(await result(await createInvoice(db, c.get("actor"), createDto.parse(await c.req.json()), undefined, supplierTransport))));
  app.get("/shop/orders", async c => {
    const { limit, offset } = page(c);
    const tab = z.enum(tabNames).optional().parse(c.req.query("tab"));
    const list = await db.select({ id: orders.id, invoiceNumber: orders.invoiceNumber, createdAt: orders.createdAt, expiredAt: orders.expiredAt,
      total: orders.grandTotal, status: orders.status, paymentStatus: orders.paymentStatus })
      .from(orders).where(and(eq(orders.customerId, c.get("actor").id), tab && inArray(orders.status, orderTabs[tab])))
      .orderBy(desc(orders.id)).limit(limit).offset(offset);
    const items = list.length ? await db.select({ orderId: orderItems.orderId, name: orderItems.productName, variant: orderItems.variantName,
      quantity: orderItems.quantity, thumbnail: shopProducts.thumbnail,
      delivered: sql<number>`(select count(*) from shop_order_deliveries d join shop_provider_orders j on j.id = d.provider_order_id
        where j.order_item_id = shop_order_items.id and d.status = 'DELIVERED')::int` })
      .from(orderItems).innerJoin(variants, eq(variants.id, orderItems.productVariantId)).innerJoin(shopProducts, eq(shopProducts.id, variants.productId))
      .where(inArray(orderItems.orderId, list.map(o => o.id))).orderBy(orderItems.id) : [];
    return c.json(list.map(o => ({ ...o, items: items.filter(i => i.orderId === o.id).map(({ orderId: _, ...item }) => item) })));
  });
  app.get("/shop/order-counts", async c => {
    const rows = await db.select({ status: orders.status, n: sql<number>`count(*)::int` }).from(orders)
      .where(eq(orders.customerId, c.get("actor").id)).groupBy(orders.status);
    const sum = (list: readonly string[]) => rows.filter(r => list.includes(r.status)).reduce((n, r) => n + r.n, 0);
    return c.json({ all: rows.reduce((n, r) => n + r.n, 0), ...Object.fromEntries(tabNames.map(t => [t, sum(orderTabs[t])])) });
  });
  app.get("/shop/orders/:invoiceNumber", async c => {
    const invoice = z.string().max(64).parse(c.req.param("invoiceNumber"));
    const info = await purchaseForOwner(db, c.get("actor").id, invoice);
    if (!info) throw Error("NOT_FOUND");
    const list = await db.select().from(payments).where(eq(payments.orderId, info.id)).orderBy(desc(payments.id));
    const main = list.find(p => p.accepted) ?? list[0];
    const credits = await db.select({ amount: refunds.amount, status: refunds.status }).from(refunds).where(eq(refunds.orderId, info.id));
    const { settings } = await readSettings(db);
    return c.json({ ...info, support: settings.supportEmail || null, refunds: credits, payment: main ? customerPayment(main) : null, serverTime: new Date() });
  });
  app.get("/shop/orders/:invoiceNumber/invoice", async c =>
    download(c, await invoiceForOwner(db, c.get("actor").id, z.string().max(64).parse(c.req.param("invoiceNumber")))));
  // Isi pengiriman hanya keluar lewat aksi eksplisit yang tercatat.
  app.post("/shop/deliveries/:id/reveal", async c => c.json(await revealDelivery(db, c.get("actor"), id(c), "owner")));
  const download = (c: Context, file: { name: string; type: string; data: Uint8Array }) => {
    c.header("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replace(/['()*]/g, ch => "%" + ch.charCodeAt(0).toString(16)));
    c.header("X-Content-Type-Options", "nosniff");
    return c.body(new Uint8Array(file.data), 200, { "Content-Type": file.type });
  };
  app.post("/shop/delivery-files/:id", async c => download(c, await openFile(db, c.get("actor"), id(c), "owner")));
  app.get("/shop/cart", async c => c.json(await store.readCart(db, c.get("actor").id)));
  app.put("/shop/cart/items", async c => c.json(await store.putCart(db, c.get("actor").id, store.cartLine.parse(await c.req.json()))));
  app.post("/shop/cart/remove", async c => c.json(await store.removeCart(db, c.get("actor").id,
    z.strictObject({ variantIds: z.array(z.int().positive()).max(50).optional() }).parse(await c.req.json()).variantIds)));
  app.post("/shop/cart/merge", async c => c.json(await store.mergeCart(db, c.get("actor").id, store.cartDto.parse(await c.req.json()))));
  app.get("/shop/wishlist", async c => c.json(await store.readWishlist(db, c.get("actor").id)));
  app.post("/shop/wishlist", async c => c.json(await store.addWishes(db, c.get("actor").id, store.wishDto.parse(await c.req.json()).productIds)));
  app.delete("/shop/wishlist/:id", async c => c.json(await store.removeWish(db, c.get("actor").id, id(c))));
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

  const need = (permission: Permission) => async (c: Context<{ Variables: { actor: Actor } }>, next: Next) => {
    await requirePermission(db, c.get("actor"), permission);
    await next();
  };
  const body = async <T extends z.ZodType>(c: Context, dto: T): Promise<z.output<T>> => dto.parse(await c.req.json());
  const offsetOf = (c: Context) => page(c).offset;

  app.get("/admin/shop/me", async c => c.json({ permissions: await permissionsOf(db, c.get("actor")), demo: demoEnabled() }));

  // Keuangan
  app.get("/admin/shop/finance", need("shop.finance.view"), async c => c.json(await finance(db, reportDto.parse(c.req.query()))));
  app.get("/admin/shop/journal", need("shop.finance.view"), async c => c.json(await journalPage(db, journalQuery.parse(c.req.query()))));
  app.get("/admin/shop/export", need("shop.finance.view"), async c => {
    const file = await exportReport(db, c.req.query() as never);
    await db.insert(financialAudit).values({ actor: c.get("actor").id, action: "EXPORT", entity: file.name });
    c.header("Content-Disposition", `attachment; filename="${file.name}"`);
    c.header("X-Content-Type-Options", "nosniff");
    return c.body(new Uint8Array(file.body), 200, { "Content-Type": file.type });
  });
  app.post("/admin/shop/entries", need("shop.finance.post"), async c => c.json(await record(db, c.get("actor").id, await body(c, entryDto)), 201));
  app.post("/admin/shop/entries/:id/reverse", need("shop.finance.reverse"), async c =>
    c.json(await record(db, c.get("actor").id, { ...await body(c, reversalDto), reversalOf: id(c) }), 201));
  app.get("/admin/shop/recurring", need("shop.finance.view"), async c => c.json(await listRecurring(db)));
  app.post("/admin/shop/recurring", need("shop.finance.post"), async c => c.json(await createRecurring(db, c.get("actor").id, await body(c, recurringDto)), 201));
  app.patch("/admin/shop/recurring/:id", need("shop.finance.post"), async c =>
    c.json(await toggleRecurring(db, c.get("actor").id, id(c), (await body(c, z.strictObject({ isActive: z.boolean() }))).isActive)));
  app.get("/admin/shop/settlements", need("shop.finance.view"), async c => c.json(await listSettlements(db, offsetOf(c))));
  app.get("/admin/shop/settlements/unsettled", need("shop.finance.view"), async c => c.json(await unsettled(db)));
  app.get("/admin/shop/settlements/:id", need("shop.finance.view"), async c => c.json(await settlementDetail(db, id(c))));
  app.post("/admin/shop/settlements", need("shop.finance.post"), async c => c.json(await createSettlement(db, c.get("actor").id, await body(c, settlementDto)), 201));
  app.post("/admin/shop/settlements/:id/receipts", need("shop.finance.post"), async c => c.json(await receiveSettlement(db, c.get("actor").id, id(c), await body(c, receiptDto)), 201));
  app.post("/admin/shop/settlements/:id/state", need("shop.finance.post"), async c => c.json(await changeSettlement(db, c.get("actor").id, id(c), await body(c, settlementStateDto))));

  // Pesanan
  app.get("/admin/shop/orders", need("shop.order.review"), async c => c.json(await orderList(db, queryDto.parse(c.req.query()))));
  app.get("/admin/shop/orders/:id", need("shop.order.review"), async c => c.json(await detail(db, id(c), c.get("actor"))));
  app.post("/admin/shop/order-items/:id/resolve", need("shop.order.review"), bodyLimit({ maxSize: maxDeliveryBody, onError: c => c.json({ error: "FILE_SIZE" }, 413) }), async c => c.json(await resolveReview(db, c.get("actor").id, id(c), await body(c, reviewDto))));
  app.post("/admin/shop/deliveries/:id/reveal", async c => {
    if (!await canReveal(db, c.get("actor"), await isManual(db, id(c)))) throw Error("FORBIDDEN");
    return c.json(await revealDelivery(db, c.get("actor"), id(c), await body(c, z.strictObject({ reason: z.string().trim().min(5).max(300) }))));
  });
  // Lampiran hanya ada di pengiriman manual.
  app.post("/admin/shop/delivery-files/:id", async c => {
    if (!await canReveal(db, c.get("actor"), true)) throw Error("FORBIDDEN");
    return download(c, await openFile(db, c.get("actor"), id(c), "staff"));
  });

  // Katalog dan harga
  app.get("/admin/shop/inventory", need("shop.product.manage"), async c => {
    const { q, offset } = queryDto.parse(c.req.query());
    return c.json(await inventory(db, q, offset));
  });
  app.patch("/admin/shop/inventory/:id", need("shop.pricing.manage"), async c => c.json(await changeVariant(db, c.get("actor").id, id(c), await body(c, priceDto))));
  app.get("/admin/shop/supplies", need("shop.product.manage"), async c => c.json(await goods.supplyList(db, goods.supplyDto.parse(c.req.query()))));
  app.get("/admin/shop/supplies/:id", need("shop.product.manage"), async c => c.json(await goods.supplyDetail(db, id(c))));
  app.post("/admin/shop/import/preview", need("shop.product.manage"), async c => c.json(await goods.previewImport(db, await body(c, goods.importDto))));
  app.post("/admin/shop/import", need("shop.product.manage"), async c => c.json(await goods.importProducts(db, c.get("actor").id, await body(c, goods.importDto))));
  app.get("/admin/shop/products", need("shop.product.manage"), async c => c.json(await goods.productList(db, goods.productQuery.parse(c.req.query()))));
  app.post("/admin/shop/products", need("shop.product.manage"), async c => c.json(await goods.createProduct(db, c.get("actor").id, await body(c, goods.productCreate)), 201));
  app.get("/admin/shop/products/:id", need("shop.product.manage"), async c => c.json(await goods.productDetail(db, id(c))));
  app.patch("/admin/shop/products/:id", need("shop.product.manage"), async c => c.json(await goods.updateProduct(db, c.get("actor").id, id(c), await body(c, goods.productPatch))));
  app.post("/admin/shop/products/:id/state", need("shop.product.manage"), async c => c.json(await goods.changeProductState(db, c.get("actor").id, id(c), (await body(c, goods.stateDto)).action)));
  app.post("/admin/shop/products/state", need("shop.product.manage"), async c => c.json(await goods.changeProductStates(db, c.get("actor").id, await body(c, goods.bulkStateDto))));
  app.post("/admin/shop/products/:id/variants", need("shop.pricing.manage"), async c => c.json(await goods.createVariant(db, c.get("actor").id, id(c), await body(c, goods.variantCreate)), 201));
  app.patch("/admin/shop/variants/:id", need("shop.pricing.manage"), async c => c.json(await goods.updateVariant(db, c.get("actor").id, id(c), await body(c, goods.variantDto))));
  app.post("/admin/shop/variants/:id/override", need("shop.pricing.manage"), async c => c.json(await goods.overrideVariant(db, c.get("actor").id, id(c), await body(c, goods.overrideDto))));
  app.post("/admin/shop/links/:id/approve-cost", need("shop.pricing.manage"), async c => c.json(await goods.approveCost(db, c.get("actor").id, id(c))));
  app.get("/admin/shop/categories", need("shop.product.manage"), async c => c.json(await goods.categoryList(db)));
  app.post("/admin/shop/categories", need("shop.product.manage"), async c => c.json(await goods.saveCategory(db, c.get("actor").id, null, await body(c, goods.categoryCreate)), 201));
  app.patch("/admin/shop/categories/:id", need("shop.product.manage"), async c => c.json(await goods.saveCategory(db, c.get("actor").id, id(c), await body(c, goods.categoryPatch))));
  app.delete("/admin/shop/categories/:id", need("shop.product.manage"), async c => c.json(await goods.archiveCategory(db, c.get("actor").id, id(c))));
  app.post("/admin/shop/pricing/simulate", need("shop.pricing.manage"), async c => c.json(await goods.simulatePrice(db, await body(c, goods.simulateDto))));
  app.get("/admin/shop/rates", need("shop.pricing.manage"), async c => c.json(await goods.rateHistory(db)));
  app.post("/admin/shop/rates", need("shop.pricing.manage"), async c => c.json(await saveRate(db, c.get("actor").id, (await body(c, rateDto)).rate)));

  // Supplier
  app.get("/admin/shop/suppliers", need("shop.supplier.sync"), async c => c.json(await supplierOverview(db)));
  app.get("/admin/shop/suppliers/:id/balances", need("shop.supplier.sync"), async c => c.json(await balanceHistory(db, id(c), offsetOf(c))));
  app.post("/admin/shop/balances/:id/resolve", need("shop.finance.post"), async c => c.json(await resolveBalance(db, c.get("actor").id, id(c), await body(c, balanceDecision))));
  app.post("/admin/shop/suppliers/:code/balance", need("shop.supplier.sync"), async c => {
    await body(c, z.strictObject({}));
    return c.json(await checkBalance(db, supplierCodes.parse(c.req.param("code")), supplierTransport));
  });
  app.post("/admin/shop/suppliers/:code/sync", need("shop.supplier.sync"), async c => {
    const options = await body(c, z.strictObject({ trigger: z.enum(["MANUAL", "RETRY"]).default("MANUAL"), confirmMissing: z.boolean().default(false) }));
    return c.json(await syncSupplier(db, supplierCodes.parse(c.req.param("code")), options, supplierTransport));
  });
  app.get("/admin/shop/prodseller", need("shop.supplier.sync"), async c => {
    const { q, offset } = queryDto.parse(c.req.query());
    return c.json(await supplierSnapshot(db, "prodseller", q, offset));
  });
  const configure = async (c: Context<{ Variables: { actor: Actor } }>, code: z.infer<typeof liveSupplierCodes>) => {
    const { active } = await body(c, z.strictObject({ active: z.boolean() }));
    await db.insert(financialAudit).values({ actor: c.get("actor").id, action: "SUPPLIER_TOGGLE", entity: "supplier:" + code, details: { active } });
    return c.json(await configureSupplier(db, code, active));
  };
  app.post("/admin/shop/suppliers/:code/configure", need("shop.supplier.sync"), c => configure(c, liveSupplierCodes.parse(c.req.param("code"))));
  // Alamat lama, dipakai panel admin yang belum dibangun ulang.
  app.post("/admin/shop/prodseller/configure", need("shop.supplier.sync"), c => configure(c, "prodseller"));

  // Pembayaran dan refund
  const search = paging.extend({ q: z.string().trim().max(120).default(""), status: z.enum(["CREATED","PENDING","CANCELLED","PARTIALLY_REFUNDED","PAID","FAILED","EXPIRED","REFUNDED"]).optional(),
    settlement: z.enum(["NONE","PENDING","PARTIALLY_SETTLED","SETTLED","RECONCILED","DISPUTED"]).optional() });
  const settlementState = sql<string>`coalesce((select s.status::text from shop_settlement_items i join shop_settlements s on s.id = i.settlement_id where i.payment_id = shop_payments.id), 'NONE')`;
  const summary = { id: payments.id, orderId: payments.orderId, invoice: orders.invoiceNumber, email: orders.customerEmail, method: payments.paymentMethod, gateway: payments.paymentGateway, status: payments.status,
    reference: payments.merchantReference, externalId: payments.externalPaymentId, amount: payments.amount, total: payments.totalAmount, customerFee: payments.customerFee, merchantFee: payments.merchantFee, net: payments.netAmount,
    accepted: payments.accepted, reviewReason: payments.reviewReason, createdAt: payments.createdAt, paidAt: payments.paidAt, expiredAt: payments.expiredAt, settlement: settlementState };
  app.get("/admin/shop/payments", need("shop.order.review"), async c => {
    const f = search.parse(c.req.query()), word = "%" + f.q.replace(/[\\%_]/g, "\\$&") + "%";
    const rows = await db.select(summary).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(and(f.status ? eq(payments.status, f.status) : undefined,
      f.settlement ? sql`${settlementState} = ${f.settlement}` : undefined, f.q ? or(ilike(orders.invoiceNumber, word), ilike(orders.customerEmail, word), ilike(payments.merchantReference, word), ilike(payments.externalPaymentId, word)) : undefined))
      .orderBy(desc(payments.id)).limit(f.limit + 1).offset(f.offset);
    return c.json({ rows: rows.slice(0, f.limit), more: rows.length > f.limit });
  });
  app.get("/admin/shop/payments/:id", need("shop.order.review"), async c => {
    const [payment] = await db.select(summary).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(eq(payments.id, id(c)));
    if (!payment) throw Error("NOT_FOUND");
    const history = await db.select().from(paymentHistory).where(eq(paymentHistory.paymentId, payment.id)).orderBy(paymentHistory.id);
    return c.json({ payment, history });
  });
  app.post("/admin/shop/payments/:id/reconcile", need("shop.order.review"), async c => {
    const { p } = await lookup(id(c));
    await db.insert(financialAudit).values({ actor: c.get("actor").id, action: "RECONCILE", entity: String(p.id) });
    const { id: paymentId, status, paidAt, reviewReason } = await reconcile(db, p, "admin");
    return c.json({ id: paymentId, status, paidAt, reviewReason });
  });
  app.get("/admin/shop/payment-methods", need("shop.settings.manage"), async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(methods).orderBy(methods.sortOrder, methods.id).limit(limit).offset(offset));
  });
  app.patch("/admin/shop/payment-methods/:id", need("shop.settings.manage"), async c => {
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
  app.get("/admin/shop/refunds", need("shop.order.review"), async c => {
    const { limit, offset } = page(c);
    const rows = await db.select({ id: refunds.id, paymentId: refunds.paymentId, orderId: refunds.orderId, invoice: orders.invoiceNumber, amount: refunds.amount, reason: refunds.reason, status: refunds.status,
      reviewReason: refunds.reviewReason, attempts: refunds.attempts, requestedBy: refunds.requestedBy, processedBy: refunds.processedBy, requestedAt: refunds.requestedAt, decidedAt: refunds.decidedAt, decisionNote: refunds.decisionNote,
      completedAt: refunds.completedAt, externalRefundId: refunds.externalRefundId }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId)).orderBy(desc(refunds.id)).limit(limit + 1).offset(offset);
    return c.json({ rows: rows.slice(0, limit), more: rows.length > limit });
  });
  app.post("/admin/shop/refunds", need("shop.refund.request"), async c => c.json(await requestRefund(db, c.get("actor").id, await body(c, refundDto)), 202));
  app.post("/admin/shop/refunds/:id/decision", need("shop.refund.approve"), async c => c.json(await decideRefund(db, c.get("actor").id, id(c), await body(c, decisionDto))));
  app.post("/admin/shop/refunds/:id/recheck", need("shop.refund.approve"), async c => c.json(await recheckRefund(db, c.get("actor").id, id(c), await body(c, recheckDto))));
  app.get("/admin/shop/payment-webhooks", need("shop.order.review"), async c => {
    const { limit, offset } = page(c);
    return c.json(await db.select().from(webhooks).orderBy(desc(webhooks.id)).limit(limit).offset(offset));
  });

  staffChatRoutes(app, db, need("shop.chat.manage"), chatFeed);

  // Pengaturan dan operasional
  app.get("/admin/shop/settings", need("shop.settings.manage"), async c => c.json(await readSettings(db)));
  app.put("/admin/shop/settings", need("shop.settings.manage"), async c =>
    c.json(await saveSettings(db, c.get("actor").id, await body(c, z.strictObject({ version: z.int().nonnegative(), settings: settingsDto })))));
  app.get("/admin/shop/staff", need("shop.settings.manage"), async c => c.json(await listStaff(db)));
  app.put("/admin/shop/staff", need("shop.settings.manage"), async c => c.json(await saveStaff(db, c.get("actor"), await body(c, staffDto))));
  app.get("/admin/shop/audit", need("shop.settings.manage"), async c => {
    const { limit, offset } = page(c);
    const rows = await db.select().from(financialAudit).orderBy(desc(financialAudit.id)).limit(limit + 1).offset(offset);
    return c.json({ rows: rows.slice(0, limit), more: rows.length > limit });
  });
  app.get("/admin/shop/alerts", async c => c.json(await listAlerts(db, c.req.query("history") === "true")));
  app.post("/admin/shop/alerts/evaluate", need("shop.settings.manage"), async c => {
    await body(c, z.strictObject({}));
    return c.json(await evaluateAlerts(db));
  });
  app.post("/admin/shop/alerts/acknowledge", need("shop.order.review"), async c =>
    c.json(await acknowledge(db, c.get("actor").id, (await body(c, z.strictObject({ ids: z.array(z.int().positive()).min(1).max(100) }))).ids)));
  app.get("/admin/shop/operations", need("shop.settings.manage"), async c => {
    await beat(db, "api");
    return c.json(await operations(db));
  });
  return app;
}

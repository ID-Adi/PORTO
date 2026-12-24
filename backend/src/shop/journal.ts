import Decimal from "decimal.js-light";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { deliveries, financeEntries, journalLines, journals, orderItems, orders, payments, providerOrders, providers, refunds } from "../db/schema/shop.js";
import type { Origin } from "./config.js";
import type { ShopDb } from "./database.js";
import { allocate, perUnit, toIdr } from "./pricing.js";

const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_UP });
export const accounts = { bank: "1100", receivable: "1200", supplier: "1300", inProcess: "1310", customer: "2100", customerFee: "2150",
  refundPayable: "2200", equity: "3100", sales: "4100", discount: "4150", returns: "4200", cogs: "5100", gatewayFee: "6100",
  operating: "6200", supplierDifference: "7100", settlementDifference: "7200" } as const;
type Account = typeof accounts[keyof typeof accounts];
type Line = { account: Account; debit?: string | bigint; credit?: string | bigint; usdt?: string; providerId?: number | null; orderItemId?: number; category?: string };
type Header = { key: string; kind: string; memo: string; sourceType: string; sourceId: number; origin: Origin; occurredAt: Date; actor: string;
  orderId?: number | null; paymentId?: number | null; correlationId?: string | null; currency?: string; originalAmount: string; rate?: string | null; reversalOf?: number };
type Order = typeof orders.$inferSelect;
type Payment = typeof payments.$inferSelect;
type Job = typeof providerOrders.$inferSelect;
type Item = typeof orderItems.$inferSelect;

/** Posting idempoten. Kunci yang sudah ada mengembalikan jurnal lama tanpa efek kedua. */
export async function post(tx: ShopDb, header: Header, lines: Line[]) {
  const rows = lines.map(l => ({ ...l, debit: BigInt(l.debit ?? 0), credit: BigInt(l.credit ?? 0) })).filter(l => l.debit !== BigInt(0) || l.credit !== BigInt(0));
  if (!rows.length) return null;
  if (rows.some(l => l.debit < BigInt(0) || l.credit < BigInt(0)) || rows.reduce((n, l) => n + l.debit - l.credit, BigInt(0)) !== BigInt(0)) throw Error("JOURNAL_UNBALANCED");
  // Header dan baris harus satu transaksi. Panggilan bersarang menjadi savepoint.
  return tx.transaction(async inner => {
    const [saved] = await inner.insert(journals).values(header).onConflictDoNothing({ target: journals.key }).returning();
    if (!saved) return (await inner.select().from(journals).where(eq(journals.key, header.key)))[0];
    await inner.insert(journalLines).values(rows.map(l => ({ ...l, journalId: saved.id, debit: l.debit.toString(), credit: l.credit.toString() })));
    return saved;
  });
}

export async function reverse(tx: ShopDb, journalId: number, actor: string, memo: string, key = "reverse:" + journalId, occurredAt = new Date()) {
  const [original] = await tx.select().from(journals).where(eq(journals.id, journalId));
  if (!original) throw Error("NOT_FOUND");
  if (original.reversalOf) throw Error("INVALID_STATE");
  const [prior] = await tx.select().from(journals).where(eq(journals.reversalOf, journalId));
  if (prior) { if (prior.key === key) return prior; throw Error("INVALID_STATE"); }
  const lines = await tx.select().from(journalLines).where(eq(journalLines.journalId, journalId)).orderBy(asc(journalLines.id));
  const { id: _id, createdAt: _at, ...header } = original;
  return post(tx, { ...header, key, kind: "REVERSAL", memo, actor, occurredAt, reversalOf: journalId }, lines.map(l => ({
    account: l.account as Account, debit: l.credit, credit: l.debit, usdt: new D(l.usdt).negated().toFixed(), providerId: l.providerId,
    orderItemId: l.orderItemId ?? undefined, category: l.category ?? undefined })));
}

export async function balanceOf(tx: ShopDb, account: Account, where: { paymentId?: number; providerId?: number; origin: Origin }) {
  const [row] = await tx.select({ value: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}), 0)::text`,
    usdt: sql<string>`coalesce(sum(${journalLines.usdt}), 0)::text` }).from(journalLines)
    .innerJoin(journals, eq(journals.id, journalLines.journalId)).where(and(eq(journalLines.account, account), eq(journals.origin, where.origin),
      where.paymentId ? eq(journals.paymentId, where.paymentId) : undefined, where.providerId ? eq(journalLines.providerId, where.providerId) : undefined));
  return { idr: BigInt(row.value), usdt: row.usdt };
}

export async function postPayment(tx: ShopDb, p: Payment, order: Order) {
  if (!p.paidAt) throw Error("INVALID_STATE");
  const total = BigInt(p.totalAmount ?? p.amount), customer = BigInt(p.customerFee), merchant = BigInt(p.merchantFee);
  // Baris lama tanpa rincian hanya punya fee gabungan milik merchant.
  const merchantFee = p.merchantReference ? merchant : BigInt(p.fee);
  const { receivable, customer: liability, customerFee, gatewayFee } = accounts;
  await post(tx, { key: "payment:" + p.id, kind: "PAYMENT", memo: (p.accepted ? "Pembayaran " : "Pembayaran ganda ") + order.invoiceNumber,
    sourceType: "payment", sourceId: p.id, origin: order.origin, orderId: order.id, paymentId: p.id, occurredAt: p.paidAt, actor: "system",
    correlationId: order.correlationId, originalAmount: total.toString() }, [
    { account: receivable, debit: total }, { account: liability, credit: total - customer }, { account: customerFee, credit: customer },
  ]);
  await post(tx, { key: "payment-fee:" + p.id, kind: "PAYMENT_FEE", memo: "Biaya gateway " + order.invoiceNumber, sourceType: "payment", sourceId: p.id,
    origin: order.origin, orderId: order.id, paymentId: p.id, occurredAt: p.paidAt, actor: "system", correlationId: order.correlationId,
    originalAmount: (customer + merchantFee).toString() }, [
    { account: gatewayFee, debit: merchantFee, category: p.paymentMethod ?? undefined }, { account: customerFee, debit: customer },
    { account: receivable, credit: customer + merchantFee },
  ]);
}

/** Debit supplier dicatat sekali. Modal memakai rata-rata tertimbang saldo, atau kurs beku bila saldo buku belum ada. */
export async function postPurchase(tx: ShopDb, job: Job, order: Order, charged: string, at: Date) {
  const key = "purchase:" + job.id;
  const find = async () => {
    // Nama tabel ditulis langsung: pada select satu tabel Drizzle merender kolom tanpa nama tabel, dan "id" lalu menunjuk ke baris jurnal.
    const [found] = await tx.select({ id: journals.id, original: journals.originalAmount, cost: sql<string>`(select sum(l.debit)::text from shop_journal_lines l where l.journal_id = shop_journals.id)` })
      .from(journals).where(eq(journals.key, key));
    if (found && !new D(found.original).eq(charged)) throw Error("CHARGE_CHANGED");
    return found?.cost ?? "0";
  };
  const known = await find();
  if (known !== "0") return known;
  if (new D(charged).eq(0)) return "0";
  // Serialkan biaya rata-rata per supplier.
  await tx.select({ id: providers.id }).from(providers).where(eq(providers.id, job.providerId)).for("update");
  const again = await find();
  if (again !== "0") return again;
  const book = await balanceOf(tx, accounts.supplier, { providerId: job.providerId, origin: order.origin });
  const units = new D(book.usdt), amount = new D(charged);
  let cost: string;
  if (units.lte(0) || book.idr <= BigInt(0)) cost = toIdr(charged, job.exchangeRate);
  else if (units.gt(amount)) cost = new D(book.idr.toString()).times(amount).div(units).toFixed(0, Decimal.ROUND_HALF_UP);
  else cost = (book.idr + BigInt(toIdr(amount.minus(units).toFixed(), job.exchangeRate))).toString();
  await post(tx, { key, kind: "PURCHASE", memo: "Pembelian supplier " + order.invoiceNumber, sourceType: "provider_order", sourceId: job.id, origin: order.origin,
    orderId: order.id, occurredAt: at, actor: "system", correlationId: order.correlationId, currency: job.currency, originalAmount: charged,
    rate: new D(cost).div(amount).toFixed(10) }, [
    { account: accounts.inProcess, debit: cost, providerId: job.providerId, orderItemId: job.orderItemId },
    { account: accounts.supplier, credit: cost, providerId: job.providerId, usdt: amount.negated().toFixed() },
  ]);
  return cost;
}

/** Pendapatan dan HPP diakui per unit terkirim, sekali untuk setiap baris pengiriman. */
export async function postDeliveries(tx: ShopDb, job: Job, item: Item, order: Order, cost: string) {
  const units = await tx.select().from(deliveries).where(and(eq(deliveries.providerOrderId, job.id), eq(deliveries.status, "DELIVERED"))).orderBy(deliveries.unitIndex);
  const [payment] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.orderId, order.id), eq(payments.accepted, true)));
  const discounts = perUnit(item.discountShare, item.quantity), costs = perUnit(cost, item.quantity);
  for (const unit of units) {
    const gross = BigInt(item.unitPrice), discount = BigInt(discounts[unit.unitIndex]), modal = costs[unit.unitIndex];
    const header = { sourceType: "delivery", sourceId: unit.id, origin: order.origin, orderId: order.id, paymentId: payment?.id ?? null,
      occurredAt: unit.deliveredAt ?? new Date(), actor: "system", correlationId: order.correlationId };
    await post(tx, { ...header, key: "sale:" + unit.id, kind: "SALE", memo: `${item.productName} · unit ${unit.unitIndex + 1}`, originalAmount: (gross - discount).toString() }, [
      { account: accounts.customer, debit: gross - discount }, { account: accounts.discount, debit: discount, orderItemId: item.id },
      { account: accounts.sales, credit: gross, orderItemId: item.id },
    ]);
    await post(tx, { ...header, key: "cogs:" + unit.id, kind: "COGS", memo: `Modal ${item.productName} · unit ${unit.unitIndex + 1}`, originalAmount: modal }, [
      { account: accounts.cogs, debit: modal, orderItemId: item.id, providerId: job.providerId },
      { account: accounts.inProcess, credit: modal, orderItemId: item.id, providerId: job.providerId },
    ]);
  }
}

type Refund = typeof refunds.$inferSelect;
export async function postRefundApproved(tx: ShopDb, r: Refund, order: Order, actor: string) {
  // Dana yang belum menjadi penjualan mengurangi kewajiban. Sisanya retur, lalu biaya pelanggan yang tidak kembali.
  const scope = { paymentId: r.paymentId, origin: order.origin };
  const total = BigInt(r.amount);
  const least = (a: bigint, b: bigint) => a < b ? a : b;
  const positive = (n: bigint) => n > BigInt(0) ? n : BigInt(0);
  const liability = least(total, positive(-(await balanceOf(tx, accounts.customer, scope)).idr));
  const recognized = positive(-(await balanceOf(tx, accounts.sales, scope)).idr - (await balanceOf(tx, accounts.discount, scope)).idr - (await balanceOf(tx, accounts.returns, scope)).idr);
  const returned = least(total - liability, recognized);
  return post(tx, { key: "refund:" + r.id, kind: "REFUND_APPROVED", memo: "Refund disetujui " + order.invoiceNumber, sourceType: "refund", sourceId: r.id,
    origin: order.origin, orderId: order.id, paymentId: r.paymentId, occurredAt: r.decidedAt ?? r.requestedAt, actor, correlationId: order.correlationId, originalAmount: r.amount }, [
    { account: accounts.customer, debit: liability }, { account: accounts.returns, debit: returned },
    { account: accounts.gatewayFee, debit: total - liability - returned, category: "Refund biaya" }, { account: accounts.refundPayable, credit: total },
  ]);
}
export const postRefundPaid = (tx: ShopDb, r: Refund, order: Order) => post(tx, { key: "refund-paid:" + r.id, kind: "REFUND_PAID",
  memo: "Refund dibayar " + order.invoiceNumber, sourceType: "refund", sourceId: r.id, origin: order.origin, orderId: order.id, paymentId: r.paymentId,
  occurredAt: r.completedAt ?? new Date(), actor: "system", correlationId: order.correlationId, originalAmount: r.amount }, [
  { account: accounts.refundPayable, debit: r.amount }, { account: accounts.receivable, credit: r.amount }]);
export async function postRefundFailed(tx: ShopDb, r: Refund, actor: string) {
  const [approved] = await tx.select({ id: journals.id }).from(journals).where(eq(journals.key, "refund:" + r.id));
  if (approved) await reverse(tx, approved.id, actor, "Refund gagal #" + r.id, "refund-failed:" + r.id);
}

type Entry = typeof financeEntries.$inferSelect;
export async function postEntry(tx: ShopDb, e: Entry, origin: Origin) {
  const key = "entry:" + e.id;
  if (e.reversalOf) {
    const [original] = await tx.select({ id: journals.id }).from(journals).where(eq(journals.key, "entry:" + e.reversalOf));
    if (!original) throw Error("INVALID_STATE");
    return reverse(tx, original.id, e.actor, e.note, key, e.occurredAt);
  }
  const provider = { account: accounts.supplier, providerId: e.providerId } as const;
  const other = e.source === "OPENING" ? accounts.equity : accounts.supplierDifference;
  let lines: Line[];
  switch (e.kind) {
    case "EXPENSE": lines = [{ account: accounts.operating, debit: e.amount, category: e.category }, { account: accounts.bank, credit: e.amount }]; break;
    case "TOPUP": lines = [{ ...provider, debit: e.amount, usdt: e.usdt }, { account: accounts.bank, credit: e.amount }]; break;
    case "SUPPLIER_REFUND": {
      const waiting = (await balanceOf(tx, accounts.inProcess, { providerId: e.providerId!, origin })).idr;
      const held = waiting <= BigInt(0) ? BigInt(0) : waiting < BigInt(e.amount) ? waiting : BigInt(e.amount);
      lines = [{ ...provider, debit: e.amount, usdt: e.usdt }, { account: accounts.inProcess, credit: held, providerId: e.providerId },
        { account: accounts.cogs, credit: BigInt(e.amount) - held, providerId: e.providerId }];
      break;
    }
    case "ADJUSTMENT_IN": lines = [{ ...provider, debit: e.amount, usdt: e.usdt }, { account: other, credit: e.amount }]; break;
    case "ADJUSTMENT_OUT": lines = [{ account: other, debit: e.amount }, { ...provider, credit: e.amount, usdt: new D(e.usdt).negated().toFixed() }]; break;
  }
  return post(tx, { key, kind: e.kind, memo: e.note, sourceType: "entry", sourceId: e.id, origin, occurredAt: e.occurredAt, actor: e.actor,
    currency: e.providerId ? "USDT" : "IDR", originalAmount: e.providerId ? e.usdt : e.amount,
    rate: e.providerId && new D(e.usdt).gt(0) ? new D(e.amount).div(e.usdt).toFixed(10) : null }, lines);
}

/**
 * Transisi data lama dan jaring pengaman. Sumber yang belum punya jurnal diposting memakai kunci yang sama
 * dengan jalur normal, sehingga menjalankannya berulang atau bersamaan tidak menggandakan apa pun.
 */
export async function catchUp(db: ShopDb, origin: Origin, limit = 200) {
  const missing = (prefix: string, id: unknown) => sql`not exists (select 1 from shop_journals j where j.key = ${prefix} || ${id}::text)`;
  let posted = 0;
  const failures: string[] = [];
  const attempt = async (name: string, work: (tx: ShopDb) => Promise<unknown>) => {
    try { await db.transaction(async tx => { await work(tx); }); posted++; }
    catch (error) { failures.push(name + ":" + (error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "POST_FAILED")); }
  };
  for (const row of await db.select({ p: payments, o: orders }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(isNotNull(payments.paidAt), missing("payment:", payments.id))).orderBy(payments.paidAt, payments.id).limit(limit)) {
    await attempt("payment:" + row.p.id, tx => postPayment(tx, row.p, row.o));
  }
  for (const e of await db.select().from(financeEntries).where(missing("entry:", financeEntries.id)).orderBy(financeEntries.id).limit(limit)) {
    await attempt("entry:" + e.id, tx => postEntry(tx, e, origin));
  }
  for (const { job, item, o } of await db.selectDistinctOn([providerOrders.id], { job: providerOrders, item: orderItems, o: orders }).from(deliveries)
    .innerJoin(providerOrders, eq(providerOrders.id, deliveries.providerOrderId)).innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId)).where(and(eq(deliveries.status, "DELIVERED"), isNotNull(providerOrders.amount), missing("sale:", deliveries.id)))
    .orderBy(providerOrders.id).limit(limit)) {
    await attempt("delivery:" + job.id, async tx => {
      const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(orderItems.id);
      const index = lines.findIndex(l => l.id === item.id);
      // Pesanan sebelum migrasi 0030 belum punya alokasi diskon per item.
      const discountShare = lines.every(l => l.discountShare === "0") ? allocate(o.discount, lines.map(l => l.subtotal))[index] : item.discountShare;
      const cost = await postPurchase(tx, job, o, job.amount!, job.deliveredAt ?? new Date());
      await postDeliveries(tx, job, { ...item, discountShare }, o, cost);
    });
  }
  for (const { r, o } of await db.select({ r: refunds, o: orders }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId))
    .where(and(sql`${refunds.status} in ('APPROVED','PROCESSING','COMPLETED')`, sql`(${missing("refund:", refunds.id)} or (${refunds.status} = 'COMPLETED' and ${missing("refund-paid:", refunds.id)}))`,
      isNull(refunds.reviewReason))).orderBy(refunds.id).limit(limit)) {
    await attempt("refund:" + r.id, async tx => {
      await postRefundApproved(tx, r, o, r.processedBy ?? "system");
      if (r.status === "COMPLETED") await postRefundPaid(tx, r, o);
    });
  }
  return { posted, failures };
}

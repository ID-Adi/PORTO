import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { financialAudit, gateways, orders, payments, refunds, settlementItems, settlementReceipts, settlements } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { accounts, post } from "../journal.js";
import { readSettings } from "../settings.js";
import { date, localDay, midnight } from "./finance.js";

const signed = z.string().regex(/^-?[1-9]\d{0,20}$/);
const note = z.string().trim().min(3).max(300);
export const settlementDto = z.strictObject({ gatewayId: z.int().positive(), reference: z.string().trim().min(1).max(120),
  paymentIds: z.array(z.int().positive()).max(500).default([]), refundIds: z.array(z.int().positive()).max(500).default([]),
  dueDate: date.optional(), note: z.string().trim().max(300).optional() }).refine(v => v.paymentIds.length + v.refundIds.length > 0);
export const receiptDto = z.strictObject({ kind: z.enum(["RECEIPT", "ADJUSTMENT"]), amount: signed, date: date.refine(d => d <= localDay(new Date())),
  reference: z.string().trim().min(1).max(120), note: note.optional(), idempotencyKey: z.uuid() })
  .refine(v => v.kind === "RECEIPT" || v.note, "note");
export const settlementStateDto = z.strictObject({ action: z.enum(["RECONCILE", "DISPUTE", "RESOLVE"]), note });

const netOf = (p: { total: string | null; amount: string; fee: string }) => BigInt(p.total ?? p.amount) - BigInt(p.fee);

/** Pembayaran dan refund selesai yang belum masuk batch pencairan mana pun. */
export async function unsettled(db: ShopDb, limit = 200) {
  const scope = eq(orders.origin, shopConfig().origin);
  const paid = await db.select({ id: payments.id, gatewayId: payments.paymentGatewayId, invoice: orders.invoiceNumber, method: payments.paymentMethod, at: payments.paidAt,
    total: payments.totalAmount, amount: payments.amount, fee: payments.fee }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId))
    .leftJoin(settlementItems, eq(settlementItems.paymentId, payments.id)).where(and(scope, isNotNull(payments.paidAt), isNull(settlementItems.id))).orderBy(payments.paidAt).limit(limit);
  const credits = await db.select({ id: refunds.id, gatewayId: payments.paymentGatewayId, invoice: orders.invoiceNumber, at: refunds.completedAt, amount: refunds.amount })
    .from(refunds).innerJoin(payments, eq(payments.id, refunds.paymentId)).innerJoin(orders, eq(orders.id, refunds.orderId))
    .leftJoin(settlementItems, eq(settlementItems.refundId, refunds.id)).where(and(scope, eq(refunds.status, "COMPLETED"), isNull(settlementItems.id))).orderBy(refunds.completedAt).limit(limit);
  return { payments: paid.map(p => ({ ...p, net: netOf(p).toString() })), refunds: credits };
}

export async function listSettlements(db: ShopDb, offset: number) {
  const rows = await db.select({ id: settlements.id, reference: settlements.reference, status: settlements.status, gateway: gateways.name, expected: settlements.expected,
    received: settlements.received, adjustment: settlements.adjustment, remaining: sql<string>`(${settlements.expected} - ${settlements.received} - ${settlements.adjustment})::text`,
    dueAt: settlements.dueAt, settledAt: settlements.settledAt, note: settlements.note, createdAt: settlements.createdAt })
    .from(settlements).innerJoin(gateways, eq(gateways.id, settlements.paymentGatewayId)).orderBy(desc(settlements.id)).limit(26).offset(offset);
  return { rows: rows.slice(0, 25), more: rows.length > 25 };
}
export async function settlementDetail(db: ShopDb, id: number) {
  const [row] = await db.select().from(settlements).where(eq(settlements.id, id));
  if (!row) throw Error("NOT_FOUND");
  const items = await db.select({ paymentId: settlementItems.paymentId, refundId: settlementItems.refundId, amount: settlementItems.amount,
    invoice: sql<string>`coalesce(o1.invoice_number, o2.invoice_number)` }).from(settlementItems)
    .leftJoin(payments, eq(payments.id, settlementItems.paymentId)).leftJoin(sql`shop_orders o1`, sql`o1.id = shop_payments.order_id`)
    .leftJoin(refunds, eq(refunds.id, settlementItems.refundId)).leftJoin(sql`shop_orders o2`, sql`o2.id = shop_refunds.order_id`)
    .where(eq(settlementItems.settlementId, id)).orderBy(settlementItems.id);
  const receipts = await db.select().from(settlementReceipts).where(eq(settlementReceipts.settlementId, id)).orderBy(settlementReceipts.id);
  return { settlement: row, items, receipts: receipts.map(({ idempotencyKey: _key, ...r }) => r) };
}

export async function createSettlement(db: ShopDb, actor: string, input: z.input<typeof settlementDto>) {
  const data = settlementDto.parse(input);
  return db.transaction(async tx => {
    const [gateway] = await tx.select().from(gateways).where(eq(gateways.id, data.gatewayId)).for("update");
    if (!gateway) throw Error("NOT_FOUND");
    const items: { paymentId?: number; refundId?: number; amount: string }[] = [];
    let latest = 0;
    if (data.paymentIds.length) {
      const rows = await tx.select({ id: payments.id, total: payments.totalAmount, amount: payments.amount, fee: payments.fee, at: payments.paidAt }).from(payments)
        .innerJoin(orders, eq(orders.id, payments.orderId)).where(and(inArray(payments.id, data.paymentIds), eq(payments.paymentGatewayId, gateway.id),
          isNotNull(payments.paidAt), eq(orders.origin, shopConfig().origin)));
      if (rows.length !== new Set(data.paymentIds).size) throw Error("INVALID_STATE");
      for (const p of rows) { items.push({ paymentId: p.id, amount: netOf(p).toString() }); latest = Math.max(latest, p.at!.getTime()); }
    }
    if (data.refundIds.length) {
      const rows = await tx.select({ id: refunds.id, amount: refunds.amount }).from(refunds).innerJoin(payments, eq(payments.id, refunds.paymentId))
        .where(and(inArray(refunds.id, data.refundIds), eq(refunds.status, "COMPLETED"), eq(payments.paymentGatewayId, gateway.id)));
      if (rows.length !== new Set(data.refundIds).size) throw Error("INVALID_STATE");
      for (const r of rows) items.push({ refundId: r.id, amount: "-" + r.amount });
    }
    const { settings } = await readSettings(tx);
    const dueAt = data.dueDate ? new Date(midnight(data.dueDate) + 86400000 - 1) : new Date((latest || Date.now()) + settings.settlementDays * 86400000);
    const [row] = await tx.insert(settlements).values({ paymentGatewayId: gateway.id, reference: data.reference, actor, dueAt, note: data.note,
      expected: items.reduce((n, i) => n + BigInt(i.amount), BigInt(0)).toString() }).onConflictDoNothing().returning();
    if (!row) throw Error("REFERENCE_USED");
    const saved = await tx.insert(settlementItems).values(items.map(i => ({ ...i, settlementId: row.id }))).onConflictDoNothing().returning();
    if (saved.length !== items.length) throw Error("ALREADY_SETTLED");
    await tx.insert(financialAudit).values({ actor, action: "SETTLEMENT_CREATE", entity: "settlement:" + row.id, details: { reference: row.reference, expected: row.expected } });
    return row;
  });
}

function stateOf(expected: bigint, received: bigint, adjustment: bigint) {
  const remaining = expected - received - adjustment;
  if (remaining === BigInt(0)) return "SETTLED" as const;
  // Lebih bayar atau arah yang berlawanan bukan pencairan sebagian.
  if ((expected >= BigInt(0) && remaining < BigInt(0)) || (expected < BigInt(0) && remaining > BigInt(0))) return "DISPUTED" as const;
  return received === BigInt(0) && adjustment === BigInt(0) ? "PENDING" as const : "PARTIALLY_SETTLED" as const;
}

/** RECEIPT adalah mutasi bank. ADJUSTMENT membebankan selisih yang sudah dijelaskan. Keduanya hanya menyentuh piutang, bukan penjualan. */
export async function receiveSettlement(db: ShopDb, actor: string, id: number, input: z.input<typeof receiptDto>) {
  const data = receiptDto.parse(input);
  return db.transaction(async tx => {
    const [row] = await tx.select().from(settlements).where(eq(settlements.id, id)).for("update");
    if (!row) throw Error("NOT_FOUND");
    const [prior] = await tx.select().from(settlementReceipts).where(eq(settlementReceipts.idempotencyKey, data.idempotencyKey));
    if (prior) {
      if (prior.settlementId !== id || prior.amount !== data.amount || prior.kind !== data.kind) throw Error("KEY_CONFLICT");
      return row;
    }
    if (row.status === "RECONCILED") throw Error("INVALID_STATE");
    const receivedAt = new Date(midnight(data.date));
    const [receipt] = await tx.insert(settlementReceipts).values({ settlementId: id, kind: data.kind, amount: data.amount, reference: data.reference, note: data.note,
      receivedAt, idempotencyKey: data.idempotencyKey, actor }).returning();
    const amount = BigInt(data.amount), size = amount < BigInt(0) ? -amount : amount;
    const other = data.kind === "RECEIPT" ? accounts.bank : accounts.settlementDifference;
    await post(tx, { key: "settlement:" + receipt.id, kind: data.kind === "RECEIPT" ? "SETTLEMENT" : "SETTLEMENT_ADJUSTMENT", memo: `${data.kind === "RECEIPT" ? "Pencairan" : "Penyesuaian"} ${row.reference}`,
      sourceType: "settlement", sourceId: id, origin: shopConfig().origin, occurredAt: receivedAt, actor, originalAmount: size.toString() },
      amount > BigInt(0) ? [{ account: other, debit: size }, { account: accounts.receivable, credit: size }] : [{ account: accounts.receivable, debit: size }, { account: other, credit: size }]);
    const received = BigInt(row.received) + (data.kind === "RECEIPT" ? amount : BigInt(0)), adjustment = BigInt(row.adjustment) + (data.kind === "ADJUSTMENT" ? amount : BigInt(0));
    const status = stateOf(BigInt(row.expected), received, adjustment);
    const [saved] = await tx.update(settlements).set({ received: received.toString(), adjustment: adjustment.toString(), status,
      settledAt: status === "SETTLED" ? receivedAt : null }).where(eq(settlements.id, id)).returning();
    await tx.insert(financialAudit).values({ actor, action: "SETTLEMENT_" + data.kind, entity: "settlement:" + id, details: { amount: data.amount, reference: data.reference, note: data.note, status } });
    return saved;
  });
}

export async function changeSettlement(db: ShopDb, actor: string, id: number, input: z.infer<typeof settlementStateDto>) {
  const { action, note } = settlementStateDto.parse(input);
  return db.transaction(async tx => {
    const [row] = await tx.select().from(settlements).where(eq(settlements.id, id)).for("update");
    if (!row) throw Error("NOT_FOUND");
    const proven = stateOf(BigInt(row.expected), BigInt(row.received), BigInt(row.adjustment));
    if (action === "RECONCILE" ? row.status !== "SETTLED" || proven !== "SETTLED" : action === "DISPUTE" ? row.status === "RECONCILED" || row.status === "DISPUTED"
      : row.status !== "DISPUTED" || proven === "DISPUTED") throw Error("INVALID_STATE");
    const status = action === "RECONCILE" ? "RECONCILED" as const : action === "DISPUTE" ? "DISPUTED" as const : proven;
    const [saved] = await tx.update(settlements).set({ status, note }).where(eq(settlements.id, id)).returning();
    await tx.insert(financialAudit).values({ actor, action: "SETTLEMENT_" + action, entity: "settlement:" + id, details: { previous: row.status, status, note } });
    return saved;
  });
}

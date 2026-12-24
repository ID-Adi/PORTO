import Decimal from "decimal.js-light";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { exchangeRates, financeEntries as entries, financialAudit, orderItems, orders, payments, providers, refunds } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { demoEnabled } from "../providers/index.js";

const D = Decimal.clone({ precision: 80 });
const midnight = (day: string) => Date.parse(day + "T00:00:00+08:00");
const localDay = (at: Date) => new Date(at.getTime() + 28800000).toISOString().slice(0, 10);
const date = z.iso.date().refine(v => v >= "2000-01-01" && v <= "2100-12-31");
export const period = z.object({ from: date, to: date }).refine(r =>
  r.from <= r.to && midnight(r.to) - midnight(r.from) < 93 * 86400000);
export function bounds(input: z.infer<typeof period>) {
  const { from, to } = period.parse(input);
  return { start: new Date(midnight(from)), end: new Date(midnight(to) + 86400000) };
}
const common = { date: date.refine(d => d <= localDay(new Date())), amount: z.string().regex(/^[1-9]\d{0,20}$/),
  note: z.string().trim().min(3).max(220), idempotencyKey: z.uuid() };
export const entryDto = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("EXPENSE"), category: z.enum(["Server","Pemasaran","Operasional","Lainnya"]) }),
  z.strictObject({ ...common, kind: z.literal("TOPUP"), providerId: z.int().positive(),
    usdt: z.string().regex(/^\d{1,18}(\.\d{1,10})?$/).refine(n => new D(n).gt(0)) }),
]);
export const reversalDto = z.strictObject({ idempotencyKey: z.uuid(), note: common.note });

export async function record(db: ShopDb, actor: string, raw: z.infer<typeof entryDto> | (z.infer<typeof reversalDto> & { reversalOf: number })) {
  return db.transaction(async tx => {
    const data = "reversalOf" in raw ? reversalDto.extend({ reversalOf: z.int().positive() }).parse(raw) : entryDto.parse(raw);
    const { idempotencyKey, note } = data;
    const [old] = await tx.select().from(entries).where(eq(entries.idempotencyKey, idempotencyKey));
    if (old) {
      const same = "reversalOf" in data ? old.reversalOf === data.reversalOf :
        !old.reversalOf && localDay(old.occurredAt) === data.date && old.amount === data.amount &&
        (data.kind === "EXPENSE" ? old.category === data.category :
          old.providerId === data.providerId && new D(old.usdt).eq(data.usdt));
      if (same && actor === old.actor && note === old.note) return { id: old.id };
      throw Error("KEY_CONFLICT");
    }
    let fields: typeof entries.$inferInsert;
    if ("reversalOf" in data) {
      const [first] = await tx.select().from(entries).where(eq(entries.id, data.reversalOf)).for("update");
      if (!first || first.reversalOf) throw Error("INVALID_STATE");
      const { kind, amount, usdt, providerId, category } = first;
      fields = { kind, amount, usdt, providerId, category, actor, ...data, occurredAt: new Date() };
    } else {
      if (data.kind === "TOPUP") {
        const [provider] = await tx.select().from(providers).where(and(eq(providers.id, data.providerId), eq(providers.currency, "USDT")));
        if (!provider) throw Error("NOT_FOUND");
      }
      fields = { idempotencyKey, note, actor, amount: data.amount, kind: data.kind, occurredAt: new Date(midnight(data.date)),
        ...(data.kind === "TOPUP" ? { category: "Top up", usdt: data.usdt, providerId: data.providerId } : { category: data.category }) };
    }
    const [row] = await tx.insert(entries).values(fields).onConflictDoNothing().returning({ id: entries.id });
    if (!row) throw Error("KEY_CONFLICT");
    await tx.insert(financialAudit).values({ actor, action: fields.reversalOf ? "REVERSE" : fields.kind,
      entity: "entry:" + row.id, details: { amount: fields.amount, reversalOf: fields.reversalOf } });
    return row;
  });
}

const zero = () => ({ receipts: "0", duplicate: "0", customerFees: "0", merchantFees: "0", sales: "0", discounts: "0",
  cost: "0", refunds: "0", salesReturns: "0", expenses: "0", topups: "0", profit: "0", completed: 0 });
type Totals = ReturnType<typeof zero>;
type MoneyKey = Exclude<keyof Totals, "completed">;
function add(t: Totals, k: MoneyKey, n: string) { t[k] = (BigInt(t[k]) + BigInt(n)).toString(); }

export async function finance(db: ShopDb, range: z.infer<typeof period>) {
  const { start, end } = bounds(range);
  return db.transaction(async tx => {
    const days = new Map<string, Totals>();
    for (let at = start.getTime(); at < end.getTime(); at += 86400000) days.set(localDay(new Date(at)), zero());
    const day = (at: Date) => days.get(localDay(at))!;
    const paid = await tx.select({ date: payments.paidAt, total: payments.totalAmount, amount: payments.amount,
      customer: payments.customerFee, merchant: payments.merchantFee, accepted: payments.accepted }).from(payments)
      .where(and(gte(payments.paidAt, start), lt(payments.paidAt, end)));
    for (const p of paid) {
      const t = day(p.date!);
      add(t, "receipts", p.total ?? p.amount);
      if (!p.accepted) add(t, "duplicate", p.total ?? p.amount);
      add(t, "customerFees", p.customer);
      add(t, "merchantFees", p.merchant);
    }
    // Recognition follows completion, even if this invoice is refunded in a later period.
    const sales = await tx.select({ date: orders.completedAt, subtotal: orders.subtotal, discount: orders.discount,
      cost: sql<string>`sum(${orderItems.actualCost})::text`,
      missing: sql<number>`count(*) filter (where ${orderItems.actualCost} is null)::int` })
      .from(orders).innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(and(gte(orders.completedAt,start), lt(orders.completedAt,end))).groupBy(orders.id);
    for (const sale of sales) {
      if (sale.missing) throw Error("MISSING_COST");
      const t = day(sale.date!);
      t.completed++;
      add(t,"sales", (BigInt(sale.subtotal) - BigInt(sale.discount)).toString());
      add(t,"discounts",sale.discount);
      add(t,"cost",sale.cost);
    }
    const credits = await tx.select({ at: refunds.completedAt, amount: refunds.amount,
      accepted: payments.accepted, completed: orders.completedAt }).from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId)).innerJoin(orders, eq(orders.id, refunds.orderId))
      .where(and(eq(refunds.status, "COMPLETED"), gte(refunds.completedAt,start), lt(refunds.completedAt,end)));
    for (const r of credits) {
      const t = day(r.at!);
      add(t,"refunds",r.amount);
      if (r.accepted && r.completed) add(t,"salesReturns",r.amount);
    }
    const adjustments = await tx.select({ id: entries.id, at: entries.occurredAt, kind: entries.kind, category: entries.category,
      amount: entries.amount, note: entries.note, usdt: entries.usdt, provider: providers.name, reversalOf: entries.reversalOf,
      reversed: sql<boolean>`exists(select 1 from shop_finance_entries r where r.reversal_of = shop_finance_entries.id)` })
      .from(entries).leftJoin(providers,eq(entries.providerId,providers.id))
      .where(and(gte(entries.occurredAt,start), lt(entries.occurredAt,end))).orderBy(desc(entries.occurredAt),desc(entries.id));
    for (const item of adjustments) add(day(item.at),item.kind === "EXPENSE" ? "expenses" : "topups",
      (item.reversalOf ? "-" : "") + item.amount);
    const total = zero();
    const daily = Array.from(days, ([date, t]) => {
      t.profit = (BigInt(t.sales) - BigInt(t.cost) - BigInt(t.merchantFees) - BigInt(t.expenses) - BigInt(t.salesReturns)).toString();
      for (const key of Object.keys(t) as (keyof Totals)[]) {
        if (key === "completed") total.completed += t.completed;
        else add(total, key, t[key]);
      }
      return { ...t, date };
    });
    const accounts = await tx.select({ id: providers.id, name: providers.name, code: providers.code, active: providers.isActive,
      sync: providers.lastSyncAt,
      funded: sql<string>`coalesce((select sum(case when e.reversal_of is null then e.usdt else -e.usdt end)
        from shop_finance_entries e where e.provider_id = shop_providers.id and e.occurred_at < ${end.toISOString()}::timestamptz),0)::text`,
      spent: sql<string>`coalesce((select sum(j.amount) from shop_provider_orders j where j.provider_id = shop_providers.id
        and j.delivered_at < ${end.toISOString()}::timestamptz),0)::text` })
      .from(providers).where(eq(providers.currency,"USDT")).orderBy(providers.id);
    const [fx] = await tx.select({ rate: exchangeRates.rate, at: exchangeRates.effectiveAt }).from(exchangeRates)
      .where(and(eq(exchangeRates.baseCurrency,"USDT"),eq(exchangeRates.targetCurrency,"IDR"),lte(exchangeRates.effectiveAt,new Date())))
      .orderBy(desc(exchangeRates.effectiveAt)).limit(1);
    const [counts] = await tx.select({
      waiting: sql<number>`count(*) filter(where ${orders.status} = 'WAITING_PAYMENT')::int`,
      processing: sql<number>`count(*) filter(where ${orders.status} in ('PROCESSING','PARTIALLY_COMPLETED'))::int`,
      review: sql<number>`count(*) filter(where ${orders.status} in ('MANUAL_REVIEW','REVIEW')
        or exists(select 1 from shop_payments p where p.order_id = shop_orders.id and p.review_reason = 'DUPLICATE_PAYMENT'))::int`,
      customers: sql<number>`count(distinct ${orders.customerId})::int`,
    }).from(orders);
    return { demo: demoEnabled(), total, daily, counts, rate: fx?.rate ?? null, adjustments,
      accounts: accounts.map(a => ({ ...a, balance: new D(a.funded).minus(a.spent).toFixed() })) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

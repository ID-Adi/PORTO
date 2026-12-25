import Decimal from "decimal.js-light";
import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { exchangeRates, financeEntries, journals, orders, providers, supplierBalances } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { accounts as A } from "../journal.js";
import { bounds, localDay, midnight, period } from "./finance.js";

const D = Decimal.clone({ precision: 80 });
export const groups = ["day", "week", "month"] as const;
export const reportDto = period.and(z.object({ group: z.enum(groups).default("day") }));
export type Range = { from: string; to: string };

const zero = () => ({ grossSales: "0", discounts: "0", salesReturns: "0", sales: "0", cost: "0", grossProfit: "0", merchantFees: "0", expenses: "0",
  differences: "0", profit: "0", receipts: "0", duplicate: "0", refunds: "0", cashIn: "0", cashOut: "0", purchases: "0", units: 0 });
export type Totals = ReturnType<typeof zero>;

/** Awal periode dalam Asia/Makassar. Minggu dimulai hari Senin. */
export function bucketOf(day: string, group: typeof groups[number]) {
  if (group === "month") return day.slice(0, 7) + "-01";
  if (group === "day") return day;
  const at = new Date(day + "T00:00:00Z");
  at.setUTCDate(at.getUTCDate() - (at.getUTCDay() + 6) % 7);
  return at.toISOString().slice(0, 10);
}
const localDate = (column: SQL | typeof journals.occurredAt) => sql<string>`to_char(${column} at time zone 'Asia/Makassar', 'YYYY-MM-DD')`;
const ratio = (part: string, basis: string) => new D(basis).gt(0) ? new D(part).times(100).div(basis).toFixed(2) : null;

/** Satu sumber angka untuk ringkasan, grafik dan ekspor. Semua nilai laba dan kas berasal dari jurnal. */
export async function finance(db: ShopDb, input: Range & { group?: typeof groups[number] }) {
  const range = reportDto.parse(input);
  const { start, end } = bounds(range);
  const origin = shopConfig().origin;
  const from = start.toISOString(), until = end.toISOString();
  return db.transaction(async tx => {
    const q = async <T extends Record<string, unknown>>(query: SQL) => {
      const result = await tx.execute(query) as unknown as T[] | { rows: T[] };
      return Array.isArray(result) ? result as T[] : result.rows;
    };
    const within = sql`j.origin = ${origin} and j.occurred_at >= ${from}::timestamptz and j.occurred_at < ${until}::timestamptz`;
    const buckets = new Map<string, Totals>();
    for (let at = start.getTime(); at < end.getTime(); at += 86400000) {
      const key = bucketOf(localDay(new Date(at)), range.group);
      if (!buckets.has(key)) buckets.set(key, zero());
    }
    const total = zero();
    const add = (day: string, key: Exclude<keyof Totals, "units">, value: string | bigint) => {
      for (const t of [total, buckets.get(bucketOf(day, range.group))!]) t[key] = (BigInt(t[key]) + BigInt(value)).toString();
    };
    const lines = await q<{ day: string; account: string; debit: string; credit: string }>(sql`
      select to_char(j.occurred_at at time zone 'Asia/Makassar', 'YYYY-MM-DD') as day, l.account, sum(l.debit)::text as debit, sum(l.credit)::text as credit
      from shop_journal_lines l join shop_journals j on j.id = l.journal_id where ${within} group by 1, 2`);
    for (const l of lines) {
      const net = BigInt(l.debit) - BigInt(l.credit);
      if (l.account === A.sales) add(l.day, "grossSales", -net);
      else if (l.account === A.discount) add(l.day, "discounts", net);
      else if (l.account === A.returns) add(l.day, "salesReturns", net);
      else if (l.account === A.cogs) add(l.day, "cost", net);
      else if (l.account === A.gatewayFee) add(l.day, "merchantFees", net);
      else if (l.account === A.operating) add(l.day, "expenses", net);
      else if (l.account === A.supplierDifference || l.account === A.settlementDifference) add(l.day, "differences", net);
      else if (l.account === A.bank) { add(l.day, "cashIn", l.debit); add(l.day, "cashOut", l.credit); }
    }
    // Dihitung bersih, sehingga jurnal koreksi mengurangi belanja supplier dan tidak menambahnya.
    const bought = await q<{ day: string; cost: string }>(sql`
      select to_char(j.occurred_at at time zone 'Asia/Makassar', 'YYYY-MM-DD') as day, sum(l.credit - l.debit)::text as cost
      from shop_journal_lines l join shop_journals j on j.id = l.journal_id where ${within} and j.kind = 'PURCHASE' and l.account = ${A.supplier} group by 1`);
    for (const b of bought) add(b.day, "purchases", b.cost);
    // Arus pelanggan mengikuti event pembayaran dan refund, bukan pengakuan penjualan.
    const flows = await q<{ day: string; kind: string; amount: string; duplicate: string; units: number }>(sql`
      select to_char(j.occurred_at at time zone 'Asia/Makassar', 'YYYY-MM-DD') as day, j.kind, sum(j.original_amount)::numeric(30,0)::text as amount,
        coalesce(sum(j.original_amount) filter (where p.accepted = false), 0)::numeric(30,0)::text as duplicate, count(*)::int as units
      from shop_journals j left join shop_payments p on p.id = j.payment_id where ${within} and j.kind in ('PAYMENT','REFUND_PAID','SALE') group by 1, 2`);
    for (const f of flows) {
      if (f.kind === "PAYMENT") { add(f.day, "receipts", f.amount); add(f.day, "duplicate", f.duplicate); }
      else if (f.kind === "REFUND_PAID") add(f.day, "refunds", f.amount);
      else { total.units += f.units; buckets.get(bucketOf(f.day, range.group))!.units += f.units; }
    }
    for (const t of [total, ...buckets.values()]) {
      t.sales = (BigInt(t.grossSales) - BigInt(t.discounts) - BigInt(t.salesReturns)).toString();
      t.grossProfit = (BigInt(t.sales) - BigInt(t.cost)).toString();
      t.profit = (BigInt(t.grossProfit) - BigInt(t.merchantFees) - BigInt(t.expenses) - BigInt(t.differences)).toString();
    }

    const closing = await q<{ account: string; value: string; opening: string }>(sql`
      select l.account, sum(l.debit - l.credit)::text as value,
        coalesce(sum(l.debit - l.credit) filter (where j.occurred_at < ${from}::timestamptz), 0)::text as opening
      from shop_journal_lines l join shop_journals j on j.id = l.journal_id
      where j.origin = ${origin} and j.occurred_at < ${until}::timestamptz group by 1`);
    const balance = (account: string, sign = BigInt(1)) => (BigInt(closing.find(c => c.account === account)?.value ?? "0") * sign).toString();
    const position = { cash: balance(A.bank), openingCash: closing.find(c => c.account === A.bank)?.opening ?? "0", receivable: balance(A.receivable),
      customerLiability: balance(A.customer, -BigInt(1)), refundPayable: balance(A.refundPayable, -BigInt(1)), supplierBook: balance(A.supplier), inProcess: balance(A.inProcess) };

    const products = await q<{ id: number; name: string; category: string; units: number; sales: string; cost: string; profit: string; refunded: string }>(sql`
      with sold as (
        select l.order_item_id, sum(case when l.account = ${A.sales} then l.credit - l.debit when l.account = ${A.discount} then l.credit - l.debit else 0 end) as sales,
          sum(case when l.account = ${A.cogs} then l.debit - l.credit else 0 end) as cost, count(*) filter (where l.account = ${A.sales}) as units
        from shop_journal_lines l join shop_journals j on j.id = l.journal_id where ${within} and l.order_item_id is not null group by 1),
      returned as (select f.order_item_id, sum(f.amount) as refunded from shop_refund_lines f join shop_journals j on j.source_type = 'refund'
        and j.source_id = f.refund_id and j.kind = 'REFUND_PAID' where ${within} group by 1)
      select p.id, p.name, c.name as category, coalesce(sum(s.units), 0)::int as units, coalesce(sum(s.sales), 0)::text as sales, coalesce(sum(s.cost), 0)::text as cost,
        coalesce(sum(s.sales - s.cost), 0)::text as profit, coalesce(sum(r.refunded), 0)::text as refunded
      from shop_order_items i left join sold s on s.order_item_id = i.id left join returned r on r.order_item_id = i.id
        join shop_product_variants v on v.id = i.product_variant_id join shop_products p on p.id = v.product_id join shop_categories c on c.id = p.category_id
      where (s.order_item_id is not null and (s.units > 0 or s.cost <> 0)) or r.order_item_id is not null
      group by p.id, c.id order by sum(s.sales) desc nulls last, p.id`);
    const categories = [...new Set(products.map(p => p.category))].map(name => {
      const rows = products.filter(p => p.category === name);
      const sum = (key: "sales" | "cost" | "profit" | "refunded") => rows.reduce((n, r) => n + BigInt(r[key]), BigInt(0)).toString();
      return { name, units: rows.reduce((n, r) => n + r.units, 0), sales: sum("sales"), cost: sum("cost"), profit: sum("profit"), refunded: sum("refunded") };
    });
    const paymentMethods = await q<{ method: string; count: number; amount: string; customerFee: string; merchantFee: string }>(sql`
      select coalesce(p.payment_method, 'Lainnya') as method, count(*)::int as count, sum(coalesce(p.total_amount, p.amount))::text as amount,
        sum(p.customer_fee)::text as "customerFee", sum(p.merchant_fee)::text as "merchantFee"
      from shop_journals j join shop_payments p on p.id = j.payment_id where ${within} and j.kind = 'PAYMENT' group by 1 order by sum(coalesce(p.total_amount, p.amount)) desc, 1`);
    const expenses = await q<{ category: string; amount: string }>(sql`
      select coalesce(l.category, 'Lainnya') as category, sum(l.debit - l.credit)::text as amount from shop_journal_lines l join shop_journals j on j.id = l.journal_id
      where ${within} and l.account = ${A.operating} group by 1 having sum(l.debit - l.credit) <> 0 order by sum(l.debit - l.credit) desc, 1`);
    const supplierCosts = await q<{ provider: string; purchases: number; usdt: string; cost: string }>(sql`
      select v.name as provider, (count(*) filter (where l.credit > 0))::int as purchases, sum(-l.usdt)::text as usdt, sum(l.credit - l.debit)::text as cost
      from shop_journal_lines l join shop_journals j on j.id = l.journal_id join shop_providers v on v.id = l.provider_id
      where ${within} and j.kind = 'PURCHASE' and l.account = ${A.supplier} group by v.id order by v.id`);
    const refundRows = await q<{ id: number; invoice: string; amount: string; reason: string; day: string }>(sql`
      select r.id, o.invoice_number as invoice, r.amount::text as amount, r.reason, to_char(j.occurred_at at time zone 'Asia/Makassar', 'YYYY-MM-DD') as day
      from shop_journals j join shop_refunds r on r.id = j.source_id join shop_orders o on o.id = r.order_id
      where ${within} and j.kind = 'REFUND_PAID' order by j.occurred_at desc, r.id desc`);
    const settlementRows = await q<{ id: number; reference: string; gateway: string; status: string; expected: string; received: string; adjustment: string; remaining: string; due: string | null }>(sql`
      select s.id, s.reference, g.name as gateway, s.status::text as status, s.expected::text as expected, s.received::text as received, s.adjustment::text as adjustment,
        (s.expected - s.received - s.adjustment)::text as remaining, to_char(s.due_at at time zone 'Asia/Makassar', 'YYYY-MM-DD') as due
      from shop_settlements s join shop_payment_gateways g on g.id = s.payment_gateway_id
      where s.created_at >= ${from}::timestamptz and s.created_at < ${until}::timestamptz order by s.id desc`);

    const adjustments = await tx.select({ id: financeEntries.id, at: financeEntries.occurredAt, kind: financeEntries.kind, category: financeEntries.category,
      amount: financeEntries.amount, fee: financeEntries.fee, note: financeEntries.note, usdt: financeEntries.usdt, provider: providers.name, source: financeEntries.source,
      reference: financeEntries.reference, proofUrl: financeEntries.proofUrl, reversalOf: financeEntries.reversalOf,
      reversed: sql<boolean>`exists(select 1 from shop_finance_entries r where r.reversal_of = shop_finance_entries.id)` })
      .from(financeEntries).leftJoin(providers, eq(financeEntries.providerId, providers.id))
      .where(and(gte(financeEntries.occurredAt, start), lt(financeEntries.occurredAt, end))).orderBy(desc(financeEntries.occurredAt), desc(financeEntries.id));

    const accountRows = await q<{ id: number; name: string; code: string; active: boolean; balance: string; book: string }>(sql`
      select v.id, v.name, v.code, v.is_active as active, coalesce(b.usdt, 0)::text as balance, coalesce(b.book, 0)::text as book from shop_providers v
      left join (select l.provider_id, sum(l.usdt) as usdt, sum(l.debit - l.credit) as book from shop_journal_lines l join shop_journals j on j.id = l.journal_id
        where l.account = ${A.supplier} and j.origin = ${origin} and j.occurred_at < ${until}::timestamptz group by 1) b on b.provider_id = v.id
      where v.currency = 'USDT' and v.deleted_at is null order by v.id`);
    const checks = await tx.selectDistinctOn([supplierBalances.providerId]).from(supplierBalances)
      .orderBy(supplierBalances.providerId, desc(supplierBalances.id));
    const history = await tx.select({ providerId: supplierBalances.providerId, at: supplierBalances.checkedAt, actual: supplierBalances.actual, book: supplierBalances.book })
      .from(supplierBalances).where(and(gte(supplierBalances.checkedAt, start), lt(supplierBalances.checkedAt, end))).orderBy(supplierBalances.id).limit(500);
    const [fx] = await tx.select({ rate: exchangeRates.rate, at: exchangeRates.effectiveAt }).from(exchangeRates)
      .where(and(eq(exchangeRates.baseCurrency, "USDT"), eq(exchangeRates.targetCurrency, "IDR"), lt(exchangeRates.effectiveAt, new Date())))
      .orderBy(desc(exchangeRates.effectiveAt)).limit(1);
    const [counts] = await tx.select({
      waiting: sql<number>`count(*) filter(where ${orders.status} = 'WAITING_PAYMENT')::int`,
      processing: sql<number>`count(*) filter(where ${orders.status} = 'PROCESSING')::int`,
      partial: sql<number>`count(*) filter(where ${orders.status} = 'PARTIALLY_COMPLETED')::int`,
      review: sql<number>`count(*) filter(where ${orders.status} in ('MANUAL_REVIEW','REVIEW')
        or exists(select 1 from shop_payments p where p.order_id = shop_orders.id and p.review_reason = 'DUPLICATE_PAYMENT'))::int`,
      customers: sql<number>`count(distinct ${orders.customerId})::int`,
    }).from(orders);
    const [latest] = await tx.select({ at: sql<string | null>`max(${journals.createdAt})::text` }).from(journals).where(eq(journals.origin, origin));

    return { demo: origin === "DEMO", origin, range: { from: range.from, to: range.to, group: range.group, timezone: "Asia/Makassar" }, dataAsOf: latest.at,
      total: { ...total, grossMargin: ratio(total.grossProfit, total.sales), operatingMargin: ratio(total.profit, total.sales) }, position,
      daily: Array.from(buckets, ([date, t]) => ({ ...t, date })), products, categories, paymentMethods, expenses, supplierCosts, refunds: refundRows,
      settlements: settlementRows, counts, rate: fx?.rate ?? null, rateAt: fx?.at ?? null, adjustments, balanceHistory: history,
      accounts: accountRows.map(a => {
        const check = checks.find(c => c.providerId === a.id);
        return { ...a, balance: new D(a.balance).toFixed(), actual: check?.actual ?? null, difference: check?.difference ?? null, checkedAt: check?.checkedAt ?? null,
          resolution: check?.resolution ?? null };
      }) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
export type FinanceReport = Awaited<ReturnType<typeof finance>>;

export const journalQuery = period.and(z.object({ account: z.string().regex(/^\d{4}$/).optional(), order: z.coerce.number().int().positive().optional(),
  offset: z.coerce.number().int().min(0).max(1000000).default(0) }));
/** Penelusuran dari KPI ke transaksi sumber. */
export async function journalPage(db: ShopDb, input: z.input<typeof journalQuery>, limit = 25) {
  const { account, order, offset, ...range } = journalQuery.parse(input);
  const { start, end } = bounds(range);
  const rows = await db.select({ id: journals.id, kind: journals.kind, memo: journals.memo, at: journals.occurredAt, day: localDate(journals.occurredAt), sourceType: journals.sourceType,
    sourceId: journals.sourceId, orderId: journals.orderId, actor: journals.actor, correlationId: journals.correlationId, reversalOf: journals.reversalOf,
    currency: journals.currency, original: journals.originalAmount, rate: journals.rate,
    lines: sql<{ account: string; name: string; debit: string; credit: string }[]>`(select json_agg(json_build_object('account', l.account, 'name', a.name,
      'debit', l.debit::text, 'credit', l.credit::text) order by l.id) from shop_journal_lines l join shop_ledger_accounts a on a.code = l.account where l.journal_id = shop_journals.id)` })
    .from(journals).where(and(eq(journals.origin, shopConfig().origin), gte(journals.occurredAt, start), lt(journals.occurredAt, end),
      order ? eq(journals.orderId, order) : undefined,
      account ? sql`exists (select 1 from shop_journal_lines x where x.journal_id = shop_journals.id and x.account = ${account})` : undefined))
    .orderBy(desc(journals.occurredAt), desc(journals.id)).limit(limit + 1).offset(offset);
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}
export { midnight };

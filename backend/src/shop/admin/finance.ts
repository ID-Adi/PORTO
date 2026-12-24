import Decimal from "decimal.js-light";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { financeEntries as entries, financialAudit, providers } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { postEntry } from "../journal.js";

const D = Decimal.clone({ precision: 80 });
export const midnight = (day: string) => Date.parse(day + "T00:00:00+08:00");
export const localDay = (at: Date) => new Date(at.getTime() + 28800000).toISOString().slice(0, 10);
export const date = z.iso.date().refine(v => v >= "2000-01-01" && v <= "2100-12-31");
export const period = z.object({ from: date, to: date }).refine(r =>
  r.from <= r.to && midnight(r.to) - midnight(r.from) < 1100 * 86400000);
export function bounds(input: z.infer<typeof period>) {
  const { from, to } = period.parse(input);
  return { start: new Date(midnight(from)), end: new Date(midnight(to) + 86400000) };
}
const common = { date: date.refine(d => d <= localDay(new Date())), amount: z.string().regex(/^[1-9]\d{0,20}$/),
  note: z.string().trim().min(3).max(220), idempotencyKey: z.uuid() };
export const expenseCategories = ["Domain", "Hosting", "Server", "Pemasaran", "Langganan", "Operasional", "Transaksi", "Lainnya"] as const;
const usdt = z.string().regex(/^\d{1,18}(\.\d{1,10})?$/).refine(n => new D(n).gt(0));
const evidence = { source: z.string().trim().max(120).optional(), reference: z.string().trim().max(120).optional(),
  proofUrl: z.url({ protocol: /^https$/ }).max(500).optional() };
const supplierEntry = { ...common, ...evidence, providerId: z.int().positive(), usdt };
export const entryDto = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, ...evidence, kind: z.literal("EXPENSE"), category: z.enum(expenseCategories) }),
  // amount adalah seluruh IDR yang dibayar termasuk fee. fee hanya rincian, tidak ditambahkan lagi ke biaya perolehan.
  z.strictObject({ ...supplierEntry, kind: z.literal("TOPUP"), fee: z.string().regex(/^\d{1,20}$/).default("0") }),
  z.strictObject({ ...supplierEntry, kind: z.literal("SUPPLIER_REFUND") }),
  // Saldo awal memakai source OPENING. Penyesuaian lain lewat rekonsiliasi supplier.
  z.strictObject({ ...supplierEntry, kind: z.literal("ADJUSTMENT_IN"), source: z.literal("OPENING") }),
]).refine(e => e.kind !== "TOPUP" || BigInt(e.fee) < BigInt(e.amount));
export const reversalDto = z.strictObject({ idempotencyKey: z.uuid(), note: common.note });

export async function record(db: ShopDb, actor: string, raw: z.input<typeof entryDto> | (z.infer<typeof reversalDto> & { reversalOf: number })) {
  return db.transaction(async tx => {
    const data = "reversalOf" in raw ? reversalDto.extend({ reversalOf: z.int().positive() }).parse(raw) : entryDto.parse(raw);
    const { idempotencyKey, note } = data;
    const [old] = await tx.select().from(entries).where(eq(entries.idempotencyKey, idempotencyKey));
    if (old) {
      const same = "reversalOf" in data ? old.reversalOf === data.reversalOf :
        !old.reversalOf && localDay(old.occurredAt) === data.date && old.amount === data.amount &&
        old.kind === data.kind && (data.kind === "EXPENSE" ? old.category === data.category :
          old.providerId === data.providerId && new D(old.usdt).eq(data.usdt));
      if (same && actor === old.actor && note === old.note) return { id: old.id };
      throw Error("KEY_CONFLICT");
    }
    let fields: typeof entries.$inferInsert;
    if ("reversalOf" in data) {
      const [first] = await tx.select().from(entries).where(eq(entries.id, data.reversalOf)).for("update");
      if (!first || first.reversalOf) throw Error("INVALID_STATE");
      const { kind, amount, usdt, providerId, category, fee, source, reference } = first;
      fields = { kind, amount, usdt, providerId, category, fee, source, reference, actor, ...data, occurredAt: new Date() };
    } else {
      if (data.kind !== "EXPENSE") {
        const [provider] = await tx.select().from(providers).where(and(eq(providers.id, data.providerId), eq(providers.currency, "USDT")));
        if (!provider) throw Error("NOT_FOUND");
      }
      fields = { idempotencyKey, note, actor, amount: data.amount, kind: data.kind, occurredAt: new Date(midnight(data.date)),
        source: data.source, reference: data.reference, proofUrl: "proofUrl" in data ? data.proofUrl : undefined,
        ...(data.kind === "EXPENSE" ? { category: data.category } : { usdt: data.usdt, providerId: data.providerId,
          category: { TOPUP: "Top up", SUPPLIER_REFUND: "Refund supplier", ADJUSTMENT_IN: "Saldo awal" }[data.kind], fee: data.kind === "TOPUP" ? data.fee : "0" }) };
    }
    const [row] = await tx.insert(entries).values(fields).onConflictDoNothing().returning();
    if (!row) throw Error("KEY_CONFLICT");
    await tx.insert(financialAudit).values({ actor, action: fields.reversalOf ? "REVERSE" : fields.kind,
      entity: "entry:" + row.id, details: { amount: fields.amount, reversalOf: fields.reversalOf } });
    await postEntry(tx, row, shopConfig().origin);
    return { id: row.id };
  });
}

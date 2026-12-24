import { and, desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import { financeEntries, financialAudit, recurringExpenses } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { postEntry } from "../journal.js";
import { date, expenseCategories, localDay, midnight } from "./finance.js";

export const recurringDto = z.strictObject({ category: z.enum(expenseCategories), amount: z.string().regex(/^[1-9]\d{0,20}$/), note: z.string().trim().min(3).max(200),
  every: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]), startsOn: date, endsOn: date.optional() }).refine(v => !v.endsOn || v.endsOn >= v.startsOn);

/** Dihitung dari tanggal awal, bukan dari jadwal terakhir. Tanggal 31 tetap kembali ke 31 setelah bulan pendek. */
export function occurrence(startsOn: string, every: "WEEKLY" | "MONTHLY" | "YEARLY", index: number) {
  const [y, m, d] = startsOn.split("-").map(Number);
  if (every === "WEEKLY") return new Date(Date.UTC(y, m - 1, d + index * 7)).toISOString().slice(0, 10);
  const month = m - 1 + index * (every === "MONTHLY" ? 1 : 12);
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
}
export const listRecurring = (db: ShopDb) => db.select().from(recurringExpenses).orderBy(desc(recurringExpenses.isActive), recurringExpenses.nextOn).limit(200);

export async function createRecurring(db: ShopDb, actor: string, input: z.infer<typeof recurringDto>) {
  const data = recurringDto.parse(input);
  return db.transaction(async tx => {
    const [row] = await tx.insert(recurringExpenses).values({ ...data, nextOn: data.startsOn, actor }).returning();
    await tx.insert(financialAudit).values({ actor, action: "RECURRING_CREATE", entity: "recurring:" + row.id, details: data });
    return row;
  });
}
export async function toggleRecurring(db: ShopDb, actor: string, id: number, isActive: boolean) {
  return db.transaction(async tx => {
    const [old] = await tx.select().from(recurringExpenses).where(eq(recurringExpenses.id, id)).for("update");
    if (!old) throw Error("NOT_FOUND");
    // Masa jeda tidak ditagih surut saat jadwal diaktifkan kembali.
    let index = old.occurrence;
    if (isActive && !old.isActive) while (occurrence(old.startsOn, old.every, index) < localDay(new Date())) index++;
    const [row] = await tx.update(recurringExpenses).set({ isActive, occurrence: index, nextOn: occurrence(old.startsOn, old.every, index) }).where(eq(recurringExpenses.id, id)).returning();
    await tx.insert(financialAudit).values({ actor, action: "RECURRING_" + (isActive ? "ON" : "OFF"), entity: "recurring:" + id });
    return row;
  });
}

/** Kunci entri memakai ID jadwal dan tanggal, sehingga dua worker tidak membukukan beban yang sama. */
export async function postRecurring(db: ShopDb, today = localDay(new Date())) {
  let posted = 0;
  for (;;) {
    const done = await db.transaction(async tx => {
      const [row] = await tx.select().from(recurringExpenses).where(and(eq(recurringExpenses.isActive, true), lte(recurringExpenses.nextOn, today)))
        .orderBy(recurringExpenses.nextOn, recurringExpenses.id).limit(1).for("update", { skipLocked: true });
      if (!row) return false;
      if (row.endsOn && row.nextOn > row.endsOn) {
        await tx.update(recurringExpenses).set({ isActive: false }).where(eq(recurringExpenses.id, row.id));
        return true;
      }
      const [entry] = await tx.insert(financeEntries).values({ kind: "EXPENSE", category: row.category, amount: row.amount, note: row.note, actor: row.actor, source: "RECURRING",
        reference: "recurring:" + row.id, occurredAt: new Date(midnight(row.nextOn)), idempotencyKey: `recurring:${row.id}:${row.nextOn}` }).onConflictDoNothing().returning();
      if (entry) { await postEntry(tx, entry, shopConfig().origin); posted++; }
      await tx.update(recurringExpenses).set({ occurrence: row.occurrence + 1, nextOn: occurrence(row.startsOn, row.every, row.occurrence + 1) }).where(eq(recurringExpenses.id, row.id));
      return true;
    });
    if (!done) return posted;
  }
}

import { eq } from "drizzle-orm";
import { z } from "zod";
import { user } from "../db/schema/auth.js";
import { financialAudit, shopStaff } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";

export const permissions = ["shop.product.manage", "shop.supplier.sync", "shop.pricing.manage", "shop.order.review",
  "shop.refund.request", "shop.refund.approve", "shop.finance.view", "shop.finance.post", "shop.finance.reverse",
  "shop.delivery.reveal", "shop.chat.manage", "shop.settings.manage"] as const;
export type Permission = typeof permissions[number];
export type Actor = { id: string; email: string; role?: string | null };

export const isAdmin = (actor: Actor) => actor.role === "admin" || (!!process.env.ADMIN_EMAIL && actor.email === process.env.ADMIN_EMAIL);

/**
 * Admin tanpa baris staff memegang semua izin toko kecuali membuka isi dari supplier, yang harus diberikan eksplisit. Isi manual: lihat canReveal.
 * Baris staff berlaku apa adanya, juga untuk akun nonadmin. Role portfolio tidak berubah.
 */
export async function permissionsOf(db: ShopDb, actor: Actor): Promise<Permission[]> {
  const [row] = await db.select().from(shopStaff).where(eq(shopStaff.userId, actor.id));
  if (row) return permissions.filter(p => row.permissions.includes(p));
  return isAdmin(actor) ? permissions.filter(p => p !== "shop.delivery.reveal") : [];
}
/** Isi yang ditulis admin sendiri boleh dibuka lagi oleh admin tanpa baris staff. Isi dari supplier tetap butuh izin khusus. */
export async function canReveal(db: ShopDb, actor: Actor, manual: boolean) {
  const held = await permissionsOf(db, actor);
  if (held.includes("shop.delivery.reveal")) return true;
  if (!manual || !isAdmin(actor) || !held.includes("shop.order.review")) return false;
  return !(await db.select({ id: shopStaff.userId }).from(shopStaff).where(eq(shopStaff.userId, actor.id))).length;
}
export async function requirePermission(db: ShopDb, actor: Actor, permission: Permission) {
  if (!(await permissionsOf(db, actor)).includes(permission)) throw Error("FORBIDDEN");
}

export const staffDto = z.strictObject({ email: z.email(), permissions: z.array(z.enum(permissions)).max(permissions.length).nullable() });
export async function listStaff(db: ShopDb) {
  return db.select({ userId: user.id, name: user.name, email: user.email, permissions: shopStaff.permissions, updatedAt: shopStaff.updatedAt })
    .from(shopStaff).innerJoin(user, eq(user.id, shopStaff.userId)).orderBy(user.email).limit(200);
}
/** permissions null menghapus baris, sehingga akun kembali ke hak bawaan role-nya. */
export async function saveStaff(db: ShopDb, actor: Actor, input: z.infer<typeof staffDto>) {
  const data = staffDto.parse(input);
  if (!isAdmin(actor)) throw Error("FORBIDDEN");
  return db.transaction(async tx => {
    const [target] = await tx.select({ id: user.id }).from(user).where(eq(user.email, data.email)).for("update");
    if (!target) throw Error("NOT_FOUND");
    const [before] = await tx.select().from(shopStaff).where(eq(shopStaff.userId, target.id));
    if (data.permissions === null) await tx.delete(shopStaff).where(eq(shopStaff.userId, target.id));
    else {
      const values = { permissions: [...new Set(data.permissions)], grantedBy: actor.id, updatedAt: new Date() };
      await tx.insert(shopStaff).values({ userId: target.id, ...values }).onConflictDoUpdate({ target: shopStaff.userId, set: values });
    }
    await tx.insert(financialAudit).values({ actor: actor.id, action: "STAFF_UPDATE", entity: "user:" + target.id,
      details: { before: before?.permissions ?? null, after: data.permissions } });
    return { userId: target.id, permissions: data.permissions };
  });
}

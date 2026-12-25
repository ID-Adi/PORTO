import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { deliveryFiles, financialAudit, orderItems, orders, providerOrders as jobs } from "../db/schema/shop.js";
import type { ShopDb } from "./database.js";
import { sealBytes, unsealBytes } from "./secrets.js";

export const maxFiles = 5, maxFileBytes = 5 * 1024 * 1024, maxTotalBytes = 8 * 1024 * 1024;
/** Batas body JSON: total berkas dalam base64 ditambah ruang untuk isi unit. */
export const maxDeliveryBody = Math.ceil(maxTotalBytes * 4 / 3) + 1024 * 1024;

export const fileDto = z.strictObject({
  name: z.string().trim().min(1).max(150).regex(/^[^/\\\p{C}]+$/u), content: z.base64().min(1).max(Math.ceil(maxFileBytes / 3) * 4),
});
type Input = z.output<typeof fileDto>;

/** Jenis ditentukan dari isinya, bukan dari klaim browser. Nama harus cocok dengan isi itu. */
function kindOf(name: string, data: Buffer) {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase(), head = data.toString("latin1", 0, 12);
  if (ext === "pdf" && head.startsWith("%PDF-")) return "application/pdf";
  if (ext === "png" && head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if ((ext === "jpg" || ext === "jpeg") && head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (ext === "webp" && head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  if (ext === "gif" && /^GIF8[79]a/.test(head)) return "image/gif";
  if (ext === "md" && !data.includes(0)) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(data); return "text/markdown"; } catch { /* bukan teks */ }
  }
  throw Error("FILE_TYPE");
}

const binding = (key: string, position: number) => `${key}:file:${position}`;

export async function saveFiles(tx: ShopDb, job: Pick<typeof jobs.$inferSelect, "id" | "idempotencyKey">, files: Input[]) {
  if (!files.length) return;
  const parsed = files.map(f => ({ name: f.name, data: Buffer.from(f.content, "base64") }));
  if (parsed.some(f => f.data.length > maxFileBytes) || parsed.reduce((n, f) => n + f.data.length, 0) > maxTotalBytes) throw Error("FILE_SIZE");
  await tx.insert(deliveryFiles).values(parsed.map(({ name, data }, position) => ({
    providerOrderId: job.id, position, name, mimeType: kindOf(name, data), size: data.length,
    contentEncrypted: sealBytes(data, binding(job.idempotencyKey, position)),
  })));
}

/** Hanya nama dan ukuran. Isinya keluar lewat openFile. */
export async function filesOf(db: ShopDb, jobIds: number[]) {
  if (!jobIds.length) return [];
  return db.select({ id: deliveryFiles.id, jobId: deliveryFiles.providerOrderId, name: deliveryFiles.name, mimeType: deliveryFiles.mimeType, size: deliveryFiles.size })
    .from(deliveryFiles).where(inArray(deliveryFiles.providerOrderId, jobIds)).orderBy(asc(deliveryFiles.providerOrderId), asc(deliveryFiles.position));
}

/** Aturannya sama dengan revealDelivery: pemilik selama hak bayar masih ada, atau staf yang izinnya sudah diperiksa di rute. */
export async function openFile(db: ShopDb, actor: { id: string }, fileId: number, by: "owner" | "staff") {
  const [row] = await db.select({ f: deliveryFiles, key: jobs.idempotencyKey, customerId: orders.customerId, paymentStatus: orders.paymentStatus })
    .from(deliveryFiles).innerJoin(jobs, eq(jobs.id, deliveryFiles.providerOrderId)).innerJoin(orderItems, eq(orderItems.id, jobs.orderItemId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId)).where(eq(deliveryFiles.id, fileId));
  if (!row || (by === "owner" && row.customerId !== actor.id)) throw Error("NOT_FOUND");
  if (by === "owner" && !["PAID", "PARTIALLY_REFUNDED"].includes(row.paymentStatus)) throw Error("INVALID_STATE");
  const data = unsealBytes(row.f.contentEncrypted, binding(row.key, row.f.position));
  await db.insert(financialAudit).values({ actor: actor.id, action: "DELIVERY_FILE", entity: "delivery_file:" + fileId, details: { by } });
  return { name: row.f.name, type: row.f.mimeType, data };
}

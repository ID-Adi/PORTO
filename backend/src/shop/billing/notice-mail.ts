import { and, desc, eq } from "drizzle-orm";
import { methods, orderItems, orders, payments, providerOrders, providers, refunds } from "../../db/schema/shop.js";
import { renderMail, shopBrand, type MailContent } from "../../lib/mail-layout.js";
import type { ShopDb } from "../database.js";
import { readSettings } from "../settings.js";
import { money, when } from "./invoice.js";

type Copy = { subject: string; title: string; intro: string; badge: NonNullable<MailContent["badge"]>; button: string; done?: number; notes?: string[] };
const stages = ["Dipesan", "Dibayar", "Diproses", "Selesai"];
const copies = {
  INVOICE: { subject: "Menunggu pembayaran", title: "Pesananmu sudah dibuat", intro: "Selesaikan pembayaran sebelum batas waktu supaya pesanan bisa diproses.", badge: { label: "Menunggu pembayaran", tone: "wait" }, button: "Bayar sekarang", done: 1,
    notes: ["Bayar hanya lewat halaman pesanan di shop.pawa.my.id dengan nominal yang sama persis."] },
  PAID: { subject: "Pembayaran diterima", title: "Pembayaranmu sudah kami terima", intro: "Terima kasih. Kami kabari lagi lewat email saat produknya siap.", badge: { label: "Lunas", tone: "ok" }, button: "Lihat pesanan", done: 2,
    notes: ["Invoice PDF bisa diunduh di halaman pesanan."] },
  PROCESSING: { subject: "Pesanan diproses", title: "Pesananmu sedang diproses", intro: "Kami sedang menyiapkan produkmu. Kamu tidak perlu melakukan apa pun.", badge: { label: "Diproses", tone: "info" }, button: "Lihat pesanan", done: 3 },
  COMPLETED: { subject: "Produkmu sudah siap", title: "Produkmu sudah siap dipakai", intro: "Buka halaman pesanan untuk melihat akun, kode, atau file yang kamu beli.", badge: { label: "Selesai", tone: "ok" }, button: "Buka produk", done: 4,
    notes: ["Demi keamanan, isi produk tidak dikirim lewat email. Masuk dengan akun yang kamu pakai saat membeli.", "Invoice PDF bisa diunduh di halaman pesanan."] },
  EXPIRED: { subject: "Waktu pembayaran habis", title: "Waktu pembayaran sudah habis", intro: "Kami belum menerima pembayaran sampai batas waktunya.", badge: { label: "Kedaluwarsa", tone: "stop" }, button: "Periksa pesanan",
    notes: ["Sudah telanjur membayar? Jangan bayar lagi. Hubungi kami lewat chat di toko dan sertakan nomor invoice."] },
  REVIEW: { subject: "Pesanan sedang diperiksa", title: "Pesananmu sedang kami periksa", intro: "Tim PAWA perlu memeriksa pesanan ini dulu. Kamu tidak perlu membayar lagi.", badge: { label: "Diperiksa", tone: "wait" }, button: "Lihat pesanan" },
  REFUND_PROCESSING: { subject: "Refund diproses", title: "Pengembalian danamu sedang diproses", intro: "Kami kabari lagi setelah dana dikembalikan.", badge: { label: "Refund diproses", tone: "info" }, button: "Lihat pesanan" },
  REFUND_COMPLETED: { subject: "Refund selesai", title: "Danamu sudah dikembalikan", intro: "Pengembalian dana untuk pesanan ini sudah diproses.", badge: { label: "Refund selesai", tone: "ok" }, button: "Lihat pesanan",
    notes: ["Waktu dana masuk bergantung pada bank atau e-wallet yang kamu pakai."] },
  FULFILL: { subject: "Pesanan baru perlu dikirim", title: "Ada pesanan yang perlu dikirim", intro: "Pembeli sudah membayar. Beli produknya di supplier, lalu isi hasilnya di detail pesanan.", badge: { label: "Perlu dikirim", tone: "wait" }, button: "Proses pesanan" },
  ADMIN: { subject: "Transaksi perlu ditinjau", title: "Ada transaksi yang perlu ditinjau", intro: "Periksa detail pesanan ini sebelum melakukan tindakan lanjutan.", badge: { label: "Perlu ditinjau", tone: "stop" }, button: "Tinjau pesanan" },
} satisfies Record<string, Copy>;
export type NoticeKind = keyof typeof copies;
export const isStaff = (kind: string) => kind === "ADMIN" || kind === "FULFILL";

/** entity adalah ID refund untuk email refund. Isi produk yang dikirim tidak pernah dimuat. */
export async function noticeMail(db: ShopDb, order: typeof orders.$inferSelect, kind: NoticeKind, entity: number) {
  const copy: Copy = copies[kind], staff = isStaff(kind);
  const lines = await db.select({ id: orderItems.id, name: orderItems.productName, variant: orderItems.variantName, quantity: orderItems.quantity, subtotal: orderItems.subtotal })
    .from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const [paid] = await db.select({ method: methods.name, name: payments.paymentMethod, paidAt: payments.paidAt, expiredAt: payments.expiredAt, review: payments.reviewReason })
    .from(payments).leftJoin(methods, eq(methods.id, payments.paymentMethodId)).where(eq(payments.orderId, order.id)).orderBy(desc(payments.accepted), desc(payments.id)).limit(1);
  const facts: { label: string; value: string }[] = [{ label: "Nomor invoice", value: order.invoiceNumber }];
  const add = (label: string, value: string | null | undefined) => { if (value) facts.push({ label, value }); };
  if (staff) add("Pembeli", order.customerEmail);
  add("Tanggal pesanan", when(order.createdAt));
  add("Metode bayar", paid?.method ?? paid?.name);
  if (kind === "INVOICE") add("Bayar sebelum", when(paid?.expiredAt ?? order.expiredAt));
  else if (paid?.paidAt) add("Tanggal bayar", when(paid.paidAt));
  if (kind.startsWith("REFUND")) {
    const [refund] = await db.select({ amount: refunds.amount, at: refunds.completedAt }).from(refunds).where(and(eq(refunds.id, entity), eq(refunds.orderId, order.id)));
    if (refund) { add("Dana dikembalikan", money(refund.amount)); if (refund.at) add("Tanggal refund", when(refund.at)); }
  }
  if (staff) {
    const sources = await db.select({ provider: providers.name, cost: providerOrders.unitCost, currency: providerOrders.currency, item: providerOrders.orderItemId }).from(providerOrders)
      .innerJoin(orderItems, eq(orderItems.id, providerOrders.orderItemId)).innerJoin(providers, eq(providers.id, providerOrders.providerId)).where(eq(orderItems.orderId, order.id)).orderBy(providerOrders.id);
    for (const s of sources) {
      const line = lines.find(l => l.id === s.item);
      add(sources.length > 1 ? "Supplier " + line?.name : "Supplier", `${s.provider}, ${s.cost.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(".", ",")} ${s.currency} per unit`);
    }
    if (kind === "ADMIN") add("Kode pemeriksaan", paid?.review);
  }
  const { settings } = await readSettings(db);
  const more = lines.length > 1 ? ` +${lines.length - 1} produk` : "";
  const amounts = [{ label: "Subtotal", value: money(order.subtotal) }, ...(order.discount !== "0" ? [{ label: "Diskon", value: money("-" + order.discount) }] : []),
    ...(order.customerFee !== "0" ? [{ label: "Biaya admin", value: money(order.customerFee) }] : []), { label: "Total", value: money(order.grandTotal), strong: true }];
  return {
    fromName: shopBrand.name,
    subject: `${copy.subject} · ${(lines[0]?.name ?? order.invoiceNumber).slice(0, 80)}${more}`,
    ...renderMail({
      brand: staff ? { ...shopBrand, tagline: "Email otomatis untuk admin PAWA Shop." } : shopBrand,
      title: copy.title, intro: copy.intro, badge: copy.badge, preview: `${money(order.grandTotal)} · ${copy.intro}`,
      ...(copy.done && { steps: { labels: stages, done: copy.done } }),
      items: lines.map(l => ({ name: l.name, note: `${l.variant} × ${l.quantity}`, amount: money(l.subtotal) })), totals: amounts, facts,
      button: { label: copy.button, url: staff ? "https://pawa.my.id/admin/shop?tab=pesanan&id=" + order.id : "https://shop.pawa.my.id/orders/" + order.invoiceNumber },
      notes: [...(order.origin === "LIVE" ? [] : ["SIMULASI. Ini bukan transaksi asli."]), ...(copy.notes ?? []),
        ...(staff ? [] : ["Butuh bantuan? Buka chat di shop.pawa.my.id" + (settings.supportEmail ? ` atau kirim email ke ${settings.supportEmail}.` : ".")])],
    }),
  };
}

import { and, desc, eq } from "drizzle-orm";
import { methods, orderItems, orders, payments, refunds } from "../../db/schema/shop.js";
import { buildPdf } from "../admin/export.js";
import type { ShopDb } from "../database.js";
import { readSettings } from "../settings.js";

// Lebar glyph Helvetica (AFM) untuk ASCII 32 sampai 126, supaya angka rata kanan dan nama panjang bisa dipotong baris.
const regular = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,
  667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,
  556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const bold = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,
  722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,
  556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const extra: Record<string, string> = { "–": "\x96", "—": "\x97", "‘": "\x91", "’": "\x92", "“": "\x93", "”": "\x94", "•": "\x95", "…": "\x85", "€": "\x80" };
/** Font bawaan PDF memakai WinAnsi. Karakter di luar itu, misalnya emoji, dibuang. */
const ansi = (v: string) => [...v.normalize("NFC")].map(c => extra[c] ?? (/[\x20-\x7E\xA0-\xFF]/.test(c) ? c : c.normalize("NFKD").replace(/[^\x20-\x7E]/g, ""))).join("").replace(/\s+/g, " ").trim();
const width = (v: string, size: number, strong = false) => [...v].reduce((n, c) => n + ((strong ? bold : regular)[c.charCodeAt(0) - 32] ?? 600), 0) * size / 1000;

export function wrap(value: string, size: number, max: number, strong = false) {
  const lines: string[] = [];
  let line = "";
  for (const word of ansi(value).split(" ")) {
    let rest = word;
    if (line && width(line + " " + rest, size, strong) <= max) { line += " " + rest; continue; }
    if (line) lines.push(line);
    // Kata tanpa spasi yang lebih lebar dari kolom dipotong paksa.
    while (width(rest, size, strong) > max) {
      let n = rest.length;
      while (n > 1 && width(rest.slice(0, n), size, strong) > max) n--;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  return line ? [...lines, line] : lines;
}

// Logo PAWA pada grid 40 x 40, sama dengan shop/src/app/icon.svg: x, y, lebar, tinggi.
const logo = [[7, 10, 3, 20], [7, 10, 10, 3], [14, 10, 3, 11], [7, 18, 10, 3], [20, 10, 3, 20], [25, 18, 3, 12], [30, 10, 3, 20], [20, 27, 13, 3]];

export const money = (n: string) => (n.startsWith("-") ? "-Rp" : "Rp") + n.replace("-", "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const when = (d: Date) => d.toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Makassar" }) + " WITA";

export type Invoice = { number: string; email: string; createdAt: Date; paidAt: Date; method: string; status: string; live: boolean; support: string;
  lines: { name: string; variant: string; quantity: number; price: string; subtotal: string }[];
  subtotal: string; discount: string; fee: string; total: string; refunded: string };

export function invoicePdf(v: Invoice) {
  const left = 48, right = 547, pages: string[] = [];
  let out: string[] = [], y = 0;
  const text = (x: number, at: number, value: string, size = 10, strong = false, tone = 0.07) =>
    out.push(`${tone} g BT /${strong ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${at.toFixed(2)} Td (${value.replace(/[\\()]/g, "\\$&")}) Tj ET`);
  const end = (x: number, at: number, value: string, size = 10, strong = false, tone = 0.07) => text(x - width(value, size, strong), at, value, size, strong, tone);
  const rule = (at: number, tone = 0.85) => out.push(`${tone} G 0.7 w ${left} ${at.toFixed(2)} m ${right} ${at.toFixed(2)} l S`);
  const open = () => {
    out = [];
    // Sumbu y PDF mengarah ke atas, jadi logo dibalik.
    out.push(`q 0.85 0 0 -0.85 ${left} 796 cm 0 g 0 G 1 w 1.5 1.5 37 37 re S ${logo.map(r => r.join(" ") + " re").join(" ")} f Q`);
    text(left + 44, 780, "PAWA Shop", 18, true);
    text(left + 44, 764, "shop.pawa.my.id", 9, false, 0.4);
    end(right, 780, "INVOICE", 18, true);
    end(right, 764, v.status, 9, true, 0.25);
    rule(748);
    y = 726;
  };
  const table = () => {
    text(left, y, "Produk", 9, false, 0.4); end(360, y, "Jumlah", 9, false, 0.4); end(455, y, "Harga", 9, false, 0.4); end(right, y, "Total", 9, false, 0.4);
    rule(y - 8); y -= 26;
  };
  const next = () => { pages.push(out.join("\n")); open(); };
  open();
  const facts = [["Nomor invoice", v.number], ["Pembeli", v.email], ["Tanggal pesanan", when(v.createdAt)], ["Tanggal bayar", when(v.paidAt)], ["Metode bayar", v.method]];
  for (const [label, value] of facts) {
    text(left, y, label, 10, false, 0.4);
    for (const line of wrap(value, 10, right - 170)) { text(170, y, line); y -= 16; }
  }
  y -= 18;
  table();
  for (const l of v.lines) {
    const name = wrap(l.name, 10, 260, true), note = wrap(l.variant, 9, 260);
    if (y - name.length * 14 - note.length * 13 < 70) { next(); table(); }
    end(360, y, String(l.quantity)); end(455, y, money(l.price)); end(right, y, money(l.subtotal));
    for (const line of name) { text(left, y, line, 10, true); y -= 14; }
    for (const line of note) { text(left, y, line, 9, false, 0.4); y -= 13; }
    rule(y + 2); y -= 16;
  }
  if (y < 210) next();
  const sum = (label: string, value: string, strong = false) => { text(330, y, label, strong ? 12 : 10, strong, strong ? 0.07 : 0.4); end(right, y, value, strong ? 12 : 10, strong); y -= strong ? 22 : 18; };
  y -= 4;
  sum("Subtotal", money(v.subtotal));
  if (v.discount !== "0") sum("Diskon", money("-" + v.discount));
  if (v.fee !== "0") sum("Biaya admin", money(v.fee));
  y -= 4;
  sum("Total dibayar", money(v.total), true);
  if (v.refunded !== "0") sum("Dana dikembalikan", money("-" + v.refunded));
  y -= 24;
  const notes = [...(v.live ? [] : ["SIMULASI. Ini bukan bukti transaksi asli."]), "Invoice ini dibuat otomatis dan sah tanpa tanda tangan. Bukan faktur pajak.",
    ...(v.support ? ["Bantuan: " + v.support] : [])];
  for (const note of notes) for (const line of wrap(note, 9, right - left)) { text(left, y, line, 9, false, 0.4); y -= 14; }
  pages.push(out.join("\n"));
  return buildPdf(pages);
}

/** Hanya untuk pemilik pesanan dan hanya sesudah pembayarannya diterima. */
export async function invoiceForOwner(db: ShopDb, customerId: string, invoice: string) {
  const [row] = await db.select({ o: orders, p: payments, method: methods.name }).from(orders)
    .innerJoin(payments, and(eq(payments.orderId, orders.id), eq(payments.accepted, true))).leftJoin(methods, eq(methods.id, payments.paymentMethodId))
    .where(and(eq(orders.customerId, customerId), eq(orders.invoiceNumber, invoice))).orderBy(desc(payments.id)).limit(1);
  if (!row) {
    const [found] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.customerId, customerId), eq(orders.invoiceNumber, invoice)));
    throw Error(found ? "INVALID_STATE" : "NOT_FOUND");
  }
  const { o, p, method } = row;
  const status = { PAID: "LUNAS", PARTIALLY_REFUNDED: "LUNAS, REFUND SEBAGIAN", REFUNDED: "DANA DIKEMBALIKAN" }[o.paymentStatus as string];
  if (!status || !p.paidAt) throw Error("INVALID_STATE");
  const lines = await db.select({ name: orderItems.productName, variant: orderItems.variantName, quantity: orderItems.quantity, price: orderItems.unitPrice, subtotal: orderItems.subtotal })
    .from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(orderItems.id);
  const back = await db.select({ amount: refunds.amount }).from(refunds).where(and(eq(refunds.orderId, o.id), eq(refunds.paymentId, p.id), eq(refunds.status, "COMPLETED")));
  const { settings } = await readSettings(db);
  return { name: o.invoiceNumber + ".pdf", type: "application/pdf", data: invoicePdf({ number: o.invoiceNumber, email: o.customerEmail, createdAt: o.createdAt, paidAt: p.paidAt,
    method: method ?? p.paymentMethod ?? "-", status, live: o.origin === "LIVE", support: settings.supportEmail || "", lines,
    subtotal: o.subtotal, discount: o.discount, fee: o.customerFee, total: p.totalAmount ?? o.grandTotal,
    refunded: back.reduce((n, r) => n + BigInt(r.amount), BigInt(0)).toString() }) };
}

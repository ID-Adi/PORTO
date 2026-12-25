import { crc32 } from "node:zlib";
import { and, gte, lt, eq, desc } from "drizzle-orm";
import { z } from "zod";
import { gateways, orders, payments } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import { bounds, localDay, period } from "./finance.js";
import { finance, groups, journalPage, type FinanceReport } from "./report.js";

export const reports = ["profit-loss", "cash-flow", "daily", "products", "categories", "payment-methods", "supplier", "expenses", "refunds", "settlements", "payments", "journal"] as const;
export const exportDto = period.and(z.object({ report: z.enum(reports), format: z.enum(["csv", "xlsx", "pdf"]), group: z.enum(groups).default("day") }));
type Column = { title: string; numeric?: boolean };
export type Sheet = { title: string; columns: Column[]; rows: (string | null)[][] };

const n = (title: string): Column => ({ title, numeric: true });
const t = (title: string): Column => ({ title });
const minus = (v: string) => (-BigInt(v)).toString();

export function profitLoss(r: FinanceReport): Sheet {
  const x = r.total;
  return { title: "Laporan laba rugi", columns: [t("Pos"), n("IDR")], rows: [
    ["Penjualan bruto", x.grossSales], ["Diskon penjualan", minus(x.discounts)], ["Retur penjualan", minus(x.salesReturns)], ["Penjualan neto", x.sales],
    ["HPP", minus(x.cost)], ["Laba kotor", x.grossProfit], ["Beban gateway", minus(x.merchantFees)],
    ...r.expenses.map(e => ["Beban " + e.category, minus(e.amount)]), ["Selisih supplier dan settlement", minus(x.differences)], ["Laba operasi", x.profit]] };
}
export function cashFlow(r: FinanceReport): Sheet {
  const x = r.total, p = r.position;
  return { title: "Laporan arus kas", columns: [t("Pos"), n("IDR")], rows: [
    ["Saldo kas awal", p.openingCash], ["Kas masuk", x.cashIn], ["Kas keluar", minus(x.cashOut)], ["Saldo kas akhir", p.cash],
    ["Piutang gateway belum cair", p.receivable], ["Kewajiban pelanggan", p.customerLiability], ["Utang refund", p.refundPayable],
    ["Saldo supplier menurut buku", p.supplierBook], ["Pembelian dalam proses", p.inProcess]] };
}

async function table(db: ShopDb, input: z.output<typeof exportDto>): Promise<Sheet> {
  const { report, format: _format, ...range } = input;
  if (report === "payments") {
    const { start, end } = bounds(range);
    const rows = await db.select({ p: payments, invoice: orders.invoiceNumber, email: orders.customerEmail, gateway: gateways.name }).from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId)).leftJoin(gateways, eq(gateways.id, payments.paymentGatewayId))
      .where(and(eq(orders.origin, shopConfig().origin), gte(payments.createdAt, start), lt(payments.createdAt, end))).orderBy(desc(payments.id));
    return { title: "Pembayaran", columns: [t("Invoice"), t("Email"), t("Metode"), t("Gateway"), t("Status"), n("Total"), n("Biaya pembeli"), n("Biaya merchant"), n("Neto"), t("Dibuat"), t("Dibayar")],
      rows: rows.map(({ p, ...o }) => [o.invoice, o.email, p.paymentMethod, o.gateway, p.status, p.totalAmount ?? p.amount, p.customerFee, p.merchantFee, p.netAmount,
        localDay(p.createdAt), p.paidAt ? localDay(p.paidAt) : null]) };
  }
  if (report === "journal") {
    const rows: Sheet["rows"] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await journalPage(db, { from: range.from, to: range.to, offset }, 500);
      for (const j of page.rows) for (const l of j.lines) rows.push([String(j.id), j.day, j.kind, j.memo, l.account, l.name, l.debit, l.credit, j.reversalOf ? String(j.reversalOf) : null, j.correlationId]);
      if (!page.more) break;
    }
    return { title: "Jurnal", columns: [t("ID"), t("Tanggal"), t("Jenis"), t("Uraian"), t("Akun"), t("Nama akun"), n("Debit"), n("Kredit"), t("Reversal dari"), t("Correlation ID")], rows };
  }
  const r = await finance(db, range);
  switch (report) {
    case "profit-loss": return profitLoss(r);
    case "cash-flow": return cashFlow(r);
    case "daily": return { title: "Penjualan per periode", columns: [t("Periode"), n("Unit"), n("Bruto"), n("Diskon"), n("Retur"), n("Neto"), n("HPP"), n("Beban gateway"), n("Beban operasional"), n("Laba operasi"), n("Pembayaran"), n("Refund")],
      rows: r.daily.map(d => [d.date, String(d.units), d.grossSales, d.discounts, d.salesReturns, d.sales, d.cost, d.merchantFees, d.expenses, d.profit, d.receipts, d.refunds]) };
    case "products": return { title: "Laba per produk", columns: [t("Produk"), t("Kategori"), n("Unit"), n("Penjualan"), n("HPP"), n("Laba kotor"), n("Refund")],
      rows: r.products.map(p => [p.name, p.category, String(p.units), p.sales, p.cost, p.profit, p.refunded]) };
    case "categories": return { title: "Penjualan per kategori", columns: [t("Kategori"), n("Unit"), n("Penjualan"), n("HPP"), n("Laba kotor"), n("Refund")],
      rows: r.categories.map(p => [p.name, String(p.units), p.sales, p.cost, p.profit, p.refunded]) };
    case "payment-methods": return { title: "Performa metode bayar", columns: [t("Metode"), n("Transaksi"), n("Nilai"), n("Biaya pembeli"), n("Biaya merchant")],
      rows: r.paymentMethods.map(m => [m.method, String(m.count), m.amount, m.customerFee, m.merchantFee]) };
    case "supplier": return { title: "Biaya dan saldo supplier", columns: [t("Supplier"), n("Pembelian"), n("USDT dibeli"), n("Biaya IDR"), n("Saldo buku USDT"), n("Saldo buku IDR"), n("Saldo aktual USDT"), n("Selisih USDT")],
      rows: r.accounts.map(a => { const c = r.supplierCosts.find(s => s.provider === a.name);
        return [a.name, String(c?.purchases ?? 0), c?.usdt ?? "0", c?.cost ?? "0", a.balance, a.book, a.actual, a.difference]; }) };
    case "expenses": return { title: "Beban operasional", columns: [t("Tanggal"), t("Kategori"), t("Uraian"), t("Sumber"), t("Referensi"), n("IDR"), t("Reversal dari")],
      rows: r.adjustments.filter(a => a.kind === "EXPENSE").map(a => [localDay(a.at), a.category, a.note, a.source, a.reference, a.reversalOf ? minus(a.amount) : a.amount, a.reversalOf ? String(a.reversalOf) : null]) };
    case "refunds": return { title: "Refund selesai", columns: [t("Tanggal"), t("Invoice"), t("Alasan"), n("IDR")], rows: r.refunds.map(f => [f.day, f.invoice, f.reason, f.amount]) };
    case "settlements": return { title: "Settlement", columns: [t("Referensi"), t("Gateway"), t("Status"), n("Diharapkan"), n("Diterima"), n("Penyesuaian"), n("Sisa"), t("Jatuh tempo")],
      rows: r.settlements.map(s => [s.reference, s.gateway, s.status, s.expected, s.received, s.adjustment, s.remaining, s.due]) };
  }
}

/** Teks yang menyerupai formula diberi awalan kutip. Kolom angka hanya menerima angka. */
const safeText = (v: string) => /^[\s]*[=+\-@\t\r|%]/.test(v) ? "'" + v : v;
const isNumber = (v: string) => /^-?\d+(\.\d+)?$/.test(v);
const cell = (v: string | null, column: Column) => v === null ? "" : column.numeric && isNumber(v) ? v : safeText(v);

export function toCsv(sheet: Sheet) {
  const quote = (v: string) => /[",\r\n;]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
  const rows = [sheet.columns.map(c => quote(c.title)), ...sheet.rows.map(r => r.map((v, i) => quote(cell(v, sheet.columns[i]))))];
  return Buffer.from("\uFEFF" + rows.map(r => r.join(",")).join("\r\n") + "\r\n", "utf8");
}

const xml = (v: string) => v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
// ZIP tanpa kompresi cukup untuk satu workbook. Tidak perlu dependensi baru.
function zip(files: [string, string][]) {
  const parts: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text, "utf8"), title = Buffer.from(name), sum = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(sum, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8); entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(sum, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(head, title, data); directory.push(entry, title);
    offset += 30 + title.length + data.length;
  }
  const central = Buffer.concat(directory), tail = Buffer.alloc(22);
  tail.writeUInt32LE(0x06054b50, 0); tail.writeUInt16LE(files.length, 8); tail.writeUInt16LE(files.length, 10); tail.writeUInt32LE(central.length, 12); tail.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, tail]);
}
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);
export function toXlsx(sheet: Sheet) {
  const text = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const rows = [sheet.columns.map((c, i) => text(columnName(i) + "1", c.title)), ...sheet.rows.map((r, y) => r.map((v, i) => {
    const ref = columnName(i) + (y + 2), value = cell(v, sheet.columns[i]);
    // Excel menyimpan 15 digit. Nilai lebih panjang ditulis sebagai teks agar tidak berubah.
    return value === "" ? "" : sheet.columns[i].numeric && isNumber(value) && value.replace(/[-.]/g, "").length <= 15 ? `<c r="${ref}"><v>${value}</v></c>` : text(ref, value);
  }))];
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ["[Content_Types].xml", `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${xml(sheet.title.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `${head}<worksheet xmlns="${main}"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.join("")}</row>`).join("")}</sheetData></worksheet>`],
  ]);
}

const digits = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
/** PDF satu kolom dengan font bawaan. Hanya untuk laporan utama yang pendek, dengan halaman lanjutan bila perlu. */
export function toPdf(sheet: Sheet, subtitle: string) {
  const escape = (v: string) => v.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[\\()]/g, "\\$&");
  const perPage = 32, pages: string[] = [];
  for (let at = 0; at < Math.max(1, sheet.rows.length); at += perPage) {
    const out = [`BT /F2 16 Tf 56 780 Td (${escape(sheet.title)}) Tj ET`, `BT /F1 9 Tf 56 762 Td (${escape(subtitle)}) Tj ET`, "0.6 w 56 748 m 539 748 l S"];
    sheet.rows.slice(at, at + perPage).forEach(([label, value], i) => {
      const y = 728 - i * 20, bold = /^(Penjualan neto|Laba|Saldo kas akhir)/.test(label ?? "");
      // Courier memberi lebar tetap 0,6 em sehingga angka rata kanan tanpa tabel metrik.
      const text = (value?.startsWith("-") ? "-" : "") + digits((value ?? "").replace("-", ""));
      out.push(`BT /${bold ? "F2" : "F1"} 10 Tf 56 ${y} Td (${escape((label ?? "").slice(0, 60))}) Tj ET`, `BT /F3 10 Tf ${539 - text.length * 6} ${y} Td (${escape(text)}) Tj ET`);
    });
    pages.push(out.join("\n"));
  }
  return buildPdf(pages);
}
/** Membungkus isi halaman menjadi PDF A4. F1 Helvetica, F2 Helvetica-Bold, F3 Courier. */
export function buildPdf(pages: string[]) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ...["Helvetica", "Helvetica-Bold", "Courier"].map(f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`),
    ...pages.flatMap((p, i) => [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
      `<< /Length ${p.length} >>\nstream\n${p}\nendstream`])];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

export async function exportReport(db: ShopDb, raw: z.input<typeof exportDto>) {
  const input = exportDto.parse(raw);
  if (input.format === "pdf" && !["profit-loss", "cash-flow"].includes(input.report)) throw Error("FORMAT_UNAVAILABLE");
  const sheet = await table(db, input);
  const name = `pawa-shop-${input.report}-${input.from}-${input.to}.${input.format}`;
  const subtitle = `PAWA Shop | ${input.from} s.d. ${input.to} | Asia/Makassar | ${shopConfig().origin}`;
  return { name, type: { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" }[input.format],
    body: input.format === "csv" ? toCsv(sheet) : input.format === "xlsx" ? toXlsx(sheet) : toPdf(sheet, subtitle) };
}

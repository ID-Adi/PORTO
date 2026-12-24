import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { orders } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import type { Event, Payment, PaymentGateway, Receipt } from "./gateway.js";
import { calculateFee } from "./money.js";

// DOKU Checkout, kontrak non-SNAP. Rujukan: developers.doku.com/accept-payments/doku-checkout
// Sandbox dan live memakai kode gateway, key dan path webhook yang terpisah, supaya uang uji tidak pernah tercampur uang asli.
type Mode = "sandbox" | "live";
const bases: Record<Mode, string> = { sandbox: "https://api-sandbox.doku.com", live: "https://api.doku.com" };
const createPath = "/checkout/v1/payment", statusPath = "/orders/v1/status/";
/** Harus sama persis dengan path Notification URL di dashboard, karena ikut ditandatangani. */
export const dokuWebhookPaths: Record<Mode, string> = { sandbox: "/api/shop/payments/webhooks/doku", live: "/api/shop/payments/webhooks/doku-live" };
// Pembayaran di detik terakhir baru terbaca di API status setelah sekitar satu menit.
const expiryGraceMs = 120000;

const vaFee = { category: "VIRTUAL_ACCOUNT", feeType: "FIXED", feeFlat: "4000", feePercentage: "0", feeBearer: "CUSTOMER", minimumAmount: "10000", maximumAmount: "10000000" } as const;
/** Tarif awal dari halaman harga DOKU. Admin dapat mengubahnya sesuai kontrak. */
export const dokuMethods = [
  // Rp1.000 plus PPN sampai Rp100.000, dan 0,7% di atasnya. Dijumlahkan supaya margin tidak pernah terhitung terlalu tinggi.
  { code: "QRIS", name: "QRIS", category: "QRIS", feeType: "FIXED_AND_PERCENTAGE", feeFlat: "1110", feePercentage: "0.7", feeBearer: "MERCHANT", minimumAmount: "10000", maximumAmount: "10000000" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_BCA", name: "BCA Virtual Account", feeFlat: "4500" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_BRI", name: "BRI Virtual Account" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_BNI", name: "BNI Virtual Account" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_BANK_MANDIRI", name: "Mandiri Virtual Account" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_BANK_PERMATA", name: "Permata Virtual Account" },
  { ...vaFee, code: "VIRTUAL_ACCOUNT_SINARMAS", name: "Sinarmas Virtual Account" },
] as const;

/** QRIS live menyusul setelah aktif di DOKU. */
export const dokuLiveMethods = dokuMethods.filter(m => m.category === "VIRTUAL_ACCOUNT");

const created = z.object({ response: z.object({
  order: z.object({ invoice_number: z.string(), amount: z.union([z.string(), z.number()]) }),
  payment: z.object({ url: z.url() }),
}) });
const inactive = z.object({ message: z.array(z.string()) }).transform(e => e.message.includes("PAYMENT CHANNEL IS INACTIVE"));
const report = z.object({
  order: z.object({ invoice_number: z.string().max(64), amount: z.union([z.string(), z.number()]), currency: z.string().length(3).default("IDR"), status: z.string().optional() }),
  transaction: z.object({ status: z.string(), date: z.string().optional() }),
});

/** Key cukup untuk memeriksa pembayaran yang sudah ada. Membuat pembayaran baru dijaga terpisah oleh guardEffect. */
export function dokuConfigured(mode: Mode) {
  const { env, demo, local } = shopConfig();
  return mode === "live" ? !local && Boolean(env.DOKU_CLIENT_ID && env.DOKU_SECRET_KEY) : demo && Boolean(env.DOKU_SANDBOX_CLIENT_ID && env.DOKU_SANDBOX_SECRET_KEY);
}
function credentials(mode: Mode) {
  const { env } = shopConfig();
  if (!dokuConfigured(mode)) throw Error("DISABLED");
  return mode === "live" ? { client: env.DOKU_CLIENT_ID!, secret: env.DOKU_SECRET_KEY! } : { client: env.DOKU_SANDBOX_CLIENT_ID!, secret: env.DOKU_SANDBOX_SECRET_KEY! };
}

export function dokuSignature(secret: string, part: { client: string; requestId: string; timestamp: string; target: string; body?: string }) {
  const lines = [`Client-Id:${part.client}`, `Request-Id:${part.requestId}`, `Request-Timestamp:${part.timestamp}`, `Request-Target:${part.target}`];
  if (part.body !== undefined) lines.push("Digest:" + createHash("sha256").update(part.body).digest("base64"));
  return "HMACSHA256=" + createHmac("sha256", secret).update(lines.join("\n")).digest("base64");
}

/** DOKU mengirim 20000, "20000" atau 20000.0. Pecahan rupiah berarti data tidak cocok. */
function rupiahOf(value: string | number) {
  const match = /^(\d{1,24})(?:\.0+)?$/.exec(String(value));
  if (!match) throw Error("MISMATCH");
  return BigInt(match[1]).toString();
}
const externalId = (reference: string) => "DOKU:" + reference;

export class DokuGateway implements PaymentGateway {
  // Pembatalan butuh aktivasi di dashboard. Refund QRIS dan VA tidak tersedia di Checkout, jadi dilakukan manual.
  capabilities = { cancel: false, refund: false, partialRefund: false, webhook: true, settlement: false, refundReplaySafe: false, delayedStatus: true };
  constructor(private db: ShopDb, private mode: Mode, private transport: typeof fetch = (...args) => fetch(...args)) { credentials(mode); }
  calculateFee = calculateFee;
  async getPaymentMethods() { return (this.mode === "live" ? dokuLiveMethods : dokuMethods).map(m => m.code); }

  private async call(target: string, requestId: string, payload?: object) {
    const { client, secret } = credentials(this.mode);
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const body = payload && JSON.stringify(payload);
    try {
      const res = await this.transport(bases[this.mode] + target, { method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(10000), headers: {
        "Client-Id": client, "Request-Id": requestId, "Request-Timestamp": timestamp, ...(body && { "Content-Type": "application/json" }),
        Signature: dokuSignature(secret, { client, requestId, timestamp, target, body }),
      } });
      // Isi balasan tidak dicatat karena dapat memuat data pembeli.
      if (!res.ok && res.status !== 404 && res.status !== 409) console.error("[shop] doku", body ? "create" : "status", res.status);
      return { status: res.status, data: await res.json().catch(() => null) as unknown };
    } catch { throw Error("GATEWAY_TIMEOUT"); }
  }

  async createPayment(p: Payment) {
    const reference = p.merchantReference!, paymentInstructions = "Selesaikan pembayaran di halaman DOKU. Status di sini diperbarui otomatis, biasanya dalam satu sampai dua menit.";
    // Tautan belum pernah sampai ke pembeli, jadi tidak perlu dibuat setelah batas waktunya lewat.
    if (p.expiredAt! <= new Date()) return { externalPaymentId: externalId(reference), paymentInstructions };
    const [order] = await this.db.select({ invoice: orders.invoiceNumber }).from(orders).where(eq(orders.id, p.orderId));
    const amount = Number(p.totalAmount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount >= 1e12) throw Error("LIMIT");
    const back = new URL("/payment/" + encodeURIComponent(order.invoice), shopConfig().env.SHOP_STOREFRONT_URL).href;
    // Request-Id dan isi permintaan tetap sama saat diulang, supaya DOKU mengembalikan transaksi yang pertama.
    const { status, data } = await this.call(createPath, reference, {
      order: { amount, invoice_number: reference, currency: "IDR", callback_url: back, callback_url_result: back, language: "ID", auto_redirect: true },
      payment: { payment_due_date: Math.max(1, Math.round((p.expiredAt!.getTime() - p.createdAt.getTime()) / 60000)), payment_method_types: [p.paymentMethod] },
    });
    // Kanal belum aktif di akun DOKU. Ini bukan gangguan sementara, jadi pembeli perlu tahu metodenya tidak bisa dipakai.
    if (status === 400 && inactive.safeParse(data).data) {
      console.error("[shop] doku channel inactive", p.paymentMethod);
      throw Error("METHOD_UNAVAILABLE");
    }
    const parsed = created.safeParse(data);
    if ((status !== 200 && status !== 409) || !parsed.success) throw Error("GATEWAY_TIMEOUT");
    const { order: echoed, payment } = parsed.data.response, url = new URL(payment.url);
    if (echoed.invoice_number !== reference || rupiahOf(echoed.amount) !== p.totalAmount
      || url.protocol !== "https:" || !url.hostname.endsWith(".doku.com")) throw Error("MISMATCH");
    return { externalPaymentId: externalId(reference), paymentInstructions, paymentUrl: url.href };
  }

  async getPaymentStatus(p: Payment): Promise<Receipt> {
    const reference = p.merchantReference!;
    const lapsed = Date.now() > p.expiredAt!.getTime() + expiryGraceMs;
    const open: Receipt = { reference, externalId: externalId(reference), amount: p.totalAmount!, currency: p.currency, credited: "0", paidAt: null, status: lapsed ? "EXPIRED" : "PENDING" };
    if (!p.paymentUrl && p.expiredAt! <= new Date()) return { ...open, status: "EXPIRED" };
    const { status, data } = await this.call(statusPath + encodeURIComponent(reference), randomUUID());
    // DOKU menjawab 404 selama pembeli belum memilih kanal pembayaran.
    if (status === 404) return open;
    const parsed = report.safeParse(data);
    if (status !== 200 || !parsed.success) throw Error("GATEWAY_TIMEOUT");
    const { order, transaction } = parsed.data;
    const receipt = { ...open, reference: order.invoice_number, amount: rupiahOf(order.amount), currency: order.currency };
    if (transaction.status === "SUCCESS") {
      const paidAt = new Date(transaction.date ?? NaN);
      if (Number.isNaN(paidAt.getTime())) throw Error("MISMATCH");
      return { ...receipt, status: "PAID", paidAt };
    }
    if (transaction.status === "REFUNDED") return { ...receipt, status: "REFUNDED" };
    if (transaction.status === "PARTIAL_REFUNDED") return { ...receipt, status: "PARTIALLY_REFUNDED" };
    // FAILED bukan akhir. Di DOKU Checkout pembeli masih boleh mencoba lagi sampai batas waktu.
    return receipt;
  }

  verifyWebhook(raw: string, headers: Headers) {
    const { client, secret } = credentials(this.mode);
    const [requestId, timestamp, signature] = ["request-id", "request-timestamp", "signature"].map(name => headers.get(name) ?? "");
    if (!requestId || !timestamp || headers.get("client-id") !== client) return false;
    const expected = Buffer.from(dokuSignature(secret, { client, requestId, timestamp, target: dokuWebhookPaths[this.mode], body: raw })), actual = Buffer.from(signature);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
  parseWebhook(raw: string, headers: Headers): Event {
    const { order, transaction } = report.parse(JSON.parse(raw));
    return { eventId: z.string().min(1).max(128).parse(headers.get("request-id")), timestamp: z.coerce.date().parse(headers.get("request-timestamp")).getTime(),
      reference: z.uuid().parse(order.invoice_number), externalId: externalId(order.invoice_number), amount: rupiahOf(order.amount), currency: order.currency,
      status: transaction.status === "SUCCESS" ? "PAID" : transaction.status === "EXPIRED" ? "EXPIRED" : "PENDING" };
  }

  async cancelPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async refundPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getRefund(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getSettlement(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
}

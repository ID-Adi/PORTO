import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { orders } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import type { Event, Payment, PaymentGateway, Receipt } from "./gateway.js";
import { calculateFee } from "./money.js";

// QiosPay, hanya sandbox. Rujukan: my.qiospay.com/dokumentasi (perlu login).
// Sandbox dan live memakai alamat yang sama. Yang membedakan hanya awalan API key dan mode pada webhook.
const base = "https://my.qiospay.com";
export const qiospayTestKey = "qp_test_";
/** Pembeli membayar nominal ditambah kode unik. Tarif mode My PG belum dipastikan, jadi di sandbox ditulis nol. */
export const qiospayMethods = [
  { code: "QRIS", name: "QRIS", category: "QRIS", feeType: "FIXED", feeFlat: "0", feePercentage: "0", feeBearer: "MERCHANT", minimumAmount: "1000", maximumAmount: "10000000" },
] as const;

const amount = z.int().nonnegative();
const invoice = z.object({
  id: z.uuid(), ref_id: z.string().max(64), status: z.enum(["pending", "paid", "expired", "cancelled"]), amount,
  paid_at: z.string().nullish(),
});
const created = z.object({ data: invoice.extend({ mode: z.literal("test"), unique_code: amount, total_amount: amount, pay_url: z.url() }) });
const detail = z.object({ data: invoice });
const event = z.object({ event: z.enum(["invoice.paid", "invoice.expired", "invoice.cancelled"]), data: invoice });
const statuses = { pending: "PENDING", paid: "PAID", expired: "EXPIRED", cancelled: "CANCELLED" } as const;

export function qiospayConfigured() {
  const { env, demo } = shopConfig();
  return demo && Boolean(env.QIOSPAY_SANDBOX_API_KEY?.startsWith(qiospayTestKey) && env.QIOSPAY_SANDBOX_SECRET);
}
function credentials() {
  const { env } = shopConfig();
  if (!qiospayConfigured()) throw Error("DISABLED");
  return { key: env.QIOSPAY_SANDBOX_API_KEY!, secret: env.QIOSPAY_SANDBOX_SECRET! };
}
const rupiah = (value: number) => "Rp" + value.toLocaleString("id-ID");
function signatureOf(headers: Headers) {
  const match = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/.exec(headers.get("x-qiospay-signature") ?? "");
  return match && { time: match[1], hex: match[2] };
}

export class QiosPayGateway implements PaymentGateway {
  // Endpoint refund tidak ada di dokumentasi. Pembatalan ada, tetapi belum dipasang.
  capabilities = { cancel: false, refund: false, partialRefund: false, webhook: true, settlement: false, refundReplaySafe: false, delayedStatus: false };
  constructor(private db: ShopDb, private transport: typeof fetch = (...args) => fetch(...args)) { credentials(); }
  calculateFee = calculateFee;
  async getPaymentMethods() { return qiospayMethods.map(m => m.code); }

  private async call(path: string, payload?: object) {
    const body = payload && JSON.stringify(payload);
    try {
      const res = await this.transport(base + path, { method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "x-api-key": credentials().key, ...(body && { "Content-Type": "application/json" }) } });
      // Isi balasan tidak dicatat karena dapat memuat nama pembayar.
      if (!res.ok && res.status !== 404) console.error("[shop] qiospay", body ? "create" : "status", res.status);
      return { status: res.status, data: await res.json().catch(() => null) as unknown };
    } catch { throw Error("GATEWAY_TIMEOUT"); }
  }

  async createPayment(p: Payment) {
    const reference = p.merchantReference!, left = p.expiredAt!.getTime() - Date.now();
    // Tautan belum pernah sampai ke pembeli, jadi tidak perlu dibuat setelah batas waktunya lewat.
    if (left <= 0) return { externalPaymentId: reference, paymentInstructions: "Batas waktu pembayaran sudah lewat." };
    const total = Number(p.totalAmount);
    if (!Number.isSafeInteger(total) || total <= 0) throw Error("LIMIT");
    const [order] = await this.db.select({ invoice: orders.invoiceNumber }).from(orders).where(eq(orders.id, p.orderId));
    // order_id yang sama mengembalikan tagihan pertama selama masih menunggu atau lunas. Data pembeli tidak dikirim.
    const { status, data } = await this.call("/v1/invoices", {
      order_id: reference, amount: total, keterangan: "Pesanan " + order.invoice,
      redirect_url: new URL("/payment/" + encodeURIComponent(order.invoice), shopConfig().env.SHOP_STOREFRONT_URL).href,
      expired_menit: Math.min(60, Math.max(5, Math.ceil(left / 60000))),
    });
    const parsed = created.safeParse(data);
    if ((status !== 200 && status !== 201) || !parsed.success) throw Error("GATEWAY_TIMEOUT");
    const made = parsed.data.data;
    if (made.ref_id !== reference || made.amount !== total || made.total_amount !== total + made.unique_code || new URL(made.pay_url).origin !== base) throw Error("MISMATCH");
    return { externalPaymentId: made.id, paymentUrl: made.pay_url,
      paymentInstructions: `Bayar tepat ${rupiah(made.total_amount)}, sudah termasuk kode unik ${rupiah(made.unique_code)}. Status di sini diperbarui otomatis setelah pembayaran terdeteksi.` };
  }

  async getPaymentStatus(p: Payment): Promise<Receipt> {
    const reference = p.merchantReference!, lapsed = p.expiredAt! <= new Date();
    const open: Receipt = { reference, externalId: p.externalPaymentId!, amount: p.totalAmount!, currency: p.currency, credited: "0", paidAt: null, status: lapsed ? "EXPIRED" : "PENDING" };
    if (!p.paymentUrl && lapsed) return open;
    // Harus memakai ID QiosPay. order_id berbentuk UUID dibaca sebagai ID mereka dan dijawab 404.
    const { status, data } = await this.call("/v1/invoices/" + encodeURIComponent(p.externalPaymentId!));
    // Tagihan yang hilang sebelum batas waktu adalah gangguan, bukan tanda belum dibayar.
    if (status === 404 && lapsed) return open;
    const parsed = detail.safeParse(data);
    if (status !== 200 || !parsed.success) throw Error("GATEWAY_TIMEOUT");
    const found = parsed.data.data;
    const receipt = { ...open, reference: found.ref_id, externalId: found.id, amount: String(found.amount) };
    if (found.status === "pending") return receipt;
    if (found.status !== "paid") return { ...receipt, status: statuses[found.status] };
    const paidAt = new Date(found.paid_at ?? NaN);
    if (Number.isNaN(paidAt.getTime())) throw Error("MISMATCH");
    return { ...receipt, status: "PAID", paidAt };
  }

  verifyWebhook(raw: string, headers: Headers) {
    const { secret } = credentials(), sent = signatureOf(headers);
    // Hanya event sandbox yang diterima. Event live memakai kunci lain dan tidak membawa mode test.
    if (!sent || headers.get("x-qiospay-mode") !== "test") return false;
    const expected = createHmac("sha256", secret).update(sent.time + "." + raw).digest();
    return timingSafeEqual(expected, Buffer.from(sent.hex, "hex"));
  }
  parseWebhook(raw: string, headers: Headers): Event | null {
    const body: unknown = JSON.parse(raw);
    if (z.object({ event: z.literal("ping") }).safeParse(body).success) return null;
    const { event: name, data } = event.parse(body);
    // ID pengiriman berubah di setiap percobaan dan tidak ikut ditandatangani, jadi event dikenali dari isinya.
    return { eventId: data.id + ":" + name, timestamp: Number(signatureOf(headers)!.time) * 1000, reference: z.uuid().parse(data.ref_id),
      externalId: data.id, amount: String(data.amount), currency: "IDR", status: statuses[data.status] };
  }

  async cancelPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async refundPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getRefund(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getSettlement(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
}

import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { orders } from "../../db/schema/shop.js";
import { shopConfig } from "../config.js";
import type { ShopDb } from "../database.js";
import type { Event, Payment, PaymentGateway, Receipt } from "./gateway.js";
import { calculateFee } from "./money.js";

// QiosPay mode My PG: uang langsung masuk ke QRIS milik toko. Rujukan: my.qiospay.com/dokumentasi (perlu login).
// Sandbox dan live memakai alamat yang sama. Yang membedakan hanya awalan API key, secret dan mode pada balasan.
type Mode = "sandbox" | "live";
const base = "https://my.qiospay.com";
const prefixes: Record<Mode, string> = { sandbox: "qp_test_", live: "qp_live_" };
/** Kode unik di atas ini ditolak supaya tagihan pembeli tidak naik di luar dugaan. */
const maxUniqueCode = 999;
/** Skema Persen 0,3% dengan minimal Rp50. Dijumlahkan supaya margin tidak pernah terhitung terlalu tinggi. Biaya penerbit QRIS toko belum termasuk. */
export const qiospayMethods = [
  { code: "QRIS", name: "QRIS (ditambah kode unik)", category: "QRIS", feeType: "FIXED_AND_PERCENTAGE", feeFlat: "50", feePercentage: "0.3", feeBearer: "MERCHANT", minimumAmount: "1000", maximumAmount: "10000000" },
] as const;

const amount = z.int().nonnegative();
const invoice = z.object({
  id: z.uuid(), ref_id: z.string().max(64), status: z.enum(["pending", "paid", "expired", "cancelled"]), amount, total_amount: amount,
  paid_at: z.string().nullish(),
});
const created = z.object({ data: invoice.extend({ mode: z.string().nullish(), channel: z.string().nullish(), unique_code: amount.max(maxUniqueCode), pay_url: z.url(), qris_content: z.string().max(1000).nullish() }) });
const detail = z.object({ data: invoice });
const event = z.object({ event: z.enum(["invoice.paid", "invoice.expired", "invoice.cancelled"]), mode: z.string().nullish(), data: invoice });
const statuses = { pending: "PENDING", paid: "PAID", expired: "EXPIRED", cancelled: "CANCELLED" } as const;

function pair(mode: Mode) {
  const { env, demo, local } = shopConfig();
  const [on, key, secret] = mode === "live" ? [!local, env.QIOSPAY_API_KEY, env.QIOSPAY_PRIVATE_KEY] : [demo, env.QIOSPAY_SANDBOX_API_KEY, env.QIOSPAY_SANDBOX_SECRET];
  return on && key?.startsWith(prefixes[mode]) && secret ? { key, secret } : null;
}
export const qiospayConfigured = (mode: Mode) => pair(mode) !== null;
function credentials(mode: Mode) {
  const found = pair(mode);
  if (!found) throw Error("DISABLED");
  return found;
}
/** Nominal di dalam teks QRIS (tag 54), atau null bila teksnya rusak atau terpotong. */
export function qrisAmount(text: string) {
  let found: string | null = null;
  for (let i = 0; i < text.length;) {
    const [, tag, size] = /^(\d\d)(\d\d)/.exec(text.slice(i, i + 4)) ?? [];
    if (!size || i + 4 + Number(size) > text.length) return null;
    if (tag === "54") found = text.slice(i + 4, i + 4 + Number(size));
    i += 4 + Number(size);
  }
  return found === null ? null : Number(found);
}
const rupiah = (value: number) => "Rp" + value.toLocaleString("id-ID");
function signatureOf(headers: Headers) {
  const match = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/.exec(headers.get("x-qiospay-signature") ?? "");
  return match && { time: match[1], hex: match[2] };
}

export class QiosPayGateway implements PaymentGateway {
  // Endpoint refund tidak ada di dokumentasi. Pembatalan ada, tetapi belum dipasang.
  capabilities = { cancel: false, refund: false, partialRefund: false, webhook: true, settlement: false, refundReplaySafe: false, delayedStatus: false };
  constructor(private db: ShopDb, private mode: Mode, private transport: typeof fetch = (...args) => fetch(...args)) { credentials(mode); }
  calculateFee = calculateFee;
  async getPaymentMethods() { return qiospayMethods.map(m => m.code); }

  private async call(path: string, payload?: object) {
    const body = payload && JSON.stringify(payload);
    try {
      const res = await this.transport(base + path, { method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "x-api-key": credentials(this.mode).key, ...(body && { "Content-Type": "application/json" }) } });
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
    if (status !== 200 && status !== 201) throw Error("GATEWAY_TIMEOUT");
    const parsed = created.safeParse(data);
    if (!parsed.success) throw Error("MISMATCH");
    const made = parsed.data.data;
    if (made.ref_id !== reference || made.amount !== total || made.total_amount !== total + made.unique_code || new URL(made.pay_url).origin !== base
      || (made.mode === "test") !== (this.mode === "sandbox")) throw Error("MISMATCH");
    // Mode akun bisa diganti di dashboard. Selain My PG, uang pembeli ditampung QiosPay, jadi tautannya tidak diberikan.
    if (made.channel !== "personal") {
      console.error("[shop] qiospay is not in My PG mode");
      throw Error("METHOD_UNAVAILABLE");
    }
    // QR hanya ditampilkan di toko bila nominal terkuncinya sama dengan tagihan. Teks sandbox bukan QRIS dan tidak bisa dibayar.
    const qr = made.qris_content ?? "", shown = this.mode === "sandbox" ? qr.startsWith("QIOSPAY-SANDBOX:") : qrisAmount(qr) === made.total_amount;
    if (!shown) console.error("[shop] qiospay QR not usable");
    return { externalPaymentId: made.id, ...(shown && { qrCode: qr }), paymentUrl: made.pay_url, surcharge: String(made.unique_code),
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
    const receipt = { ...open, reference: found.ref_id, externalId: found.id, amount: String(found.total_amount) };
    if (found.status === "pending") return receipt;
    if (found.status !== "paid") return { ...receipt, status: statuses[found.status] };
    const paidAt = new Date(found.paid_at ?? NaN);
    if (Number.isNaN(paidAt.getTime())) throw Error("MISMATCH");
    return { ...receipt, status: "PAID", paidAt };
  }

  verifyWebhook(raw: string, headers: Headers) {
    const { secret } = credentials(this.mode), sent = signatureOf(headers);
    // Event uji tidak pernah melunasi pesanan asli, dan sebaliknya. Kedua mode juga memakai secret berbeda.
    if (!sent || (headers.get("x-qiospay-mode") === "test") !== (this.mode === "sandbox")) return false;
    const expected = createHmac("sha256", secret).update(sent.time + "." + raw).digest();
    return timingSafeEqual(expected, Buffer.from(sent.hex, "hex"));
  }
  parseWebhook(raw: string, headers: Headers): Event | null {
    const body: unknown = JSON.parse(raw);
    if (z.object({ event: z.literal("ping") }).safeParse(body).success) return null;
    const { event: name, mode, data } = event.parse(body);
    if (this.mode === "live" && mode === "test") throw Error("SIGNATURE");
    // ID pengiriman berubah di setiap percobaan dan tidak ikut ditandatangani, jadi event dikenali dari isinya.
    return { eventId: data.id + ":" + name, timestamp: Number(signatureOf(headers)!.time) * 1000, reference: z.uuid().parse(data.ref_id),
      externalId: data.id, amount: String(data.total_amount), currency: "IDR", status: statuses[data.status] };
  }

  async cancelPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async refundPayment(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getRefund(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async getSettlement(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
}

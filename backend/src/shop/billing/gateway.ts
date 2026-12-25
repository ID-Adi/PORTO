import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mockLedger, type payments } from "../../db/schema/shop.js";
import type { ShopDb } from "../database.js";
import { demoEnabled } from "../providers/index.js";
import { guardEffect, shopConfig, type Origin } from "../config.js";
import { DokuGateway, dokuConfigured } from "./doku.js";
import { calculateFee } from "./money.js";
import { QiosPayGateway, qiospayConfigured } from "./qiospay.js";

export type Payment = typeof payments.$inferSelect;
export const eventDto = z.strictObject({
  eventId: z.uuid(), reference: z.uuid(), externalId: z.string().max(100),
  amount: z.string().regex(/^\d{1,24}$/), currency: z.string().length(3), timestamp: z.int(),
  status: z.enum(["PENDING","PAID","FAILED","EXPIRED","CANCELLED","REFUNDED","PARTIALLY_REFUNDED"]),
});
export type Event = z.infer<typeof eventDto>;
export type Receipt = Omit<Event, "eventId" | "timestamp"> & { paidAt: Date | null; credited: string };
export interface PaymentGateway {
  capabilities: { cancel: boolean; refund: boolean; partialRefund: boolean; webhook: boolean; settlement: boolean; refundReplaySafe: boolean;
    /** API status bisa tertinggal beberapa saat dari notifikasi. */ delayedStatus: boolean };
  getPaymentMethods(): Promise<string[]>;
  calculateFee: typeof calculateFee;
  createPayment(payment: Payment): Promise<{
    externalPaymentId: string; paymentInstructions: string; qrCode?: string; virtualAccountNumber?: string; paymentUrl?: string;
    /** Tambahan yang ditentukan gateway dan ikut dibayar pembeli, misalnya kode unik. */ surcharge?: string;
  }>;
  getPaymentStatus(payment: Payment): Promise<Receipt>;
  verifyWebhook(raw: string, headers: Headers): boolean;
  /** null berarti pesan uji koneksi yang cukup dijawab berhasil. */
  parseWebhook(raw: string, headers: Headers): Event | null;
  cancelPayment(payment: Payment): Promise<void>;
  refundPayment(payment: Payment, amount: string, key: string): Promise<string>;
  /** null berarti gateway memastikan refund dengan kunci ini belum pernah dibuat. */
  getRefund(payment: Payment, key: string): Promise<{ id: string; amount: string } | null>;
  /** Pencairan menurut gateway. Menolak dengan CAPABILITY_UNAVAILABLE bila tidak didukung. */
  getSettlement(reference: string): Promise<{ reference: string; received: string; settledAt: Date }>;
}
export const codes = ["QRIS","DANA","OVO","GoPay","ShopeePay","LinkAja","BCA","BRI","BNI","Mandiri","Permata","Alfamart","Indomaret","Transfer Bank"];
export function mockSignature(raw: string) {
  const secret = process.env.SHOP_MOCK_WEBHOOK_SECRET;
  if (!demoEnabled() || !secret || secret.length < 32) throw Error("MOCK_DISABLED");
  return createHmac("sha256", secret).update(raw).digest("hex");
}

export class MockPaymentGateway implements PaymentGateway {
  capabilities = { cancel: true, refund: true, partialRefund: true, webhook: true, settlement: false, refundReplaySafe: true, delayedStatus: false };
  constructor(private db: ShopDb) { mockSignature(""); }
  calculateFee = calculateFee;
  async getPaymentMethods() { return codes; }
  async createPayment(p: Payment) {
    const reference = p.merchantReference!;
    const externalPaymentId = "MOCK-" + reference;
    await this.db.insert(mockLedger).values({
      reference, externalId: externalPaymentId, amount: p.totalAmount!, currency: p.currency,
      status: "PENDING", expires: p.expiredAt!,
    }).onConflictDoNothing();
    const identifier = "DEMO-" + reference.slice(0, 8).toUpperCase();
    return { externalPaymentId, paymentInstructions: "Simulasi " + p.paymentMethod +
      ". Pilih skenario di bawah untuk menguji pembayaran. Jangan transfer uang.",
      ...(p.paymentMethod === "QRIS" ? { qrCode: identifier } : { virtualAccountNumber: identifier }) };
  }
  async getPaymentStatus(p: Payment): Promise<Receipt> {
    const [row] = await this.db.select().from(mockLedger).where(eq(mockLedger.reference, p.merchantReference!));
    if (!row || row.scenario === "TIMEOUT") throw Error("GATEWAY_TIMEOUT");
    const { reference, externalId, amount, currency, paidAt, credits } = row;
    const status = row.status === "PENDING" && row.expires <= new Date() ? "EXPIRED" : row.status;
    return { reference, externalId, amount, currency, paidAt, status: eventDto.shape.status.parse(status),
      credited: Object.values(credits).reduce((n, s) => n + BigInt(s), BigInt(0)).toString() };
  }
  verifyWebhook(raw: string, headers: Headers) {
    const sig = headers.get("x-mock-signature") ?? "";
    return /^[a-f0-9]{64}$/.test(sig) && timingSafeEqual(Buffer.from(sig), Buffer.from(mockSignature(raw)));
  }
  parseWebhook(raw: string) { return eventDto.parse(JSON.parse(raw)); }
  async cancelPayment(p: Payment) {
    await this.db.transaction(async tx => {
      const where = eq(mockLedger.reference, p.merchantReference!);
      const [row] = await tx.select().from(mockLedger).where(where).for("update");
      if (row.status === "PENDING" && row.expires > new Date()) await tx.update(mockLedger).set({ status: "CANCELLED" }).where(where);
    });
  }
  async getRefund(p: Payment, key: string) {
    const [row] = await this.db.select().from(mockLedger).where(eq(mockLedger.reference, p.merchantReference!));
    if (!row || row.scenario === "TIMEOUT") throw Error("GATEWAY_TIMEOUT");
    return row.credits[key] ? { id: "REF-" + key, amount: row.credits[key] } : null;
  }
  async getSettlement(): Promise<never> { throw Error("CAPABILITY_UNAVAILABLE"); }
  async refundPayment(p: Payment, amount: string, key: string) {
    return this.db.transaction(async tx => {
      const where = eq(mockLedger.reference, p.merchantReference!);
      const [row] = await tx.select().from(mockLedger).where(where).for("update");
      if (row.scenario === "TIMEOUT") throw Error("GATEWAY_TIMEOUT");
      const id = "REF-" + key;
      if (row.credits[key] === amount) return id;
      const credits = { ...row.credits, [key]: amount };
      const sum = Object.values(credits).reduce((n, s) => n + BigInt(s), BigInt(0));
      if (!row.paidAt || sum > BigInt(row.amount)) throw Error("REFUND_LIMIT");
      await tx.update(mockLedger).set({ credits, status: sum === BigInt(row.amount) ? "REFUNDED" : "PARTIALLY_REFUNDED" }).where(where);
      return id;
    });
  }
}

// Register new strategies here only after validating their documented API and signature scheme.
const adapters: Record<string, (db: ShopDb) => PaymentGateway> = { mock: db => new MockPaymentGateway(db), doku: db => new DokuGateway(db, "sandbox"), "doku-live": db => new DokuGateway(db, "live"), qiospay: db => new QiosPayGateway(db, "sandbox"), "qiospay-live": db => new QiosPayGateway(db, "live") };
const usable: Record<string, () => boolean> = { mock: demoEnabled, doku: () => dokuConfigured("sandbox"), "doku-live": () => dokuConfigured("live"), qiospay: () => qiospayConfigured("sandbox"), "qiospay-live": () => qiospayConfigured("live") };
const liveCodes = ["doku-live", "qiospay-live"];
export const isLiveGateway = (code: string) => liveCodes.includes(code);
/** Ada gateway asli yang pembayarannya perlu diperiksa. */
export const liveGatewayConfigured = () => liveCodes.some(code => usable[code]());
/** Boleh ditawarkan di checkout. Mematikan SHOP_ALLOW_PAYMENT menutup pembayaran baru, tetapi yang sudah dibuat tetap diperiksa. */
export function gatewayAvailable(code: string, sandbox: boolean) {
  return Object.hasOwn(adapters, code) && sandbox === !isLiveGateway(code) && usable[code]() && (sandbox || shopConfig().env.SHOP_ALLOW_PAYMENT);
}

export function gateway(db: ShopDb, code: string) {
  if (!Object.hasOwn(adapters, code) || !usable[code]()) throw Error("DISABLED");
  return adapters[code](db);
}

export const guardGateway = (effect: "payment" | "refund", origin: Origin, code: string) => guardEffect(effect, origin, code === "mock" ? "mock" : isLiveGateway(code) ? "live" : "sandbox");

import { base } from "./shop-auth";

export type Method = { id: number; name: string; category: string; expirationMinutes: number };
export type Preview = { subtotal: string; discount: string; customerFee: string; totalAmount: string; quoteId: string; expiresAt: string };
export type Summary = { id: number; invoiceNumber: string; status: string; paymentStatus: string; total: string; createdAt: string };
export type Listed = Summary & { expiredAt: string;
  items: { name: string; variant: string; quantity: number; delivered: number; thumbnail: string | null }[] };
export type Unit = { id: number; unit: number; status: string; type: string; deliveredAt: string | null; maskedKey: string | null;
  activationEmail: string | null; activationEta: string | null; hasInstructions: boolean };
export type DeliveryFile = { id: number; name: string; mimeType: string; size: number };
export type Secret = { deliveredKey: string | null; activationEmail: string | null; activationInstructions: unknown[] };
export type Detail = Summary & {
  serverTime: string; subtotal: string; discount: string;
  refunds: { amount: string; status: string }[];
  support: string | null; timeline: { status: string; at: string }[];
  lines: { id: number; name: string; variant: string; quantity: number; subtotal: string; status: string; slug: string;
    delivered: number; refunded: number; files: DeliveryFile[]; guide: string | null; terms: string | null; deliveries: Unit[] }[];
  payment: { id: number; status: string; method: string; paymentMethodId: number; simulator: boolean; canCancel: boolean; paymentUrl: string | null;
    expiredAt: string; customerFee: string; totalAmount: string; paymentInstructions: string;
    qrCode: string | null; virtualAccountNumber: string | null } | null;
};

/** Kode kanal gateway menjadi nama yang dikenal pembeli. */
export function methodName(code: string) {
  if (code === "VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI") return "BSI Virtual Account";
  const bank = /^VIRTUAL_ACCOUNT_(?:BANK_)?([A-Z]+)$/.exec(code)?.[1];
  if (!bank) return code;
  return (bank.length > 4 ? bank[0] + bank.slice(1).toLowerCase() : bank) + " Virtual Account";
}

const errors: Record<string, string> = {
  UNAUTHORIZED: "Sesi berakhir. Masuk kembali untuk melanjutkan.",
  NOT_FOUND: "Transaksi tidak ditemukan di akun ini.",
  LIMIT: "Periksa batas transaksi metode ini atau tunggu sebentar.",
  INVALID_VOUCHER: "Voucher tidak berlaku untuk pesanan ini.",
  INVALID_INPUT: "Periksa jumlah produk dan alamat email aktivasi.",
  ACTIVATION_EMAILS_REQUIRED: "Lengkapi email aktivasi untuk setiap lisensi.",
  UNAVAILABLE: "Produk atau layanan pembayaran sedang tidak tersedia.",
  METHOD_UNAVAILABLE: "Metode pembayaran ini sedang tidak tersedia. Pilih metode lain atau coba lagi nanti.",
  INVALID_STATE: "Status pesanan berubah. Muat ulang halaman.",
  SIGNATURE: "Simulasi berhasil ditolak karena tanda tangan tidak valid.",
  GATEWAY_TIMEOUT: "Gateway belum merespons. Status akan diperiksa lagi.",
  PRICE_CHANGED: "Harga berubah. Periksa total terbaru sebelum membayar.",
  QUOTE_EXPIRED: "Total sudah kedaluwarsa. Kami menghitung ulang untukmu.",
  QUOTE_INVALID: "Total perlu dihitung ulang sebelum membayar.",
  KEY_CONFLICT: "Permintaan ini sudah dipakai. Periksa daftar pesanan.",
};
export class NetworkFailure extends Error {}
export class ApiError extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}
export async function api<T>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  if (!base) throw Error("Layanan toko belum terhubung. Coba lagi nanti.");
  const url = new URL("/api/shop/" + path, base);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw Error("Gunakan koneksi HTTPS.");
  const res = await fetch(url, {
    credentials: "include", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
    // Server menolak perubahan tanpa Content-Type JSON, termasuk DELETE yang tidak punya isi.
    method, ...(method !== "GET" && { headers: { "Content-Type": "application/json" } }), ...(body && { body: JSON.stringify(body) }),
  }).catch(() => { throw new NetworkFailure("Koneksi terputus. Periksa jaringan, lalu coba lagi."); });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(errors[data?.error] ?? "Permintaan gagal. Silakan coba lagi.", data?.error ?? "");
  return data;
}

/** Lampiran diambil lewat POST karena setiap pengambilan dicatat dan butuh sesi pembeli. */
export const downloadFile = (file: DeliveryFile) => save("delivery-files/" + file.id, file.name, { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
export const downloadInvoice = (invoice: string) => save("orders/" + encodeURIComponent(invoice) + "/invoice", invoice + ".pdf");
async function save(path: string, name: string, options?: RequestInit) {
  if (!base) throw Error("Layanan toko belum terhubung. Coba lagi nanti.");
  const res = await fetch(new URL("/api/shop/" + path, base), { ...options,
    credentials: "include", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(60000) }).catch(() => { throw new NetworkFailure("Koneksi terputus. Periksa jaringan, lalu coba lagi."); });
  if (!res.ok) { const data = await res.json().catch(() => null); throw new ApiError(errors[data?.error] ?? "File belum bisa diunduh. Coba lagi.", data?.error ?? ""); }
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const states: Record<string,string> = {
  CREATED: "Menyiapkan invoice", PENDING: "Menunggu pembayaran", PAID: "Lunas", EXPIRED: "Kedaluwarsa",
  FAILED: "Gagal", CANCELLED: "Dibatalkan", PARTIALLY_REFUNDED: "Refund sebagian", REFUNDED: "Dana dikembalikan",
  WAITING_PAYMENT: "Menunggu pembayaran", PROCESSING: "Diproses", COMPLETED: "Selesai", PARTIALLY_COMPLETED: "Sebagian selesai",
  MANUAL_REVIEW: "Diproses tim PAWA", REVIEW: "Diproses tim PAWA", APPROVED: "Disetujui", REQUESTED: "Diajukan", REJECTED: "Ditolak", POLLING: "Menunggu aktivasi",
  WAITING: "Menunggu", READY: "Dalam antrean", CLAIMED: "Diproses", DELIVERED: "Terkirim",
};
export const label = (status: string) => states[status] ?? status;
export const money = (n: string) => "Rp" + BigInt(n).toLocaleString("id-ID");
export const localDate = (d: string) => new Date(d).toLocaleString("id-ID", {
  dateStyle: "medium", timeStyle: "long",
});
export function remaining(expiry: string, server: string, elapsed: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(expiry) - Date.parse(server) - elapsed) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

export const orderTabs = [
  { id: "all", name: "Semua" }, { id: "unpaid", name: "Belum bayar" }, { id: "processing", name: "Diproses" },
  { id: "sent", name: "Dikirim" }, { id: "completed", name: "Selesai" }, { id: "cancelled", name: "Dibatalkan" },
] as const;
export type OrderTab = (typeof orderTabs)[number]["id"];

/** Satu kalimat tentang keadaan pesanan dan apa yang perlu dilakukan pembeli. */
export function orderHint(order: Listed) {
  const sum = (key: "quantity" | "delivered") => order.items.reduce((n, item) => n + item[key], 0);
  switch (order.status) {
    case "WAITING_PAYMENT": return "Bayar sebelum " + localDate(order.expiredAt) + ".";
    case "UNPAID": return "Invoice sedang disiapkan.";
    case "MANUAL_REVIEW": case "REVIEW": return order.paymentStatus === "PAID"
      ? "Pembayaran sudah diterima. Tim PAWA sedang menyiapkan pesananmu." : "Tim PAWA sedang memeriksa pesanan ini.";
    case "PROCESSING": return "Pembayaran sudah diterima. Pesanan sedang disiapkan.";
    case "PARTIALLY_COMPLETED": return `${sum("delivered")} dari ${sum("quantity")} unit sudah terkirim.`;
    case "COMPLETED": return "Semua unit sudah terkirim. Buka pesanan untuk melihat lisensi dan petunjuknya.";
    case "EXPIRED": return "Waktu pembayaran habis sebelum pembayaran diterima.";
    case "FAILED": return "Pembayaran tidak berhasil.";
    case "CANCELLED": return "Pesanan ini dibatalkan.";
    case "REFUNDED": return "Dana pesanan ini sudah dikembalikan.";
    default: return "";
  }
}

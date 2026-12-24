import { base } from "./shop-auth";

export type Method = { id: number; name: string; category: string; expirationMinutes: number };
export type Variant = { id: number; slug: string; name: string; variant: string; price: string; requiresEmailActivation: boolean };
export type Preview = { subtotal: string; discount: string; customerFee: string; totalAmount: string };
export type Summary = { id: number; invoiceNumber: string; status: string; paymentStatus: string; total: string; createdAt: string };
export type Detail = Summary & {
  serverTime: string; subtotal: string; discount: string;
  refunds: { amount: string; status: string }[];
  lines: { name: string; variant: string; quantity: number; subtotal: string; status: string;
    deliveries: { deliveredKey: string | null; activationEmail: string | null; activationInstructions: unknown[] }[] }[];
  payment: { id: number; status: string; method: string; paymentMethodId: number; simulator: boolean;
    expiredAt: string; customerFee: string; totalAmount: string; paymentInstructions: string;
    qrCode: string | null; virtualAccountNumber: string | null } | null;
};

const errors: Record<string, string> = {
  UNAUTHORIZED: "Sesi berakhir. Masuk kembali untuk melanjutkan.",
  NOT_FOUND: "Transaksi tidak ditemukan di akun ini.",
  LIMIT: "Periksa batas transaksi metode ini atau tunggu sebentar.",
  INVALID_VOUCHER: "Voucher tidak berlaku untuk pesanan ini.",
  INVALID_INPUT: "Periksa jumlah produk dan alamat email aktivasi.",
  ACTIVATION_EMAILS_REQUIRED: "Lengkapi email aktivasi untuk setiap lisensi.",
  UNAVAILABLE: "Produk atau layanan pembayaran sedang tidak tersedia.",
  METHOD_UNAVAILABLE: "Pilih metode pembayaran lain.",
  INVALID_STATE: "Status pesanan berubah. Muat ulang halaman.",
  SIGNATURE: "Simulasi berhasil ditolak karena tanda tangan tidak valid.",
  GATEWAY_TIMEOUT: "Gateway belum merespons. Status akan diperiksa lagi.",
  KEY_CONFLICT: "Permintaan ini sudah dipakai. Periksa daftar pesanan.",
};
export class NetworkFailure extends Error {}
export async function api<T>(path: string, body?: object): Promise<T> {
  if (!base) throw Error("Hubungkan backend Shop untuk mengakses pembayaran.");
  const url = new URL("/api/shop/" + path, base);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw Error("Gunakan koneksi HTTPS.");
  const res = await fetch(url, {
    credentials: "include", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => { throw new NetworkFailure("Koneksi terputus. Cek pesanan sebelum mencoba lagi."); });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Error(errors[data?.error] ?? "Permintaan gagal. Silakan coba lagi.");
  return data;
}
export async function variantsForCart() {
  const rows: Variant[] = [];
  let cursor = 0;
  do {
    const page = await api<{ rows: Variant[]; after: number | null }>("variants?after=" + cursor);
    rows.push(...page.rows);
    cursor = page.after ?? 0;
  } while (cursor);
  return rows;
}

const states: Record<string,string> = {
  CREATED: "Menyiapkan invoice", PENDING: "Menunggu pembayaran", PAID: "Lunas", EXPIRED: "Kedaluwarsa",
  FAILED: "Gagal", CANCELLED: "Dibatalkan", PARTIALLY_REFUNDED: "Refund sebagian", REFUNDED: "Dana dikembalikan",
  WAITING_PAYMENT: "Menunggu pembayaran", PROCESSING: "Diproses", COMPLETED: "Selesai", PARTIALLY_COMPLETED: "Sebagian selesai",
  MANUAL_REVIEW: "Ditinjau oleh PAWA", REVIEW: "Ditinjau oleh PAWA", APPROVED: "Disetujui", POLLING: "Menunggu aktivasi",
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

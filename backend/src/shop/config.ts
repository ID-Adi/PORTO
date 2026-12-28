import { z } from "zod";

// Semua efek nyata mati secara default. Mode dibaca ulang setiap kali agar job lama
// tetap diperiksa terhadap lingkungan yang sedang berjalan.
const flag = z.enum(["true", "false"]).default("false").transform(v => v === "true");
const schema = z.object({
  NODE_ENV: z.string().default("production"),
  SHOP_DEMO: flag, SHOP_ALLOW_PURCHASE: flag, SHOP_ALLOW_PAYMENT: flag, SHOP_ALLOW_REFUND: flag,
  SHOP_AUTO_FULFILLMENT: flag, SHOP_SCHEDULED_SYNC: flag, SHOP_SEND_EMAILS: flag,
  SHOP_ALLOW_SUPPLIER_READ: z.enum(["true", "false"]).default("true").transform(v => v === "true"),
  SHOP_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(10080).default(60),
  SHOP_MOCK_WEBHOOK_SECRET: z.string().optional(), SHOP_ENCRYPTION_KEY: z.string().optional(),
  PRODSELLER_API_KEY: z.string().optional(), SHOPBOT_CONNECTION_CODE: z.string().optional(), ZOOMSTORE_API_KEY: z.string().optional(),
  DOKU_SANDBOX_CLIENT_ID: z.string().optional(), DOKU_SANDBOX_SECRET_KEY: z.string().optional(),
  DOKU_CLIENT_ID: z.string().optional(), DOKU_SECRET_KEY: z.string().optional(),
  QIOSPAY_SANDBOX_API_KEY: z.string().optional(), QIOSPAY_SANDBOX_SECRET: z.string().optional(),
  QIOSPAY_API_KEY: z.string().optional(), QIOSPAY_PRIVATE_KEY: z.string().optional(),
  SHOP_STOREFRONT_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3001"),
});
export type Origin = "DEMO" | "SANDBOX" | "LIVE";

export function shopConfig(source: NodeJS.ProcessEnv = process.env) {
  const blank = Object.fromEntries(Object.keys(schema.shape).map(k => [k, source[k]?.trim() || undefined]));
  const parsed = schema.safeParse(blank);
  if (!parsed.success) throw Error("SHOP_CONFIG_INVALID:" + parsed.error.issues.map(i => i.path.join(".")).join(","));
  const env = parsed.data;
  const local = env.NODE_ENV === "development" || env.NODE_ENV === "test";
  return { env, local, demo: local && env.SHOP_DEMO, origin: (local && env.SHOP_DEMO ? "DEMO" : "LIVE") as Origin };
}

// Dipanggil saat startup API dan worker. Hanya nama variabel yang keluar, tidak pernah nilainya.
export function assertShopConfig(source: NodeJS.ProcessEnv = process.env) {
  const { env, local, demo } = shopConfig(source);
  const reject: string[] = [];
  if (env.SHOP_DEMO && !local) reject.push("SHOP_DEMO_IN_PRODUCTION");
  // Pembelian dan refund live belum ada. Pembayaran live hanya di production. Flag lain menolak startup, bukan diam-diam diabaikan.
  for (const name of ["SHOP_ALLOW_PURCHASE", "SHOP_ALLOW_PAYMENT", "SHOP_ALLOW_REFUND", "SHOP_AUTO_FULFILLMENT"] as const) {
    if (env[name] && (local || name !== "SHOP_ALLOW_PAYMENT")) reject.push(name + "_NOT_SUPPORTED");
  }
  if (Boolean(env.DOKU_CLIENT_ID) !== Boolean(env.DOKU_SECRET_KEY)) reject.push("DOKU_INCOMPLETE");
  if (env.DOKU_SECRET_KEY && env.DOKU_SECRET_KEY === env.DOKU_SANDBOX_SECRET_KEY) reject.push("DOKU_KEYS_REUSED");
  if (!local && env.SHOP_ALLOW_PAYMENT) {
    if (!env.DOKU_SECRET_KEY && !env.QIOSPAY_PRIVATE_KEY) reject.push("DOKU_SECRET_KEY_OR_QIOSPAY_PRIVATE_KEY");
    if (!env.SHOP_STOREFRONT_URL.startsWith("https://")) reject.push("SHOP_STOREFRONT_URL");
  }
  if (demo && (env.SHOP_MOCK_WEBHOOK_SECRET?.length ?? 0) < 32) reject.push("SHOP_MOCK_WEBHOOK_SECRET");
  if (demo && !/^[a-f\d]{64}$/i.test(env.SHOP_ENCRYPTION_KEY ?? "")) reject.push("SHOP_ENCRYPTION_KEY");
  if (env.SHOP_ENCRYPTION_KEY && env.SHOP_ENCRYPTION_KEY === env.SHOP_MOCK_WEBHOOK_SECRET) reject.push("SHOP_KEYS_REUSED");
  if (Boolean(env.DOKU_SANDBOX_CLIENT_ID) !== Boolean(env.DOKU_SANDBOX_SECRET_KEY)) reject.push("DOKU_SANDBOX_INCOMPLETE");
  if (Boolean(env.QIOSPAY_SANDBOX_API_KEY) !== Boolean(env.QIOSPAY_SANDBOX_SECRET)) reject.push("QIOSPAY_SANDBOX_INCOMPLETE");
  // Alamat API sandbox dan live sama. Key live di sini akan membuat tagihan asli.
  if (env.QIOSPAY_SANDBOX_API_KEY && !env.QIOSPAY_SANDBOX_API_KEY.startsWith("qp_test_")) reject.push("QIOSPAY_SANDBOX_KEY_NOT_TEST");
  if (Boolean(env.QIOSPAY_API_KEY) !== Boolean(env.QIOSPAY_PRIVATE_KEY)) reject.push("QIOSPAY_INCOMPLETE");
  if (env.QIOSPAY_API_KEY && !env.QIOSPAY_API_KEY.startsWith("qp_live_")) reject.push("QIOSPAY_KEY_NOT_LIVE");
  if (env.QIOSPAY_PRIVATE_KEY && env.QIOSPAY_PRIVATE_KEY === env.QIOSPAY_SANDBOX_SECRET) reject.push("QIOSPAY_KEYS_REUSED");
  if (reject.length) throw Error("SHOP_CONFIG_UNSAFE:" + reject.join(","));
  return { demo };
}

export type Effect = "purchase" | "payment" | "refund";
// Satu gerbang untuk semua efek. Asal transaksi harus sama dengan mode proses.
export function guardEffect(effect: Effect, origin: string, target: "mock" | "sandbox" | "live") {
  const { demo, local, env } = shopConfig();
  if (effect === "payment" && target === "live" && origin === "LIVE" && !local && env.SHOP_ALLOW_PAYMENT) return;
  if (!demo || origin !== "DEMO" || !(target === "mock" || (target === "sandbox" && effect === "payment"))) throw Error("EFFECT_BLOCKED:" + effect);
}

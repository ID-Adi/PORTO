import { sql } from "drizzle-orm";
import {
  boolean, check, customType, foreignKey, index, integer, jsonb, numeric, pgEnum, pgTable,
  serial, text, timestamp, unique, uniqueIndex, varchar, type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

export const pricingType = pgEnum("shop_pricing_type", ["FIXED", "PERCENTAGE", "NOMINAL", "TARGET_MARGIN"]);
export const deliveryType = pgEnum("shop_delivery_type", ["INSTANT", "EMAIL", "CUSTOM"]);
export const orderStatus = pgEnum("shop_order_status", [
  "UNPAID", "WAITING_PAYMENT", "PARTIALLY_COMPLETED", "FAILED", "MANUAL_REVIEW", "REFUNDED", "PROCESSING", "COMPLETED", "REVIEW", "EXPIRED", "CANCELLED",
]);
export const paymentStatus = pgEnum("shop_payment_status", ["UNPAID", "CREATED", "PENDING", "CANCELLED", "PARTIALLY_REFUNDED", "PAID", "FAILED", "EXPIRED", "REFUNDED"]);
export const fulfillmentStatus = pgEnum("shop_fulfillment_status", [
  "WAITING", "READY", "CLAIMED", "POLLING", "DELIVERED", "REVIEW", "CANCELLED",
]);
export const syncStatus = pgEnum("shop_sync_status", ["RUNNING", "SUCCESS", "FAILED"]);

const time = (name: string) => timestamp(name, { withTimezone: true });
const money = (name: string) => numeric(name, { precision: 30, scale: 10 });
const idr = (name: string) => numeric(name, { precision: 24, scale: 0 });
const base = () => ({
  id: serial("id").primaryKey(),
  createdAt: time("created_at").defaultNow().notNull(),
  updatedAt: time("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
});
const catalog = () => ({
  ...base(), isActive: boolean("is_active").notNull().default(false), deletedAt: time("deleted_at"),
});
const percent = (name: string) => numeric(name, { precision: 9, scale: 4 });
const priority = () => integer("priority").notNull().default(100);
const sort = () => integer("sort_order").notNull().default(0);

export const providers = pgTable("shop_providers", {
  ...catalog(), code: text("code").unique().notNull(), name: text("name").notNull(),
  baseUrl: text("base_url").notNull(), credentialReference: text("credential_reference"),
  currency: text("currency").notNull(), priority: priority(), lastSyncAt: time("last_sync_at"), nextSyncAt: time("next_sync_at"),
});

export const providerProducts = pgTable("shop_provider_products", {
  ...catalog(), providerId: integer("provider_id").notNull().references(() => providers.id),
  externalProductId: text("external_product_id").notNull(), name: text("name").notNull(),
  description: text("description"), imageUrl: text("image_url"),
  price: money("price").notNull(), publicPrice: money("public_price"),
  currency: text("currency").notNull(), stock: integer("stock"),
  inStock: boolean("in_stock").notNull(), sold: integer("sold"),
  deliveryType: deliveryType("delivery_type").notNull(), externalDelivery: text("external_delivery").notNull(),
  requiresEmailActivation: boolean("requires_email_activation").notNull(),
  lastSyncAt: time("last_sync_at").notNull(), missingSince: time("missing_since"),
}, t => [
  unique().on(t.providerId, t.externalProductId), unique().on(t.id, t.providerId),
  check("shop_valid_stock", sql`${t.stock} >= 0 and ${t.price} >= 0`),
  index("shop_supplier_available").on(t.providerId, t.isActive, t.inStock),
]);

export const shopCategories = pgTable("shop_categories", {
  ...catalog(), name: text("name").notNull(), slug: text("slug").unique().notNull(),
  description: text("description"), image: text("image"), sortOrder: sort(),
  icon: text("icon"), minimumMargin: percent("minimum_margin"),
});

export const shopProducts = pgTable("shop_products", {
  ...catalog(), categoryId: integer("category_id").notNull().references(() => shopCategories.id),
  name: text("name").notNull(), slug: text("slug").unique().notNull(),
  description: text("description"), shortDescription: text("short_description"),
  thumbnail: text("thumbnail"), termsAndConditions: text("terms_and_conditions"),
  isFeatured: boolean("is_featured").notNull().default(false),
  // DRAFT = belum pernah terbit, PUBLISHED = isActive, INACTIVE = pernah terbit, ARCHIVED = deletedAt.
  publishedAt: time("published_at"), visibility: text("visibility", { enum: ["PUBLIC", "UNLISTED"] }).notNull().default("PUBLIC"),
  gallery: jsonb("gallery").$type<string[]>().notNull().default([]), tags: jsonb("tags").$type<string[]>().notNull().default([]),
  guide: text("guide"), seoTitle: text("seo_title"), seoDescription: text("seo_description"),
  minimumMargin: percent("minimum_margin"), minimumProfit: idr("minimum_profit"),
}, t => [index("shop_category_active").on(t.categoryId, t.isActive)]);

export const variants = pgTable("shop_product_variants", {
  ...catalog(), productId: integer("product_id").notNull().references(() => shopProducts.id),
  name: text("name").notNull(), sku: text("sku").unique().notNull(), description: text("description"),
  sellingPrice: idr("selling_price"), originalPrice: idr("original_price"),
  pricingType: pricingType("pricing_type").notNull(), markupValue: money("markup_value").notNull().default("0"),
  sortOrder: sort(), duration: text("duration"), license: text("license"),
  // Penjualan di bawah batas laba hanya lewat override berizin, beralasan dan berbatas waktu.
  overrideUntil: time("override_until"), overrideReason: text("override_reason"), overrideBy: text("override_by").references(() => user.id),
}, t => [
  index("shop_variant_list").on(t.productId, t.isActive, t.sortOrder),
  check("shop_variant_price", sql`${t.markupValue} >= 0 AND
    (${t.pricingType} <> 'FIXED' OR (${t.sellingPrice} IS NOT NULL AND ${t.sellingPrice} > 0))`),
]);

export const productProviders = pgTable("shop_product_providers", {
  ...catalog(), productVariantId: integer("product_variant_id").notNull(),
  providerProductId: integer("provider_product_id").notNull(),
  priority: priority(), approvedCost: money("approved_cost"),
}, t => [
  foreignKey({ name: "shop_link_variant_fk", columns: [t.productVariantId], foreignColumns: [variants.id] }),
  foreignKey({ name: "shop_link_supply_fk", columns: [t.providerProductId], foreignColumns: [providerProducts.id] }),
  unique("shop_variant_supply").on(t.productVariantId, t.providerProductId), index("shop_source_product").on(t.providerProductId),
  unique("shop_source_identity").on(t.id, t.productVariantId, t.providerProductId),
]);

export const exchangeRates = pgTable("shop_exchange_rates", {
  ...base(), baseCurrency: text("base_currency").notNull(), targetCurrency: text("target_currency").notNull(),
  rate: money("rate").notNull(), source: text("source").notNull(), effectiveAt: time("effective_at").notNull(),
}, t => [
  unique("shop_rate_pair_time").on(t.baseCurrency, t.targetCurrency, t.effectiveAt),
  check("shop_rate_positive", sql`${t.rate} > 0`),
]);

export const orders = pgTable("shop_orders", {
  ...base(), invoiceNumber: text("invoice_number").notNull().unique(),
  checkoutKey: varchar("checkout_key", { length: 100 }).unique().notNull(),
  customerId: text("customer_id").references(() => user.id), customerEmail: text("customer_email").notNull(),
  subtotal: idr("subtotal").notNull(), discount: idr("discount").notNull().default("0"),
  customerFee: idr("customer_fee").notNull().default("0"),
  voucherCode: text("voucher_code"), checkoutHash: text("checkout_hash"),
  paymentFee: idr("payment_fee").notNull().default("0"), grandTotal: idr("grand_total").notNull(),
  currency: text("currency").notNull().default("IDR"),
  status: orderStatus("status").notNull().default("UNPAID"),
  paymentStatus: paymentStatus("payment_status").notNull().default("UNPAID"),
  paidAt: time("paid_at"), expiredAt: time("expired_at").notNull(), completedAt: time("completed_at"),
  cancelledAt: time("cancelled_at"),
  origin: text("origin", { enum: ["DEMO", "SANDBOX", "LIVE"] }).notNull().default("DEMO"),
  correlationId: text("correlation_id"), quoteId: text("quote_id").unique(),
}, t => [
  index("shop_owner_orders").on(t.customerId, t.createdAt), index("shop_expiry").on(t.status, t.expiredAt),
  check("shop_order_balance", sql`${t.grandTotal} = ${t.subtotal} - ${t.discount} + ${t.customerFee} AND ${t.grandTotal} > 0
    AND ${t.discount} >= 0 AND ${t.paymentFee} >= 0`),
]);

export const orderItems = pgTable("shop_order_items", {
  ...base(), orderId: integer("order_id").notNull().references(() => orders.id),
  productVariantId: integer("product_variant_id").notNull().references(() => variants.id),
  productName: text("product_name").notNull(), variantName: text("variant_name").notNull(),
  sku: text("sku").notNull(), quantity: integer("quantity").notNull(),
  unitPrice: idr("unit_price").notNull(), subtotal: idr("subtotal").notNull(),
  estimatedCost: idr("estimated_cost").notNull(), actualCost: idr("actual_cost"), profit: idr("profit"),
  status: fulfillmentStatus("status").notNull().default("WAITING"),
  discountShare: idr("discount_share").notNull().default("0"), feeShare: idr("fee_share").notNull().default("0"),
  pricingSnapshot: jsonb("pricing_snapshot").$type<Record<string, string | number | null>>(),
}, t => [
  index("shop_items_order").on(t.orderId), index("shop_items_variant").on(t.productVariantId),
  unique("shop_item_identity").on(t.id, t.productVariantId, t.quantity),
  check("shop_line_total", sql`${t.quantity} > 0 AND ${t.unitPrice} > 0 AND ${t.subtotal} = ${t.quantity} * ${t.unitPrice}`),
]);

export const gateways = pgTable("shop_payment_gateways", {
  ...base(), name: text("name").notNull(), code: text("code").notNull().unique(),
  isActive: boolean("is_active").notNull().default(false), isSandbox: boolean("is_sandbox").notNull().default(true),
  priority: integer("priority").notNull().default(100), credentialReference: text("credential_reference"),
});

export const methods = pgTable("shop_payment_methods", {
  ...base(), paymentGatewayId: integer("payment_gateway_id").notNull().references(() => gateways.id),
  name: text("name").notNull(), code: text("code").notNull(), logo: text("logo"),
  category: text("category", { enum: ["QRIS", "E_WALLET", "VIRTUAL_ACCOUNT", "BANK_TRANSFER", "RETAIL"] }).notNull(),
  feeType: text("fee_type", { enum: ["FIXED", "PERCENTAGE", "FIXED_AND_PERCENTAGE"] }).notNull(),
  feeFlat: idr("fee_flat").notNull().default("0"),
  feePercentage: numeric("fee_percentage", { precision: 9, scale: 6 }).notNull().default("0"),
  feeBearer: text("fee_bearer", { enum: ["CUSTOMER", "MERCHANT", "SHARED"] }).notNull(),
  minimumAmount: idr("minimum_amount").notNull(), maximumAmount: idr("maximum_amount").notNull(),
  expirationMinutes: integer("expiration_minutes").notNull(), sortOrder: integer("sort_order").notNull(),
  isActive: boolean("is_active").notNull().default(false),
}, t => [unique().on(t.paymentGatewayId, t.code),
  check("shop_method_bounds", sql`${t.minimumAmount} > 0 AND ${t.maximumAmount} >= ${t.minimumAmount}
    AND ${t.feePercentage} BETWEEN 0 AND 100 AND ${t.feeFlat} >= 0 AND ${t.expirationMinutes} > 0`)]);

export const payments = pgTable("shop_payments", {
  ...base(), orderId: integer("order_id").notNull().references(() => orders.id),
  paymentGatewayId: integer("payment_gateway_id").references(() => gateways.id),
  paymentMethodId: integer("payment_method_id").references(() => methods.id),
  merchantReference: text("merchant_reference").unique(), idempotencyKey: text("idempotency_key").unique(),
  accepted: boolean("accepted").notNull().default(false), reviewReason: text("review_reason"),
  feeSnapshot: jsonb("fee_snapshot").$type<Record<string, string>>(),
  customerFee: idr("customer_fee").notNull().default("0"), merchantFee: idr("merchant_fee").notNull().default("0"),
  totalAmount: idr("total_amount"), netAmount: idr("net_amount"),
  externalStatus: text("external_status"), paymentUrl: text("payment_url"), qrCode: text("qr_code"),
  virtualAccountNumber: text("virtual_account_number"), paymentInstructions: text("payment_instructions"),
  failedAt: time("failed_at"), cancelledAt: time("cancelled_at"), nextCheckAt: time("next_check_at"),
  paymentGateway: text("payment_gateway").notNull(), externalPaymentId: text("external_payment_id"),
  paymentMethod: text("payment_method"), amount: idr("amount").notNull(), fee: idr("fee").notNull().default("0"),
  currency: text("currency").notNull().default("IDR"),
  status: paymentStatus("status").notNull().default("UNPAID"), paidAt: time("paid_at"), expiredAt: time("expired_at"),
}, t => [
  unique().on(t.paymentGateway, t.externalPaymentId), index("shop_order_payments").on(t.orderId),
  uniqueIndex("shop_one_accepted").on(t.orderId).where(sql`${t.accepted}`),
  index("shop_reconcile").on(t.nextCheckAt),
  check("shop_payment_balance", sql`${t.merchantReference} IS NULL OR
    (${t.customerFee} >= 0 AND ${t.merchantFee} >= 0 AND ${t.fee} = ${t.customerFee} + ${t.merchantFee}
    AND ${t.totalAmount} = ${t.amount} + ${t.customerFee} AND ${t.netAmount} = ${t.amount} - ${t.merchantFee})`),
  check("shop_payment_amount", sql`${t.amount} > 0 and ${t.fee} >= 0`),
]);

export const providerOrders = pgTable("shop_provider_orders", {
  ...base(), orderItemId: integer("order_item_id").notNull().unique(),
  productProviderId: integer("product_provider_id").notNull(),
  providerId: integer("provider_id").notNull().references(() => providers.id),
  productVariantId: integer("product_variant_id").notNull(), providerProductId: integer("provider_product_id").notNull(),
  externalProductId: text("external_product_id").notNull(), externalOrderId: text("external_order_id"),
  idempotencyKey: varchar("idempotency_key", { length: 100 }).unique().notNull(),
  quantity: integer("quantity").notNull(), unitCost: money("unit_cost").notNull(),
  deliveryType: deliveryType("delivery_type").notNull(), activationEmailsEncrypted: text("activation_emails_encrypted"),
  amount: money("amount"), currency: text("currency").notNull(), exchangeRate: money("exchange_rate").notNull(),
  amountIdr: idr("amount_idr"), membershipDiscount: money("membership_discount"),
  bulkDiscount: money("bulk_discount"), discountAmount: money("discount_amount"),
  status: fulfillmentStatus("status").notNull().default("WAITING"), externalStatus: text("external_status"),
  retryCount: integer("retry_count").notNull().default(0), lastError: text("last_error"),
  nextRetryAt: time("next_retry_at"), lastCheckedAt: time("last_checked_at"),
  // Niat pembelian ditulis sebelum HTTP. Bila terisi tanpa externalOrderId, hasilnya belum pasti.
  purchaseStartedAt: time("purchase_started_at"), payloadHash: text("payload_hash"),
  claimToken: text("claim_token"), deliveredAt: time("delivered_at"),
}, t => [
  unique().on(t.providerId, t.externalOrderId),
  foreignKey({ name: "shop_item_fk", columns: [t.orderItemId, t.productVariantId, t.quantity],
    foreignColumns: [orderItems.id, orderItems.productVariantId, orderItems.quantity] }),
  foreignKey({ name: "shop_source_fk", columns: [t.productProviderId, t.productVariantId, t.providerProductId],
    foreignColumns: [productProviders.id, productProviders.productVariantId, productProviders.providerProductId] }),
  foreignKey({ name: "shop_origin_fk", columns: [t.providerProductId, t.providerId],
    foreignColumns: [providerProducts.id, providerProducts.providerId] }),
  index("shop_queue").on(t.status, t.nextRetryAt), index("shop_source_orders").on(t.productProviderId),
  check("shop_snapshot_cost", sql`${t.unitCost} >= 0 AND ${t.exchangeRate} > 0 AND ${t.amount} >= 0`),
]);

export const deliveries = pgTable("shop_order_deliveries", {
  ...base(), providerOrderId: integer("provider_order_id").notNull(),
  unitIndex: integer("unit_index").notNull(), deliveryType: deliveryType("delivery_type").notNull(),
  payloadEncrypted: text("payload_encrypted").notNull(),
  status: fulfillmentStatus("status").notNull(), deliveredAt: time("delivered_at"),
}, t => [
  foreignKey({ name: "shop_delivery_order_fk", columns: [t.providerOrderId], foreignColumns: [providerOrders.id] }),
  unique().on(t.providerOrderId, t.unitIndex), check("shop_unit_index", sql`${t.unitIndex} >= 0`),
]);

const bytes = customType<{ data: Buffer; driverData: Uint8Array }>({ dataType: () => "bytea", fromDriver: v => Buffer.from(v) });
/** Lampiran pengiriman manual per item. Isinya terenkripsi seperti isi unit. */
export const deliveryFiles = pgTable("shop_delivery_files", {
  ...base(), providerOrderId: integer("provider_order_id").notNull(), position: integer("position").notNull(),
  name: text("name").notNull(), mimeType: text("mime_type").notNull(), size: integer("size").notNull(),
  contentEncrypted: bytes("content_encrypted").notNull(),
}, t => [
  foreignKey({ name: "shop_delivery_file_order_fk", columns: [t.providerOrderId], foreignColumns: [providerOrders.id] }),
  unique("shop_delivery_file_position").on(t.providerOrderId, t.position), check("shop_delivery_file_size", sql`${t.size} > 0`),
]);

export const syncLogs = pgTable("shop_provider_sync_logs", {
  ...base(), providerId: integer("provider_id").notNull().references(() => providers.id),
  syncType: text("sync_type").default("FULL").notNull(), status: syncStatus("status").notNull(),
  totalProducts: integer("total_products").notNull().default(0),
  createdProducts: integer("created_products").notNull().default(0),
  updatedProducts: integer("updated_products").notNull().default(0),
  failedProducts: integer("failed_products").notNull().default(0),
  priceChanges: integer("price_changes").notNull().default(0), missingProducts: integer("missing_products").notNull().default(0),
  durationMs: integer("duration_ms"), trigger: text("trigger").notNull().default("MANUAL"),
  errorMessage: text("error_message"), startedAt: time("started_at").notNull().defaultNow(), finishedAt: time("finished_at"),
}, t => [index("shop_sync_history").on(t.providerId, t.startedAt)]);

export const statusHistory = pgTable("shop_order_status_history", {
  ...base(), orderId: integer("order_id").notNull().references(() => orders.id),
  previousStatus: orderStatus("previous_status"), currentStatus: orderStatus("current_status").notNull(),
  description: text("description"), actor: text("actor"),
}, t => [index("shop_history_order").on(t.orderId, t.createdAt)]);

// Shared across processes using the same outbound IP.
export const providerBudget = pgTable("shop_provider_budget", {
  scope: text("scope").primaryKey(), hits: jsonb("hits").$type<number[]>().notNull().default([]),
  blockedUntil: time("blocked_until"),
});

export const paymentHistory = pgTable("shop_payment_history", {
  ...base(), paymentId: integer("payment_id").notNull().references(() => payments.id),
  previousStatus: paymentStatus("previous_status"), currentStatus: paymentStatus("current_status").notNull(),
  source: text("source").notNull(), description: text("description"),
}, t => [index("shop_payment_transitions").on(t.paymentId, t.id)]);

export const webhooks = pgTable("shop_payment_webhooks", {
  ...base(), paymentId: integer("payment_id").references(() => payments.id),
  paymentGatewayId: integer("payment_gateway_id").notNull().references(() => gateways.id),
  externalEventId: text("external_event_id"), deduplicationKey: text("deduplication_key").notNull().unique(),
  eventType: text("event_type").notNull(), sanitizedPayload: jsonb("sanitized_payload").$type<Record<string,string>>().notNull(),
  signatureValid: boolean("signature_valid").notNull(), processingStatus: text("processing_status").notNull(),
  processingAttempts: integer("processing_attempts").notNull().default(0), errorMessage: text("error_message"),
  receivedAt: time("received_at").defaultNow().notNull(), processedAt: time("processed_at"), retryAt: time("retry_at"),
}, t => [unique().on(t.paymentGatewayId, t.externalEventId), index("shop_event_retry").on(t.retryAt)]);

export const refundStatus = pgEnum("shop_refund_status", [
  "REQUESTED", "APPROVED", "PROCESSING", "COMPLETED", "REJECTED", "FAILED",
]);
export const refunds = pgTable("shop_refunds", {
  ...base(), paymentId: integer("payment_id").notNull().references(() => payments.id),
  orderId: integer("order_id").notNull().references(() => orders.id),
  externalRefundId: text("external_refund_id"), idempotencyKey: text("idempotency_key").notNull().unique(),
  amount: idr("amount").notNull(), reason: text("reason").notNull(), status: refundStatus("status").notNull(),
  requestedBy: text("requested_by").references(() => user.id), processedBy: text("processed_by").references(() => user.id),
  requestedAt: time("requested_at").notNull().defaultNow(), completedAt: time("completed_at"),
  retryAt: time("retry_at"), attempts: integer("attempts").default(0).notNull(),
  decidedAt: time("decided_at"), decisionNote: text("decision_note"), reviewReason: text("review_reason"),
}, t => [index("shop_refund_payment").on(t.paymentId), index("shop_refund_due").on(t.retryAt),
  check("shop_refund_positive", sql`${t.amount} > 0`)]);

export const notices = pgTable("shop_notifications", {
  ...base(), orderId: integer("order_id").notNull().references(() => orders.id),
  kind: text("kind").notNull(), dedup: text("dedup").notNull().unique(),
  attempts: integer("attempts").notNull().default(0), retryAt: time("retry_at").defaultNow(),
  sentAt: time("sent_at"), lease: text("lease"),
}, t => [index("shop_notice_due").on(t.retryAt)]);

export const financialAudit = pgTable("shop_financial_audit", {
  ...base(), actor: text("actor").notNull(), action: text("action").notNull(),
  entity: text("entity").notNull(), details: jsonb("details"),
});

// Independent, durable upstream state for the sandbox adapter only.
export const mockLedger = pgTable("shop_mock_ledger", {
  reference: text("reference").primaryKey(), externalId: text("external_id").unique().notNull(),
  amount: idr("amount").notNull(), currency: text("currency").notNull(), status: text("status").notNull(),
  expires: time("expires").notNull(), scenario: text("scenario"), paidAt: time("paid_at"),
  credits: jsonb("credits").$type<Record<string,string>>().notNull().default({}),
});

// Corrections are new entries. An original entry can be reversed only once.
export const financeEntries = pgTable("shop_finance_entries", {
  ...base(), kind: text("kind", { enum: ["EXPENSE", "TOPUP", "SUPPLIER_REFUND", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"] }).notNull(),
  category: text("category").notNull(), note: text("note").notNull(),
  amount: idr("amount").notNull(), usdt: money("usdt").notNull().default("0"),
  providerId: integer("provider_id").references(() => providers.id),
  occurredAt: time("occurred_at").notNull(), actor: text("actor").notNull().references(() => user.id),
  fee: idr("fee").notNull().default("0"), source: text("source"), reference: text("reference"), proofUrl: text("proof_url"),
  idempotencyKey: text("idempotency_key").notNull().unique(), reversalOf: integer("reversal_of").unique(),
}, t => [
  foreignKey({ name: "shop_finance_original", columns: [t.reversalOf], foreignColumns: [t.id] }),
  index("shop_finance_period").on(t.occurredAt, t.id),
  check("shop_entry_valid", sql`${t.amount} > 0 AND ((${t.kind} = 'EXPENSE' AND ${t.usdt} = 0 AND ${t.providerId} IS NULL)
    OR (${t.kind} <> 'EXPENSE' AND ${t.usdt} > 0 AND ${t.providerId} IS NOT NULL))`),
]);

export const priceHistory = pgTable("shop_price_history", {
  ...base(), providerProductId: integer("provider_product_id").notNull().references(() => providerProducts.id),
  syncLogId: integer("sync_log_id").references(() => syncLogs.id),
  previousPrice: money("previous_price"), price: money("price").notNull(),
}, t => [index("shop_price_changes").on(t.providerProductId, t.id)]);

// Setiap perubahan adalah versi baru. Baris terakhir yang berlaku dan ID-nya disalin ke snapshot harga.
export const shopSettings = pgTable("shop_settings", {
  ...base(), data: jsonb("data").$type<Record<string, unknown>>().notNull(), actor: text("actor").references(() => user.id),
});

export const shopStaff = pgTable("shop_staff", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  grantedBy: text("granted_by").references(() => user.id), updatedAt: time("updated_at").defaultNow().notNull(),
});

export const quotes = pgTable("shop_quotes", {
  id: text("id").primaryKey(), customerId: text("customer_id").notNull().references(() => user.id),
  inputHash: text("input_hash").notNull(), totalAmount: idr("total_amount").notNull(),
  settingsVersion: integer("settings_version").notNull(), detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
  createdAt: time("created_at").defaultNow().notNull(), expiresAt: time("expires_at").notNull(), consumedAt: time("consumed_at"),
}, t => [index("shop_quote_owner").on(t.customerId, t.expiresAt)]);

export const cartItems = pgTable("shop_cart_items", {
  ...base(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  productVariantId: integer("product_variant_id").notNull().references(() => variants.id),
  quantity: integer("quantity").notNull(), seenPrice: idr("seen_price"),
}, t => [unique("shop_cart_line").on(t.userId, t.productVariantId), check("shop_cart_quantity", sql`${t.quantity} BETWEEN 1 AND 100`)]);

export const wishlistItems = pgTable("shop_wishlist_items", {
  ...base(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => shopProducts.id),
}, t => [unique("shop_wish_line").on(t.userId, t.productId)]);

export const refundLines = pgTable("shop_refund_lines", {
  ...base(), refundId: integer("refund_id").notNull().references(() => refunds.id),
  orderItemId: integer("order_item_id").notNull().references(() => orderItems.id),
  quantity: integer("quantity").notNull(), amount: idr("amount").notNull(),
}, t => [unique("shop_refund_item").on(t.refundId, t.orderItemId), index("shop_refund_units").on(t.orderItemId),
  check("shop_refund_line", sql`${t.quantity} > 0 AND ${t.amount} > 0`)]);

export const accountType = pgEnum("shop_account_type", ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]);
export const ledgerAccounts = pgTable("shop_ledger_accounts", {
  code: text("code").primaryKey(), name: text("name").notNull(), type: accountType("type").notNull(),
});

// Keseimbangan dan larangan ubah/hapus dijaga trigger di migrasi 0030.
export const journals = pgTable("shop_journals", {
  id: serial("id").primaryKey(), createdAt: time("created_at").defaultNow().notNull(),
  key: text("key").notNull().unique(), kind: text("kind").notNull(), memo: text("memo").notNull(),
  sourceType: text("source_type").notNull(), sourceId: integer("source_id").notNull(),
  origin: text("origin", { enum: ["DEMO", "SANDBOX", "LIVE"] }).notNull(),
  orderId: integer("order_id").references(() => orders.id), paymentId: integer("payment_id").references(() => payments.id),
  occurredAt: time("occurred_at").notNull(), actor: text("actor").notNull(), correlationId: text("correlation_id"),
  currency: text("currency").notNull().default("IDR"), originalAmount: money("original_amount").notNull(), rate: money("rate"),
  reversalOf: integer("reversal_of").unique(),
}, t => [
  foreignKey({ name: "shop_journal_reversal_fk", columns: [t.reversalOf], foreignColumns: [t.id] }),
  index("shop_journal_period").on(t.origin, t.occurredAt), index("shop_journal_source").on(t.sourceType, t.sourceId),
  index("shop_journal_payment").on(t.paymentId),
]);
export const journalLines = pgTable("shop_journal_lines", {
  id: serial("id").primaryKey(), journalId: integer("journal_id").notNull().references(() => journals.id),
  account: text("account").notNull().references(() => ledgerAccounts.code),
  debit: idr("debit").notNull().default("0"), credit: idr("credit").notNull().default("0"),
  providerId: integer("provider_id").references(() => providers.id), usdt: money("usdt").notNull().default("0"),
  orderItemId: integer("order_item_id").references(() => orderItems.id), category: text("category"),
}, t => [index("shop_line_journal").on(t.journalId), index("shop_line_account").on(t.account, t.journalId),
  check("shop_line_side", sql`${t.debit} >= 0 AND ${t.credit} >= 0 AND (${t.debit} = 0) <> (${t.credit} = 0)`)]);

export const settlementStatus = pgEnum("shop_settlement_status", ["PENDING", "PARTIALLY_SETTLED", "SETTLED", "RECONCILED", "DISPUTED"]);
export const settlements = pgTable("shop_settlements", {
  ...base(), paymentGatewayId: integer("payment_gateway_id").notNull().references(() => gateways.id),
  reference: text("reference").notNull(), status: settlementStatus("status").notNull().default("PENDING"),
  expected: idr("expected").notNull(), received: idr("received").notNull().default("0"), adjustment: idr("adjustment").notNull().default("0"),
  dueAt: time("due_at"), settledAt: time("settled_at"), note: text("note"), actor: text("actor").notNull().references(() => user.id),
}, t => [unique("shop_settlement_ref").on(t.paymentGatewayId, t.reference), index("shop_settlement_state").on(t.status, t.dueAt)]);
export const settlementItems = pgTable("shop_settlement_items", {
  ...base(), settlementId: integer("settlement_id").notNull().references(() => settlements.id),
  // Pembayaran bernilai positif, refund yang dipotong gateway bernilai negatif. Masing-masing hanya masuk satu batch.
  paymentId: integer("payment_id").unique().references(() => payments.id),
  refundId: integer("refund_id").unique().references(() => refunds.id), amount: idr("amount").notNull(),
}, t => [index("shop_settlement_lines").on(t.settlementId),
  check("shop_settlement_source", sql`(${t.paymentId} IS NULL) <> (${t.refundId} IS NULL)`)]);
export const settlementReceipts = pgTable("shop_settlement_receipts", {
  ...base(), settlementId: integer("settlement_id").notNull().references(() => settlements.id),
  kind: text("kind", { enum: ["RECEIPT", "ADJUSTMENT"] }).notNull(), amount: idr("amount").notNull(),
  receivedAt: time("received_at").notNull(), reference: text("reference").notNull(), note: text("note"),
  idempotencyKey: text("idempotency_key").notNull().unique(), actor: text("actor").notNull().references(() => user.id),
}, t => [index("shop_settlement_cash").on(t.settlementId), check("shop_receipt_amount", sql`${t.amount} <> 0`)]);

export const supplierBalances = pgTable("shop_supplier_balances", {
  ...base(), providerId: integer("provider_id").notNull().references(() => providers.id),
  actual: money("actual"), book: money("book").notNull(), difference: numeric("difference", { precision: 30, scale: 10 }),
  pendingUsdt: money("pending_usdt").notNull().default("0"), rate: money("rate"), errorCode: text("error_code"),
  checkedAt: time("checked_at").defaultNow().notNull(),
  resolution: text("resolution", { enum: ["MATCHED", "OPEN", "ADJUSTED", "EXPLAINED", "SUPERSEDED", "FAILED"] }).notNull(),
  resolvedBy: text("resolved_by").references(() => user.id), resolvedAt: time("resolved_at"), note: text("note"),
  entryId: integer("entry_id").references(() => financeEntries.id),
}, t => [index("shop_balance_history").on(t.providerId, t.id)]);

export const recurringExpenses = pgTable("shop_recurring_expenses", {
  ...base(), category: text("category").notNull(), amount: idr("amount").notNull(), note: text("note").notNull(),
  every: text("every", { enum: ["WEEKLY", "MONTHLY", "YEARLY"] }).notNull(), startsOn: text("starts_on").notNull(),
  occurrence: integer("occurrence").notNull().default(0), nextOn: text("next_on").notNull(), endsOn: text("ends_on"),
  isActive: boolean("is_active").notNull().default(true), actor: text("actor").notNull().references(() => user.id),
}, t => [index("shop_recurring_due").on(t.isActive, t.nextOn), check("shop_recurring_amount", sql`${t.amount} > 0`)]);

export const shopAlerts = pgTable("shop_alerts", {
  ...base(), key: text("key").notNull(), kind: text("kind").notNull(), severity: text("severity", { enum: ["INFO", "WARNING", "CRITICAL"] }).notNull(),
  message: text("message").notNull(), details: jsonb("details").$type<Record<string, string | number | null>>(),
  lastSeenAt: time("last_seen_at").defaultNow().notNull(), acknowledgedBy: text("acknowledged_by").references(() => user.id),
  resolvedAt: time("resolved_at"),
}, t => [uniqueIndex("shop_alert_open").on(t.key).where(sql`${t.resolvedAt} IS NULL`), index("shop_alert_recent").on(t.resolvedAt, t.id)]);

export const heartbeats = pgTable("shop_heartbeats", {
  name: text("name").primaryKey(), at: time("at").notNull(), detail: jsonb("detail").$type<Record<string, unknown>>(),
});

/**
 * Satu percakapan per akun, atau per token tamu. Token hanya disimpan sebagai hash dan tetap tercatat setelah ditautkan,
 * supaya token bekas tidak bisa membuka percakapan akun atau memulai percakapan baru.
 */
export const chats = pgTable("shop_chats", {
  ...base(), userId: text("user_id").unique().references(() => user.id, { onDelete: "cascade" }),
  guestHash: text("guest_hash").unique(), mergedInto: integer("merged_into").references((): AnyPgColumn => chats.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["OPEN", "RESOLVED"] }).notNull().default("OPEN"),
  lastMessageAt: time("last_message_at").defaultNow().notNull(),
}, t => [index("shop_chat_recent").on(t.status, t.lastMessageAt), check("shop_chat_owner", sql`${t.userId} IS NOT NULL OR ${t.guestHash} IS NOT NULL`)]);
export const chatMessages = pgTable("shop_chat_messages", {
  id: serial("id").primaryKey(), chatId: integer("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  author: text("author", { enum: ["BUYER", "STAFF"] }).notNull(), staffId: text("staff_id").references(() => user.id, { onDelete: "set null" }),
  // Dibuat di browser. Pengiriman ulang dengan ID yang sama tidak menambah pesan.
  clientId: text("client_id").notNull(), body: text("body").notNull(),
  createdAt: time("created_at").default(sql`clock_timestamp()`).notNull(), readAt: time("read_at"),
}, t => [unique("shop_chat_once").on(t.chatId, t.author, t.clientId), index("shop_chat_thread").on(t.chatId, t.createdAt, t.id),
  index("shop_chat_unread").on(t.chatId, t.author).where(sql`${t.readAt} IS NULL`)]);

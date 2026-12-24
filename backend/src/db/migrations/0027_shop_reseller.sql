CREATE TYPE "public"."shop_delivery_type" AS ENUM('INSTANT', 'EMAIL', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."shop_fulfillment_status" AS ENUM('WAITING', 'READY', 'CLAIMED', 'POLLING', 'DELIVERED', 'REVIEW');--> statement-breakpoint
CREATE TYPE "public"."shop_order_status" AS ENUM('UNPAID', 'PROCESSING', 'COMPLETED', 'REVIEW', 'EXPIRED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."shop_payment_status" AS ENUM('UNPAID', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."shop_pricing_type" AS ENUM('FIXED', 'PERCENTAGE', 'NOMINAL');--> statement-breakpoint
CREATE TYPE "public"."shop_sync_status" AS ENUM('RUNNING', 'SUCCESS', 'FAILED');--> statement-breakpoint
CREATE TABLE "shop_order_deliveries" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_order_id" integer NOT NULL,
	"unit_index" integer NOT NULL,
	"delivery_type" "shop_delivery_type" NOT NULL,
	"payload_encrypted" text NOT NULL,
	"status" "shop_fulfillment_status" NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "shop_order_deliveries_provider_order_id_unit_index_unique" UNIQUE("provider_order_id","unit_index"),
	CONSTRAINT "shop_unit_index" CHECK ("shop_order_deliveries"."unit_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop_exchange_rates" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"base_currency" text NOT NULL,
	"target_currency" text NOT NULL,
	"rate" numeric(30, 10) NOT NULL,
	"source" text NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	CONSTRAINT "shop_rate_pair_time" UNIQUE("base_currency","target_currency","effective_at"),
	CONSTRAINT "shop_rate_positive" CHECK ("shop_exchange_rates"."rate" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop_order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" integer NOT NULL,
	"product_variant_id" integer NOT NULL,
	"product_name" text NOT NULL,
	"variant_name" text NOT NULL,
	"sku" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(24, 0) NOT NULL,
	"subtotal" numeric(24, 0) NOT NULL,
	"estimated_cost" numeric(24, 0) NOT NULL,
	"actual_cost" numeric(24, 0),
	"profit" numeric(24, 0),
	"status" "shop_fulfillment_status" DEFAULT 'WAITING' NOT NULL,
	CONSTRAINT "shop_item_identity" UNIQUE("id","product_variant_id","quantity"),
	CONSTRAINT "shop_line_total" CHECK ("shop_order_items"."quantity" > 0 AND "shop_order_items"."unit_price" > 0 AND "shop_order_items"."subtotal" = "shop_order_items"."quantity" * "shop_order_items"."unit_price")
);
--> statement-breakpoint
CREATE TABLE "shop_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invoice_number" text NOT NULL,
	"checkout_key" varchar(100) NOT NULL,
	"customer_id" text,
	"customer_email" text NOT NULL,
	"subtotal" numeric(24, 0) NOT NULL,
	"discount" numeric(24, 0) DEFAULT '0' NOT NULL,
	"payment_fee" numeric(24, 0) DEFAULT '0' NOT NULL,
	"grand_total" numeric(24, 0) NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"status" "shop_order_status" DEFAULT 'UNPAID' NOT NULL,
	"payment_status" "shop_payment_status" DEFAULT 'UNPAID' NOT NULL,
	"paid_at" timestamp with time zone,
	"expired_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "shop_orders_invoice_number_unique" UNIQUE("invoice_number"),
	CONSTRAINT "shop_orders_checkout_key_unique" UNIQUE("checkout_key"),
	CONSTRAINT "shop_total" CHECK ("shop_orders"."grand_total" = "shop_orders"."subtotal" - "shop_orders"."discount" AND "shop_orders"."grand_total" > 0
    AND "shop_orders"."discount" >= 0 AND "shop_orders"."payment_fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" integer NOT NULL,
	"payment_gateway" text NOT NULL,
	"external_payment_id" text,
	"payment_method" text,
	"amount" numeric(24, 0) NOT NULL,
	"fee" numeric(24, 0) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"status" "shop_payment_status" DEFAULT 'UNPAID' NOT NULL,
	"paid_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	CONSTRAINT "shop_payments_payment_gateway_external_payment_id_unique" UNIQUE("payment_gateway","external_payment_id"),
	CONSTRAINT "shop_payment_amount" CHECK ("shop_payments"."amount" > 0 and "shop_payments"."fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop_product_providers" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"product_variant_id" integer NOT NULL,
	"provider_product_id" integer NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	CONSTRAINT "shop_variant_supply" UNIQUE("product_variant_id","provider_product_id"),
	CONSTRAINT "shop_source_identity" UNIQUE("id","product_variant_id","provider_product_id")
);
--> statement-breakpoint
CREATE TABLE "shop_provider_budget" (
	"scope" text PRIMARY KEY NOT NULL,
	"hits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"blocked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shop_provider_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_item_id" integer NOT NULL,
	"product_provider_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"product_variant_id" integer NOT NULL,
	"provider_product_id" integer NOT NULL,
	"external_product_id" text NOT NULL,
	"external_order_id" text,
	"idempotency_key" varchar(100) NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cost" numeric(30, 10) NOT NULL,
	"delivery_type" "shop_delivery_type" NOT NULL,
	"activation_emails_encrypted" text,
	"amount" numeric(30, 10),
	"currency" text NOT NULL,
	"exchange_rate" numeric(30, 10) NOT NULL,
	"amount_idr" numeric(24, 0),
	"membership_discount" numeric(30, 10),
	"bulk_discount" numeric(30, 10),
	"discount_amount" numeric(30, 10),
	"status" "shop_fulfillment_status" DEFAULT 'WAITING' NOT NULL,
	"external_status" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_retry_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"claim_token" text,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "shop_provider_orders_order_item_id_unique" UNIQUE("order_item_id"),
	CONSTRAINT "shop_provider_orders_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "shop_provider_orders_provider_id_external_order_id_unique" UNIQUE("provider_id","external_order_id"),
	CONSTRAINT "shop_snapshot_cost" CHECK ("shop_provider_orders"."unit_cost" >= 0 AND "shop_provider_orders"."exchange_rate" > 0 AND "shop_provider_orders"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop_provider_products" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"provider_id" integer NOT NULL,
	"external_product_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"image_url" text,
	"price" numeric(30, 10) NOT NULL,
	"public_price" numeric(30, 10),
	"currency" text NOT NULL,
	"stock" integer,
	"in_stock" boolean NOT NULL,
	"sold" integer,
	"delivery_type" "shop_delivery_type" NOT NULL,
	"external_delivery" text NOT NULL,
	"requires_email_activation" boolean NOT NULL,
	"last_sync_at" timestamp with time zone NOT NULL,
	CONSTRAINT "shop_provider_products_provider_id_external_product_id_unique" UNIQUE("provider_id","external_product_id"),
	CONSTRAINT "shop_provider_products_id_provider_id_unique" UNIQUE("id","provider_id"),
	CONSTRAINT "shop_valid_stock" CHECK ("shop_provider_products"."stock" >= 0 and "shop_provider_products"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop_providers" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"base_url" text NOT NULL,
	"credential_reference" text,
	"currency" text NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"last_sync_at" timestamp with time zone,
	CONSTRAINT "shop_providers_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "shop_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"image" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shop_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "shop_products" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"category_id" integer NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"short_description" text,
	"thumbnail" text,
	"terms_and_conditions" text,
	"is_featured" boolean DEFAULT false NOT NULL,
	CONSTRAINT "shop_products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "shop_order_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" integer NOT NULL,
	"previous_status" "shop_order_status",
	"current_status" "shop_order_status" NOT NULL,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "shop_provider_sync_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_id" integer NOT NULL,
	"sync_type" text DEFAULT 'FULL' NOT NULL,
	"status" "shop_sync_status" NOT NULL,
	"total_products" integer DEFAULT 0 NOT NULL,
	"created_products" integer DEFAULT 0 NOT NULL,
	"updated_products" integer DEFAULT 0 NOT NULL,
	"failed_products" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shop_product_variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"product_id" integer NOT NULL,
	"name" text NOT NULL,
	"sku" text NOT NULL,
	"description" text,
	"selling_price" numeric(24, 0),
	"original_price" numeric(24, 0),
	"pricing_type" "shop_pricing_type" NOT NULL,
	"markup_value" numeric(30, 10) DEFAULT '0' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shop_product_variants_sku_unique" UNIQUE("sku"),
	CONSTRAINT "shop_variant_price" CHECK ("shop_product_variants"."markup_value" >= 0 AND
    ("shop_product_variants"."pricing_type" <> 'FIXED' OR ("shop_product_variants"."selling_price" IS NOT NULL AND "shop_product_variants"."selling_price" > 0)))
);
--> statement-breakpoint
ALTER TABLE "shop_order_deliveries" ADD CONSTRAINT "shop_delivery_order_fk" FOREIGN KEY ("provider_order_id") REFERENCES "public"."shop_provider_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_order_items" ADD CONSTRAINT "shop_order_items_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_order_items" ADD CONSTRAINT "shop_order_items_product_variant_id_shop_product_variants_id_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."shop_product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_customer_id_user_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payments_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_product_providers" ADD CONSTRAINT "shop_link_variant_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."shop_product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_product_providers" ADD CONSTRAINT "shop_link_supply_fk" FOREIGN KEY ("provider_product_id") REFERENCES "public"."shop_provider_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD CONSTRAINT "shop_provider_orders_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD CONSTRAINT "shop_item_fk" FOREIGN KEY ("order_item_id","product_variant_id","quantity") REFERENCES "public"."shop_order_items"("id","product_variant_id","quantity") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD CONSTRAINT "shop_source_fk" FOREIGN KEY ("product_provider_id","product_variant_id","provider_product_id") REFERENCES "public"."shop_product_providers"("id","product_variant_id","provider_product_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD CONSTRAINT "shop_origin_fk" FOREIGN KEY ("provider_product_id","provider_id") REFERENCES "public"."shop_provider_products"("id","provider_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_products" ADD CONSTRAINT "shop_provider_products_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_products" ADD CONSTRAINT "shop_products_category_id_shop_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."shop_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_order_status_history" ADD CONSTRAINT "shop_order_status_history_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_provider_sync_logs" ADD CONSTRAINT "shop_provider_sync_logs_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD CONSTRAINT "shop_product_variants_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_items_order" ON "shop_order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "shop_items_variant" ON "shop_order_items" USING btree ("product_variant_id");--> statement-breakpoint
CREATE INDEX "shop_owner_orders" ON "shop_orders" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "shop_expiry" ON "shop_orders" USING btree ("status","expired_at");--> statement-breakpoint
CREATE INDEX "shop_order_payments" ON "shop_payments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_one_paid" ON "shop_payments" USING btree ("order_id") WHERE "shop_payments"."status" = 'PAID';--> statement-breakpoint
CREATE INDEX "shop_source_product" ON "shop_product_providers" USING btree ("provider_product_id");--> statement-breakpoint
CREATE INDEX "shop_queue" ON "shop_provider_orders" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE INDEX "shop_source_orders" ON "shop_provider_orders" USING btree ("product_provider_id");--> statement-breakpoint
CREATE INDEX "shop_supplier_available" ON "shop_provider_products" USING btree ("provider_id","is_active","in_stock");--> statement-breakpoint
CREATE INDEX "shop_category_active" ON "shop_products" USING btree ("category_id","is_active");--> statement-breakpoint
CREATE INDEX "shop_history_order" ON "shop_order_status_history" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "shop_sync_history" ON "shop_provider_sync_logs" USING btree ("provider_id","started_at");--> statement-breakpoint
CREATE INDEX "shop_variant_list" ON "shop_product_variants" USING btree ("product_id","is_active","sort_order");
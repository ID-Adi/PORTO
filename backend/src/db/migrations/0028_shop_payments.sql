CREATE TYPE "public"."shop_refund_status" AS ENUM('REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED');--> statement-breakpoint
ALTER TYPE "public"."shop_order_status" ADD VALUE 'WAITING_PAYMENT' BEFORE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."shop_order_status" ADD VALUE 'PARTIALLY_COMPLETED' BEFORE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."shop_order_status" ADD VALUE 'FAILED' BEFORE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."shop_order_status" ADD VALUE 'MANUAL_REVIEW' BEFORE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."shop_order_status" ADD VALUE 'REFUNDED' BEFORE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."shop_payment_status" ADD VALUE 'CREATED' BEFORE 'PAID';--> statement-breakpoint
ALTER TYPE "public"."shop_payment_status" ADD VALUE 'PENDING' BEFORE 'PAID';--> statement-breakpoint
ALTER TYPE "public"."shop_payment_status" ADD VALUE 'CANCELLED' BEFORE 'PAID';--> statement-breakpoint
ALTER TYPE "public"."shop_payment_status" ADD VALUE 'PARTIALLY_REFUNDED' BEFORE 'PAID';--> statement-breakpoint
CREATE TABLE "shop_financial_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"details" jsonb
);
--> statement-breakpoint
CREATE TABLE "shop_payment_gateways" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"is_sandbox" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"credential_reference" text,
	CONSTRAINT "shop_payment_gateways_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "shop_payment_methods" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_gateway_id" integer NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"logo" text,
	"category" text NOT NULL,
	"fee_type" text NOT NULL,
	"fee_flat" numeric(24, 0) DEFAULT '0' NOT NULL,
	"fee_percentage" numeric(9, 6) DEFAULT '0' NOT NULL,
	"fee_bearer" text NOT NULL,
	"minimum_amount" numeric(24, 0) NOT NULL,
	"maximum_amount" numeric(24, 0) NOT NULL,
	"expiration_minutes" integer NOT NULL,
	"sort_order" integer NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	CONSTRAINT "shop_payment_methods_payment_gateway_id_code_unique" UNIQUE("payment_gateway_id","code"),
	CONSTRAINT "shop_method_bounds" CHECK ("shop_payment_methods"."minimum_amount" > 0 AND "shop_payment_methods"."maximum_amount" >= "shop_payment_methods"."minimum_amount"
    AND "shop_payment_methods"."fee_percentage" BETWEEN 0 AND 100 AND "shop_payment_methods"."fee_flat" >= 0 AND "shop_payment_methods"."expiration_minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop_mock_ledger" (
	"reference" text PRIMARY KEY NOT NULL,
	"external_id" text NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	"scenario" text,
	"paid_at" timestamp with time zone,
	"credits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "shop_mock_ledger_external_id_unique" UNIQUE("external_id")
);
--> statement-breakpoint
CREATE TABLE "shop_notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" integer NOT NULL,
	"kind" text NOT NULL,
	"dedup" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone DEFAULT now(),
	"sent_at" timestamp with time zone,
	"lease" text,
	CONSTRAINT "shop_notifications_dedup_unique" UNIQUE("dedup")
);
--> statement-breakpoint
CREATE TABLE "shop_payment_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" integer NOT NULL,
	"previous_status" "shop_payment_status",
	"current_status" "shop_payment_status" NOT NULL,
	"source" text NOT NULL,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "shop_refunds" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"external_refund_id" text,
	"idempotency_key" text NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	"reason" text NOT NULL,
	"status" "shop_refund_status" NOT NULL,
	"requested_by" text,
	"processed_by" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"retry_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shop_refunds_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "shop_refund_positive" CHECK ("shop_refunds"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop_payment_webhooks" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" integer,
	"payment_gateway_id" integer NOT NULL,
	"external_event_id" text,
	"deduplication_key" text NOT NULL,
	"event_type" text NOT NULL,
	"sanitized_payload" jsonb NOT NULL,
	"signature_valid" boolean NOT NULL,
	"processing_status" text NOT NULL,
	"processing_attempts" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"retry_at" timestamp with time zone,
	CONSTRAINT "shop_payment_webhooks_deduplication_key_unique" UNIQUE("deduplication_key"),
	CONSTRAINT "shop_payment_webhooks_payment_gateway_id_external_event_id_unique" UNIQUE("payment_gateway_id","external_event_id")
);
--> statement-breakpoint
ALTER TABLE "shop_orders" DROP CONSTRAINT "shop_total";--> statement-breakpoint
DROP INDEX "shop_one_paid";--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "customer_fee" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "voucher_code" text;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "checkout_hash" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "payment_gateway_id" integer;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "payment_method_id" integer;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "merchant_reference" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "accepted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "review_reason" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "fee_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "customer_fee" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "merchant_fee" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "total_amount" numeric(24, 0);--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "net_amount" numeric(24, 0);--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "external_status" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "payment_url" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "qr_code" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "virtual_account_number" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "payment_instructions" text;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD COLUMN "next_check_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_payment_methods" ADD CONSTRAINT "shop_payment_methods_payment_gateway_id_shop_payment_gateways_id_fk" FOREIGN KEY ("payment_gateway_id") REFERENCES "public"."shop_payment_gateways"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_notifications" ADD CONSTRAINT "shop_notifications_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_payment_history" ADD CONSTRAINT "shop_payment_history_payment_id_shop_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."shop_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD CONSTRAINT "shop_refunds_payment_id_shop_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."shop_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD CONSTRAINT "shop_refunds_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD CONSTRAINT "shop_refunds_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD CONSTRAINT "shop_refunds_processed_by_user_id_fk" FOREIGN KEY ("processed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_payment_webhooks" ADD CONSTRAINT "shop_payment_webhooks_payment_id_shop_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."shop_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_payment_webhooks" ADD CONSTRAINT "shop_payment_webhooks_payment_gateway_id_shop_payment_gateways_id_fk" FOREIGN KEY ("payment_gateway_id") REFERENCES "public"."shop_payment_gateways"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_notice_due" ON "shop_notifications" USING btree ("retry_at");--> statement-breakpoint
CREATE INDEX "shop_payment_transitions" ON "shop_payment_history" USING btree ("payment_id","id");--> statement-breakpoint
CREATE INDEX "shop_refund_payment" ON "shop_refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "shop_refund_due" ON "shop_refunds" USING btree ("retry_at");--> statement-breakpoint
CREATE INDEX "shop_event_retry" ON "shop_payment_webhooks" USING btree ("retry_at");--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payments_payment_gateway_id_shop_payment_gateways_id_fk" FOREIGN KEY ("payment_gateway_id") REFERENCES "public"."shop_payment_gateways"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payments_payment_method_id_shop_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."shop_payment_methods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE shop_payments SET accepted = TRUE, total_amount = amount, merchant_fee = fee, net_amount = amount - fee WHERE status = 'PAID';--> statement-breakpoint
CREATE UNIQUE INDEX "shop_one_accepted" ON "shop_payments" USING btree ("order_id") WHERE "shop_payments"."accepted";--> statement-breakpoint
CREATE INDEX "shop_reconcile" ON "shop_payments" USING btree ("next_check_at");--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payments_merchant_reference_unique" UNIQUE("merchant_reference");--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payments_idempotency_key_unique" UNIQUE("idempotency_key");--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_order_balance" CHECK ("shop_orders"."grand_total" = "shop_orders"."subtotal" - "shop_orders"."discount" + "shop_orders"."customer_fee" AND "shop_orders"."grand_total" > 0
    AND "shop_orders"."discount" >= 0 AND "shop_orders"."payment_fee" >= 0);--> statement-breakpoint
ALTER TABLE "shop_payments" ADD CONSTRAINT "shop_payment_balance" CHECK ("shop_payments"."merchant_reference" IS NULL OR
    ("shop_payments"."customer_fee" >= 0 AND "shop_payments"."merchant_fee" >= 0 AND "shop_payments"."fee" = "shop_payments"."customer_fee" + "shop_payments"."merchant_fee"
    AND "shop_payments"."total_amount" = "shop_payments"."amount" + "shop_payments"."customer_fee" AND "shop_payments"."net_amount" = "shop_payments"."amount" - "shop_payments"."merchant_fee"));
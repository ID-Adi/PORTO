CREATE TYPE "public"."shop_account_type" AS ENUM('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');--> statement-breakpoint
CREATE TYPE "public"."shop_settlement_status" AS ENUM('PENDING', 'PARTIALLY_SETTLED', 'SETTLED', 'RECONCILED', 'DISPUTED');--> statement-breakpoint
ALTER TYPE "public"."shop_fulfillment_status" ADD VALUE 'CANCELLED';--> statement-breakpoint
ALTER TYPE "public"."shop_pricing_type" ADD VALUE 'TARGET_MARGIN';--> statement-breakpoint
CREATE TABLE "shop_cart_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"product_variant_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"seen_price" numeric(24, 0),
	CONSTRAINT "shop_cart_line" UNIQUE("user_id","product_variant_id"),
	CONSTRAINT "shop_cart_quantity" CHECK ("shop_cart_items"."quantity" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "shop_heartbeats" (
	"name" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "shop_journal_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"journal_id" integer NOT NULL,
	"account" text NOT NULL,
	"debit" numeric(24, 0) DEFAULT '0' NOT NULL,
	"credit" numeric(24, 0) DEFAULT '0' NOT NULL,
	"provider_id" integer,
	"usdt" numeric(30, 10) DEFAULT '0' NOT NULL,
	"order_item_id" integer,
	"category" text,
	CONSTRAINT "shop_line_side" CHECK ("shop_journal_lines"."debit" >= 0 AND "shop_journal_lines"."credit" >= 0 AND ("shop_journal_lines"."debit" = 0) <> ("shop_journal_lines"."credit" = 0))
);
--> statement-breakpoint
CREATE TABLE "shop_journals" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"memo" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" integer NOT NULL,
	"origin" text NOT NULL,
	"order_id" integer,
	"payment_id" integer,
	"occurred_at" timestamp with time zone NOT NULL,
	"actor" text NOT NULL,
	"correlation_id" text,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"original_amount" numeric(30, 10) NOT NULL,
	"rate" numeric(30, 10),
	"reversal_of" integer,
	CONSTRAINT "shop_journals_key_unique" UNIQUE("key"),
	CONSTRAINT "shop_journals_reversal_of_unique" UNIQUE("reversal_of")
);
--> statement-breakpoint
CREATE TABLE "shop_ledger_accounts" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" "shop_account_type" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_price_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_product_id" integer NOT NULL,
	"sync_log_id" integer,
	"previous_price" numeric(30, 10),
	"price" numeric(30, 10) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_quotes" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"input_hash" text NOT NULL,
	"total_amount" numeric(24, 0) NOT NULL,
	"settings_version" integer NOT NULL,
	"detail" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shop_recurring_expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"category" text NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	"note" text NOT NULL,
	"every" text NOT NULL,
	"starts_on" text NOT NULL,
	"occurrence" integer DEFAULT 0 NOT NULL,
	"next_on" text NOT NULL,
	"ends_on" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"actor" text NOT NULL,
	CONSTRAINT "shop_recurring_amount" CHECK ("shop_recurring_expenses"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop_refund_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refund_id" integer NOT NULL,
	"order_item_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	CONSTRAINT "shop_refund_item" UNIQUE("refund_id","order_item_id"),
	CONSTRAINT "shop_refund_line" CHECK ("shop_refund_lines"."quantity" > 0 AND "shop_refund_lines"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop_settlement_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settlement_id" integer NOT NULL,
	"payment_id" integer,
	"refund_id" integer,
	"amount" numeric(24, 0) NOT NULL,
	CONSTRAINT "shop_settlement_items_payment_id_unique" UNIQUE("payment_id"),
	CONSTRAINT "shop_settlement_items_refund_id_unique" UNIQUE("refund_id"),
	CONSTRAINT "shop_settlement_source" CHECK (("shop_settlement_items"."payment_id" IS NULL) <> ("shop_settlement_items"."refund_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "shop_settlement_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settlement_id" integer NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"reference" text NOT NULL,
	"note" text,
	"idempotency_key" text NOT NULL,
	"actor" text NOT NULL,
	CONSTRAINT "shop_settlement_receipts_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "shop_receipt_amount" CHECK ("shop_settlement_receipts"."amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "shop_settlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_gateway_id" integer NOT NULL,
	"reference" text NOT NULL,
	"status" "shop_settlement_status" DEFAULT 'PENDING' NOT NULL,
	"expected" numeric(24, 0) NOT NULL,
	"received" numeric(24, 0) DEFAULT '0' NOT NULL,
	"adjustment" numeric(24, 0) DEFAULT '0' NOT NULL,
	"due_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"note" text,
	"actor" text NOT NULL,
	CONSTRAINT "shop_settlement_ref" UNIQUE("payment_gateway_id","reference")
);
--> statement-breakpoint
CREATE TABLE "shop_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"severity" text NOT NULL,
	"message" text NOT NULL,
	"details" jsonb,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_by" text,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shop_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" jsonb NOT NULL,
	"actor" text
);
--> statement-breakpoint
CREATE TABLE "shop_staff" (
	"user_id" text PRIMARY KEY NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"granted_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_supplier_balances" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_id" integer NOT NULL,
	"actual" numeric(30, 10),
	"book" numeric(30, 10) NOT NULL,
	"difference" numeric(30, 10),
	"pending_usdt" numeric(30, 10) DEFAULT '0' NOT NULL,
	"rate" numeric(30, 10),
	"error_code" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolution" text NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"note" text,
	"entry_id" integer
);
--> statement-breakpoint
CREATE TABLE "shop_wishlist_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "shop_wish_line" UNIQUE("user_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "shop_finance_entries" DROP CONSTRAINT "shop_entry_valid";--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD COLUMN "fee" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD COLUMN "proof_url" text;--> statement-breakpoint
ALTER TABLE "shop_order_items" ADD COLUMN "discount_share" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_order_items" ADD COLUMN "fee_share" numeric(24, 0) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_order_items" ADD COLUMN "pricing_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "origin" text DEFAULT 'DEMO' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "correlation_id" text;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "quote_id" text;--> statement-breakpoint
ALTER TABLE "shop_product_providers" ADD COLUMN "approved_cost" numeric(30, 10);--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD COLUMN "purchase_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_provider_orders" ADD COLUMN "payload_hash" text;--> statement-breakpoint
ALTER TABLE "shop_provider_products" ADD COLUMN "missing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_providers" ADD COLUMN "next_sync_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "shop_refunds" ADD COLUMN "review_reason" text;--> statement-breakpoint
ALTER TABLE "shop_categories" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "shop_categories" ADD COLUMN "minimum_margin" numeric(9, 4);--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "visibility" text DEFAULT 'PUBLIC' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "gallery" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "guide" text;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "seo_title" text;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "seo_description" text;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "minimum_margin" numeric(9, 4);--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "minimum_profit" numeric(24, 0);--> statement-breakpoint
ALTER TABLE "shop_order_status_history" ADD COLUMN "actor" text;--> statement-breakpoint
ALTER TABLE "shop_provider_sync_logs" ADD COLUMN "price_changes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_provider_sync_logs" ADD COLUMN "missing_products" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_provider_sync_logs" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "shop_provider_sync_logs" ADD COLUMN "trigger" text DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD COLUMN "duration" text;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD COLUMN "license" text;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD COLUMN "override_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD COLUMN "override_reason" text;--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD COLUMN "override_by" text;--> statement-breakpoint
ALTER TABLE "shop_cart_items" ADD CONSTRAINT "shop_cart_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_cart_items" ADD CONSTRAINT "shop_cart_items_product_variant_id_shop_product_variants_id_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."shop_product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journal_lines" ADD CONSTRAINT "shop_journal_lines_journal_id_shop_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."shop_journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journal_lines" ADD CONSTRAINT "shop_journal_lines_account_shop_ledger_accounts_code_fk" FOREIGN KEY ("account") REFERENCES "public"."shop_ledger_accounts"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journal_lines" ADD CONSTRAINT "shop_journal_lines_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journal_lines" ADD CONSTRAINT "shop_journal_lines_order_item_id_shop_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."shop_order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journals" ADD CONSTRAINT "shop_journals_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journals" ADD CONSTRAINT "shop_journals_payment_id_shop_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."shop_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_journals" ADD CONSTRAINT "shop_journal_reversal_fk" FOREIGN KEY ("reversal_of") REFERENCES "public"."shop_journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_price_history" ADD CONSTRAINT "shop_price_history_provider_product_id_shop_provider_products_id_fk" FOREIGN KEY ("provider_product_id") REFERENCES "public"."shop_provider_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_price_history" ADD CONSTRAINT "shop_price_history_sync_log_id_shop_provider_sync_logs_id_fk" FOREIGN KEY ("sync_log_id") REFERENCES "public"."shop_provider_sync_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_quotes" ADD CONSTRAINT "shop_quotes_customer_id_user_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_recurring_expenses" ADD CONSTRAINT "shop_recurring_expenses_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refund_lines" ADD CONSTRAINT "shop_refund_lines_refund_id_shop_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."shop_refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_refund_lines" ADD CONSTRAINT "shop_refund_lines_order_item_id_shop_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."shop_order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlement_items" ADD CONSTRAINT "shop_settlement_items_settlement_id_shop_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."shop_settlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlement_items" ADD CONSTRAINT "shop_settlement_items_payment_id_shop_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."shop_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlement_items" ADD CONSTRAINT "shop_settlement_items_refund_id_shop_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."shop_refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlement_receipts" ADD CONSTRAINT "shop_settlement_receipts_settlement_id_shop_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."shop_settlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlement_receipts" ADD CONSTRAINT "shop_settlement_receipts_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlements" ADD CONSTRAINT "shop_settlements_payment_gateway_id_shop_payment_gateways_id_fk" FOREIGN KEY ("payment_gateway_id") REFERENCES "public"."shop_payment_gateways"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settlements" ADD CONSTRAINT "shop_settlements_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_alerts" ADD CONSTRAINT "shop_alerts_acknowledged_by_user_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_staff" ADD CONSTRAINT "shop_staff_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_staff" ADD CONSTRAINT "shop_staff_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_supplier_balances" ADD CONSTRAINT "shop_supplier_balances_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_supplier_balances" ADD CONSTRAINT "shop_supplier_balances_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_supplier_balances" ADD CONSTRAINT "shop_supplier_balances_entry_id_shop_finance_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."shop_finance_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_wishlist_items" ADD CONSTRAINT "shop_wishlist_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_wishlist_items" ADD CONSTRAINT "shop_wishlist_items_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_line_journal" ON "shop_journal_lines" USING btree ("journal_id");--> statement-breakpoint
CREATE INDEX "shop_line_account" ON "shop_journal_lines" USING btree ("account","journal_id");--> statement-breakpoint
CREATE INDEX "shop_journal_period" ON "shop_journals" USING btree ("origin","occurred_at");--> statement-breakpoint
CREATE INDEX "shop_journal_source" ON "shop_journals" USING btree ("source_type","source_id");--> statement-breakpoint
CREATE INDEX "shop_journal_payment" ON "shop_journals" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "shop_price_changes" ON "shop_price_history" USING btree ("provider_product_id","id");--> statement-breakpoint
CREATE INDEX "shop_quote_owner" ON "shop_quotes" USING btree ("customer_id","expires_at");--> statement-breakpoint
CREATE INDEX "shop_recurring_due" ON "shop_recurring_expenses" USING btree ("is_active","next_on");--> statement-breakpoint
CREATE INDEX "shop_refund_units" ON "shop_refund_lines" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "shop_settlement_lines" ON "shop_settlement_items" USING btree ("settlement_id");--> statement-breakpoint
CREATE INDEX "shop_settlement_cash" ON "shop_settlement_receipts" USING btree ("settlement_id");--> statement-breakpoint
CREATE INDEX "shop_settlement_state" ON "shop_settlements" USING btree ("status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_alert_open" ON "shop_alerts" USING btree ("key") WHERE "shop_alerts"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "shop_alert_recent" ON "shop_alerts" USING btree ("resolved_at","id");--> statement-breakpoint
CREATE INDEX "shop_balance_history" ON "shop_supplier_balances" USING btree ("provider_id","id");--> statement-breakpoint
ALTER TABLE "shop_product_variants" ADD CONSTRAINT "shop_product_variants_override_by_user_id_fk" FOREIGN KEY ("override_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_quote_id_unique" UNIQUE("quote_id");--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD CONSTRAINT "shop_entry_valid" CHECK ("shop_finance_entries"."amount" > 0 AND (("shop_finance_entries"."kind" = 'EXPENSE' AND "shop_finance_entries"."usdt" = 0 AND "shop_finance_entries"."provider_id" IS NULL)
    OR ("shop_finance_entries"."kind" <> 'EXPENSE' AND "shop_finance_entries"."usdt" > 0 AND "shop_finance_entries"."provider_id" IS NOT NULL)));--> statement-breakpoint
INSERT INTO "shop_ledger_accounts" ("code", "name", "type") VALUES
  ('1100', 'Bank dan kas', 'ASSET'), ('1200', 'Piutang gateway', 'ASSET'), ('1300', 'Saldo supplier', 'ASSET'),
  ('1310', 'Pembelian dalam proses', 'ASSET'), ('2100', 'Kewajiban pelanggan', 'LIABILITY'),
  ('2150', 'Titipan biaya pelanggan', 'LIABILITY'), ('2200', 'Utang refund', 'LIABILITY'),
  ('3100', 'Penyesuaian saldo', 'EQUITY'), ('4100', 'Penjualan', 'INCOME'), ('4150', 'Diskon penjualan', 'INCOME'),
  ('4200', 'Retur penjualan', 'INCOME'), ('5100', 'HPP', 'EXPENSE'), ('6100', 'Beban gateway', 'EXPENSE'),
  ('6200', 'Beban operasional', 'EXPENSE'), ('7100', 'Selisih saldo supplier', 'EXPENSE'), ('7200', 'Selisih settlement', 'EXPENSE')
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "shop_products" SET "published_at" = "created_at" WHERE "is_active" AND "published_at" IS NULL;--> statement-breakpoint
CREATE FUNCTION shop_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target integer; total_debit numeric; total_credit numeric;
BEGIN
  IF TG_TABLE_NAME = 'shop_journals' THEN target := NEW.id; ELSE target := NEW.journal_id; END IF;
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO total_debit, total_credit
    FROM shop_journal_lines WHERE journal_id = target;
  IF total_debit <> total_credit OR total_debit = 0 THEN
    RAISE EXCEPTION 'SHOP_JOURNAL_UNBALANCED' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE FUNCTION shop_journal_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SHOP_JOURNAL_IMMUTABLE' USING ERRCODE = 'restrict_violation';
END $$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER shop_journal_header_balanced AFTER INSERT ON "shop_journals"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shop_journal_balanced();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER shop_journal_lines_balanced AFTER INSERT ON "shop_journal_lines"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shop_journal_balanced();--> statement-breakpoint
CREATE TRIGGER shop_journal_header_immutable BEFORE UPDATE OR DELETE ON "shop_journals"
  FOR EACH ROW EXECUTE FUNCTION shop_journal_immutable();--> statement-breakpoint
CREATE TRIGGER shop_journal_lines_immutable BEFORE UPDATE OR DELETE ON "shop_journal_lines"
  FOR EACH ROW EXECUTE FUNCTION shop_journal_immutable();

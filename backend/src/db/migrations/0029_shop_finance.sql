CREATE TABLE "shop_finance_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"category" text NOT NULL,
	"note" text NOT NULL,
	"amount" numeric(24, 0) NOT NULL,
	"usdt" numeric(30, 10) DEFAULT '0' NOT NULL,
	"provider_id" integer,
	"occurred_at" timestamp with time zone NOT NULL,
	"actor" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"reversal_of" integer,
	CONSTRAINT "shop_finance_entries_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "shop_finance_entries_reversal_of_unique" UNIQUE("reversal_of"),
	CONSTRAINT "shop_entry_valid" CHECK ("shop_finance_entries"."amount" > 0 AND (("shop_finance_entries"."kind" = 'EXPENSE' AND "shop_finance_entries"."usdt" = 0 AND "shop_finance_entries"."provider_id" IS NULL)
    OR ("shop_finance_entries"."kind" = 'TOPUP' AND "shop_finance_entries"."usdt" > 0 AND "shop_finance_entries"."provider_id" IS NOT NULL)))
);
--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD CONSTRAINT "shop_finance_entries_provider_id_shop_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."shop_providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD CONSTRAINT "shop_finance_entries_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_finance_entries" ADD CONSTRAINT "shop_finance_original" FOREIGN KEY ("reversal_of") REFERENCES "public"."shop_finance_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_finance_period" ON "shop_finance_entries" USING btree ("occurred_at","id");
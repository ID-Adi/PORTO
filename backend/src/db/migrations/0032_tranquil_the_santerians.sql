CREATE TABLE "shop_delivery_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_order_id" integer NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"content_encrypted" "bytea" NOT NULL,
	CONSTRAINT "shop_delivery_file_position" UNIQUE("provider_order_id","position"),
	CONSTRAINT "shop_delivery_file_size" CHECK ("shop_delivery_files"."size" > 0)
);
--> statement-breakpoint
ALTER TABLE "shop_delivery_files" ADD CONSTRAINT "shop_delivery_file_order_fk" FOREIGN KEY ("provider_order_id") REFERENCES "public"."shop_provider_orders"("id") ON DELETE no action ON UPDATE no action;
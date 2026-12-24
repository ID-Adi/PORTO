CREATE TABLE "shop_chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"chat_id" integer NOT NULL,
	"author" text NOT NULL,
	"staff_id" text,
	"client_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "shop_chat_once" UNIQUE("chat_id","author","client_id")
);
--> statement-breakpoint
CREATE TABLE "shop_chats" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text,
	"guest_hash" text,
	"merged_into" integer,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_chats_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "shop_chats_guest_hash_unique" UNIQUE("guest_hash"),
	CONSTRAINT "shop_chat_owner" CHECK ("shop_chats"."user_id" IS NOT NULL OR "shop_chats"."guest_hash" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "shop_chat_messages" ADD CONSTRAINT "shop_chat_messages_chat_id_shop_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."shop_chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_chat_messages" ADD CONSTRAINT "shop_chat_messages_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_chats" ADD CONSTRAINT "shop_chats_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_chats" ADD CONSTRAINT "shop_chats_merged_into_shop_chats_id_fk" FOREIGN KEY ("merged_into") REFERENCES "public"."shop_chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_chat_thread" ON "shop_chat_messages" USING btree ("chat_id","created_at","id");--> statement-breakpoint
CREATE INDEX "shop_chat_unread" ON "shop_chat_messages" USING btree ("chat_id","author") WHERE "shop_chat_messages"."read_at" IS NULL;--> statement-breakpoint
CREATE INDEX "shop_chat_recent" ON "shop_chats" USING btree ("status","last_message_at");
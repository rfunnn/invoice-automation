CREATE TABLE "quotations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer NOT NULL,
	"token" text NOT NULL,
	"issued_on" date NOT NULL,
	"valid_until" date NOT NULL,
	"details" jsonb NOT NULL,
	"quote" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"booking_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotations_number_unique" UNIQUE("number"),
	CONSTRAINT "quotations_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "next_quote_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quotations_issued_idx" ON "quotations" USING btree ("issued_on");
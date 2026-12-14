CREATE TYPE "public"."booking_status" AS ENUM('enquiry', 'approved', 'receipt_uploaded', 'confirmed', 'completed', 'expired', 'cancelled');--> statement-breakpoint
CREATE TABLE "app_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"next_invoice_no" integer NOT NULL,
	"last_digest_on" date
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"status" "booking_status" DEFAULT 'enquiry' NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"category" text NOT NULL,
	"venue" text NOT NULL,
	"state" text NOT NULL,
	"event_date" date NOT NULL,
	"start_min" integer NOT NULL,
	"end_min" integer,
	"setting" text NOT NULL,
	"package_id" integer,
	"set_id" integer,
	"price_sen" integer DEFAULT 0 NOT NULL,
	"extra_hours" integer DEFAULT 0 NOT NULL,
	"addons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"discount_sen" integer DEFAULT 0 NOT NULL,
	"discount_note" text DEFAULT '' NOT NULL,
	"transport_sen" integer DEFAULT 0 NOT NULL,
	"distance_km" integer,
	"deposit_sen" integer DEFAULT 0 NOT NULL,
	"backdrop" text DEFAULT '' NOT NULL,
	"template" text DEFAULT '' NOT NULL,
	"guestbook_design" text DEFAULT '' NOT NULL,
	"guestbook_ordered" boolean DEFAULT false NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"hold_expires_at" timestamp with time zone,
	"tnc_agreed_at" timestamp with time zone,
	"tnc_text" text,
	"calendar_synced_at" timestamp with time zone,
	"sheet_synced_at" timestamp with time zone,
	"sync_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "booth_sets" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "booth_sets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer NOT NULL,
	"token" text NOT NULL,
	"booking_id" uuid NOT NULL,
	"issued_on" date NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "invoices_number_unique" UNIQUE("number"),
	CONSTRAINT "invoices_token_unique" UNIQUE("token"),
	CONSTRAINT "invoices_booking_id_unique" UNIQUE("booking_id")
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "packages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"hours" integer NOT NULL,
	"price_sen" integer NOT NULL,
	"inclusions" text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_sen" integer NOT NULL,
	"receipt_file" text,
	"receipt_mime" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_set_id_booth_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."booth_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_date_idx" ON "bookings" USING btree ("event_date");--> statement-breakpoint
CREATE INDEX "bookings_status_idx" ON "bookings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "payments_booking_idx" ON "payments" USING btree ("booking_id");
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- Last line of defence: the database itself refuses two overlapping events on one photobooth set.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
  "set_id" WITH =, "event_date" WITH =, int4range("start_min", "end_min") WITH &&
) WHERE ("status" IN ('approved', 'receipt_uploaded', 'confirmed', 'completed'));
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_held_complete" CHECK (
  "status" IN ('enquiry', 'expired', 'cancelled') OR ("set_id" IS NOT NULL AND "end_min" IS NOT NULL AND "package_id" IS NOT NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_verified" ON "payments" ("booking_id", "kind") WHERE "verified_at" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "booth_sets" ("name") VALUES ('Set A'), ('Set B');
--> statement-breakpoint
INSERT INTO "packages" ("name", "hours", "price_sen", "inclusions")
SELECT p.name, p.hours, p.price, ARRAY['Unlimited Prints size 2R (2”X6”)', 'Tension fabric backdrop', '20+ funky props', 'FREE softcopy (QR)',
  'FREE 4R print with frame for couple', 'FREE guestbook', 'Customized 1 photo template', 'EXCLUDE Transport charges']
FROM (VALUES (1, 'Seri', 2, 59900), (2, 'Impian', 3, 69900), (3, 'Mahligai', 4, 89900)) AS p(ord, name, hours, price) ORDER BY p.ord;
--> statement-breakpoint
-- The last invoice made by hand was INV-00113.
INSERT INTO "app_settings" ("id", "next_invoice_no") VALUES (1, 114);

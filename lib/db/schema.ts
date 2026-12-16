import { boolean, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { InvoiceSnapshot } from "../invoice";
import type { Addon } from "../domain";
import type { Details, Quote } from "../bookings";

export const statusEnum = pgEnum("booking_status", [
  "enquiry", "approved", "receipt_uploaded", "confirmed", "completed", "expired", "cancelled",
]);
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const packages = pgTable("packages", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  hours: integer().notNull(),
  priceSen: integer("price_sen").notNull(),
  inclusions: text().array().notNull(),
  active: boolean().notNull().default(true),
});

export const boothSets = pgTable("booth_sets", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  active: boolean().notNull().default(true),
});

/** Money is in sen. Times are minutes after midnight, Malaysia time. */
export const bookings = pgTable("bookings", {
  id: uuid().primaryKey().defaultRandom(),
  token: text().notNull().unique(),
  status: statusEnum().notNull().default("enquiry"),
  name: text().notNull(),
  phone: text().notNull(),
  category: text().notNull(),
  venue: text().notNull(),
  state: text().notNull(),
  eventDate: date("event_date", { mode: "string" }).notNull(),
  startMin: integer("start_min").notNull(),
  endMin: integer("end_min"),
  setting: text().notNull(),
  packageId: integer("package_id").references(() => packages.id),
  setId: integer("set_id").references(() => boothSets.id),
  priceSen: integer("price_sen").notNull().default(0),
  extraHours: integer("extra_hours").notNull().default(0),
  addons: jsonb().$type<Addon[]>().notNull().default([]),
  discountSen: integer("discount_sen").notNull().default(0),
  discountNote: text("discount_note").notNull().default(""),
  transportSen: integer("transport_sen").notNull().default(0),
  distanceKm: integer("distance_km"),
  depositSen: integer("deposit_sen").notNull().default(0),
  backdrop: text().notNull().default(""),
  template: text().notNull().default(""),
  guestbookDesign: text("guestbook_design").notNull().default(""),
  guestbookOrdered: boolean("guestbook_ordered").notNull().default(false),
  notes: text().notNull().default(""),
  holdExpiresAt: ts("hold_expires_at"),
  tncAgreedAt: ts("tnc_agreed_at"),
  tncText: text("tnc_text"),
  calendarSyncedAt: ts("calendar_synced_at"),
  sheetSyncedAt: ts("sheet_synced_at"),
  syncError: text("sync_error"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("bookings_date_idx").on(t.eventDate), index("bookings_status_idx").on(t.status)]);

export const payments = pgTable("payments", {
  id: uuid().primaryKey().defaultRandom(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id),
  kind: text({ enum: ["deposit", "balance"] }).notNull(),
  amountSen: integer("amount_sen").notNull(),
  receiptFile: text("receipt_file"),
  receiptMime: text("receipt_mime"),
  createdAt: ts("created_at").notNull().defaultNow(),
  verifiedAt: ts("verified_at"),
}, (t) => [index("payments_booking_idx").on(t.bookingId)]);

export const invoices = pgTable("invoices", {
  id: uuid().primaryKey().defaultRandom(),
  number: integer().notNull().unique(),
  token: text().notNull().unique(),
  bookingId: uuid("booking_id").notNull().unique().references(() => bookings.id),
  issuedOn: date("issued_on", { mode: "string" }).notNull(),
  snapshot: jsonb().$type<InvoiceSnapshot>().notNull(),
});

/**
 * A price offered before the client commits. It holds no date or set: only a booking does.
 * details and quote are what the form sent, so the quotation can become a booking later. snapshot is what the PDF prints.
 */
export const quotations = pgTable("quotations", {
  id: uuid().primaryKey().defaultRandom(),
  number: integer().notNull().unique(),
  token: text().notNull().unique(),
  issuedOn: date("issued_on", { mode: "string" }).notNull(),
  validUntil: date("valid_until", { mode: "string" }).notNull(),
  details: jsonb().$type<Details>().notNull(),
  quote: jsonb().$type<Quote>().notNull(),
  snapshot: jsonb().$type<InvoiceSnapshot>().notNull(),
  /** Set once the client accepts and the quotation becomes a booking. */
  bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("quotations_issued_idx").on(t.issuedOn)]);

/** Single row, id = 1. */
export const appSettings = pgTable("app_settings", {
  id: integer().primaryKey(),
  data: jsonb().notNull().default({}),
  nextInvoiceNo: integer("next_invoice_no").notNull(),
  nextQuoteNo: integer("next_quote_no").notNull().default(1),
  lastDigestOn: date("last_digest_on", { mode: "string" }),
});

export type Booking = typeof bookings.$inferSelect;
export type Package = typeof packages.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type Quotation = typeof quotations.$inferSelect;

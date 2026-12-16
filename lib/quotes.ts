import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "./db";
import { appSettings, quotations, type Quotation } from "./db/schema";
import { DEPOSIT_SEN, addDays, date, fill, money, quoteNo, time, today, totals, weekday } from "./domain";
import { UserError } from "./errors";
import { addonsFor, createBooking, endOf, getPackage, token, type Details, type Paid, type Quote } from "./bookings";
import { buildSnapshot } from "./invoice";
import { getSettings, type Settings } from "./settings";

/** Prices a quotation like a booking. keepSen keeps a price already offered for the same package. */
async function price(tx: Tx, d: Details, q: Quote, keep?: { packageId: number; priceSen: number }) {
  const s = await getSettings(tx), p = await getPackage(tx, q.packageId);
  const endMin = endOf(d.startMin, p, q);
  const priced = {
    ...d, endMin, priceSen: keep?.packageId === p.id ? keep.priceSen : p.priceSen, addons: addonsFor(q, s),
    discountSen: q.discountSen, discountNote: q.discountNote, transportSen: q.transportSen, depositSen: DEPOSIT_SEN,
  };
  if (totals(priced).due < 0) throw new UserError("The total is less than the deposit. Check the discount.");
  // A quotation holds no set, so none is kept. One is chosen when it becomes a booking.
  return { details: { ...d, endMin, packageId: p.id }, quote: { ...q, setId: null }, snapshot: buildSnapshot(priced, p, s), s };
}

/** formId is the new quotation's id, so sending the same form twice makes one quotation. */
export async function createQuotation(formId: string, d: Details, q: Quote) {
  return db().transaction(async (tx) => {
    // Locking the settings row first means a second copy of this form waits here, then finds the first one saved.
    await tx.select({ id: appSettings.id }).from(appSettings).where(eq(appSettings.id, 1)).for("update");
    const [old] = await tx.select().from(quotations).where(eq(quotations.id, formId));
    const reused = old && !(old.details.phone === d.phone && old.details.eventDate === d.eventDate);
    if (old && !reused) return old.id;
    const { details, quote, snapshot, s } = await price(tx, d, q);
    let number: number;
    do {
      const [r] = await tx.update(appSettings).set({ nextQuoteNo: sql`${appSettings.nextQuoteNo} + 1` })
        .where(eq(appSettings.id, 1)).returning({ next: appSettings.nextQuoteNo });
      number = r.next - 1;
    } while ((await tx.select({ id: quotations.id }).from(quotations).where(eq(quotations.number, number))).length);
    const issuedOn = today();
    // The browser's Back button can bring back a used form for a different client: that one gets a new id.
    const [row] = await tx.insert(quotations).values({
      ...(!reused && { id: formId }), number, token: token(), issuedOn, validUntil: addDays(issuedOn, s.quoteValidDays), details, quote, snapshot,
    }).returning({ id: quotations.id });
    return row.id;
  });
}

async function lockQuotation(tx: Tx, id: string) {
  const [qt] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
  if (!qt) throw new UserError("Quotation not found.");
  return qt;
}

/** Changes the client, event or price. The number and dates stay. */
export async function updateQuotation(id: string, d: Details, q: Quote) {
  await db().transaction(async (tx) => {
    const old = await lockQuotation(tx, id);
    if (old.bookingId) throw new UserError("This quotation is already a booking. Change the booking instead.");
    const { details, quote, snapshot } = await price(tx, d, q, { packageId: old.quote.packageId, priceSen: old.snapshot.priceSen });
    await tx.update(quotations).set({ details, quote, snapshot }).where(eq(quotations.id, id));
  });
}

/** Changes the number or dates printed on a quotation. A number can only belong to one quotation. */
export async function editQuotationMeta(id: string, number: number, issuedOn: string, validUntil: string) {
  if (validUntil < issuedOn) throw new UserError("Valid until can't be before the quotation date.");
  await db().transaction(async (tx) => {
    await lockQuotation(tx, id);
    const [used] = await tx.select({ id: quotations.id }).from(quotations).where(and(eq(quotations.number, number), ne(quotations.id, id)));
    if (used) throw new UserError(`${quoteNo(number)} is already used by another quotation.`);
    await tx.update(quotations).set({ number, issuedOn, validUntil }).where(eq(quotations.id, id));
  });
}

export async function deleteQuotation(id: string) {
  await db().delete(quotations).where(eq(quotations.id, id));
}

/**
 * The client accepted: makes the booking at the quoted price and holds the date, or issues the invoice when paid.
 * The booking takes the quotation's id, so accepting twice makes one booking.
 */
export async function acceptQuotation(id: string, paid: Paid | null) {
  const [qt] = await db().select().from(quotations).where(eq(quotations.id, id));
  if (!qt) throw new UserError("Quotation not found.");
  if (qt.bookingId) return qt.bookingId;
  if (qt.details.eventDate < today()) throw new UserError("The event date has passed. Change the date first.");
  const bookingId = await createBooking(qt.id, qt.details, { ...qt.quote, agreed: { packageId: qt.quote.packageId, priceSen: qt.snapshot.priceSen } }, paid);
  await db().update(quotations).set({ bookingId }).where(eq(quotations.id, id));
  return bookingId;
}

export type QuoteState = "open" | "expired" | "booked";
/** Label and pill colour for each state. */
export const QUOTE_STATE: Record<QuoteState, [string, string]> = { open: ["Open", "good"], expired: ["Expired", "bad"], booked: ["Booked", ""] };
export const quoteState = (qt: Pick<Quotation, "bookingId" | "validUntil">, day = today()): QuoteState =>
  qt.bookingId ? "booked" : qt.validUntil < day ? "expired" : "open";

/** Newest first. Finds a name, phone, venue or quotation number. */
export async function searchQuotations(term = "") {
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`, no = Number(term.match(/^(?:quo-?)?0*(\d{1,6})$/i)?.[1]);
  const field = (k: string) => sql`${quotations.details}->>${k} ilike ${like}`;
  return db().select().from(quotations)
    .where(term ? or(field("name"), field("phone"), field("venue"), no ? eq(quotations.number, no) : undefined) : undefined)
    .orderBy(desc(quotations.issuedOn), desc(quotations.number)).limit(300);
}

export function quoteMessage(qt: Quotation, s: Settings) {
  const d = qt.details, hours = d.endMin ? (d.endMin - d.startMin) / 60 : 0;
  return fill(s.msgQuote, {
    name: d.name, date: `${date(d.eventDate)} ${weekday(d.eventDate)}`, time: time(d.startMin) + (d.endMin ? `-${time(d.endMin)}` : ""),
    venue: d.venue, package: `${qt.snapshot.packageName}${hours ? `, ${hours} hours` : ""}`, total: money(totals(qt.snapshot).subtotal),
    deposit: money(qt.snapshot.depositSen), quote: quoteNo(qt.number), quoteLink: `${process.env.APP_URL}/q/${qt.token}`, validUntil: date(qt.validUntil),
  });
}

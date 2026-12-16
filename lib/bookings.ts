import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { db, type Tx } from "./db";
import { appSettings, bookings, boothSets, invoices, packages, payments, type Booking, type Package } from "./db/schema";
import { DEPOSIT_SEN, HOLDING, LAST_END, SHIFTS, addDays, addMonths, date, dayStatus, freeSets, invoiceNo, isSetFree, openSlots, planFor, planMove, time, today, totals, type Addon, type DayStatus, type Job } from "./domain";
import { UserError } from "./errors";
import { calendarOn, deleteEvent, sheetOn, upsertEvent, writeSalesRow } from "./google";
import { buildSnapshot } from "./invoice";
import { removeUpload } from "./receipts";
import { getSettings, type Settings } from "./settings";
import { notify } from "./telegram";

export const token = () => randomBytes(24).toString("base64url");
const holding = inArray(bookings.status, [...HOLDING]);
const adminUrl = (id: string) => `${process.env.APP_URL}/admin/bookings/${id}`;

export type Details = {
  name: string; phone: string; category: string; venue: string; state: string;
  eventDate: string; startMin: number; endMin?: number | null; setting: string; packageId: number | null; notes: string;
};
export type Quote = {
  packageId: number; setId: number | null; extraHours: number; newBackdrop: boolean; otherAddon: Addon | null;
  discountSen: number; discountNote: string; transportSen: number; distanceKm: number | null;
  /** A package price agreed earlier, such as on a quotation. Only used with that same package. */
  agreed?: { packageId: number; priceSen: number };
};
/** existingNo and issuedOn let an invoice made before this app keep its number and date. */
export type Paid = { existingNo: number | null; issuedOn: string };

// ---------- availability ----------
export async function jobsOn(x: Tx | ReturnType<typeof db>, day: string, exceptId?: string): Promise<Job[]> {
  const rows = await x.select({ setId: bookings.setId, startMin: bookings.startMin, endMin: bookings.endMin }).from(bookings)
    .where(and(eq(bookings.eventDate, day), holding, exceptId ? ne(bookings.id, exceptId) : undefined));
  return rows as Job[];
}
export const activeSets = async (x: Tx | ReturnType<typeof db>) =>
  (await x.select({ id: boothSets.id }).from(boothSets).where(eq(boothSets.active, true)).orderBy(asc(boothSets.id))).map((r) => r.id);

/** Times still free: inside the shifts for clients, or at any time for the owner. Reveals nothing about other bookings. */
export async function availableSlots(day: string, hours: number, anyTime = false) {
  await releaseExpired();
  const [s, sets, jobs] = await Promise.all([getSettings(), activeSets(db()), jobsOn(db(), day)]);
  return openSlots(sets, jobs, hours, s, anyTime ? undefined : SHIFTS);
}
export const availableStarts = async (day: string, hours: number) => (await availableSlots(day, hours)).map((x) => x.start);

/** The days of a month that are partly or fully booked, for the client calendar. Only the status leaves the server. */
export async function monthStatus(month: string, hours: number) {
  await releaseExpired();
  const first = `${month}-01`, last = addDays(`${addMonths(month, 1)}-01`, -1);
  const [s, sets, rows] = await Promise.all([getSettings(), activeSets(db()),
    db().select({ day: bookings.eventDate, setId: bookings.setId, startMin: bookings.startMin, endMin: bookings.endMin }).from(bookings)
      .where(and(gte(bookings.eventDate, first), lte(bookings.eventDate, last), holding))]);
  const out: Record<string, DayStatus> = {};
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const status = dayStatus(sets, rows.filter((r) => r.day === day) as Job[], hours, s);
    if (status) out[day] = status;
  }
  return out;
}

/** Picks or checks a set. Callers must hold the day lock so two approvals can't race. */
async function reserve(tx: Tx, b: { id: string; eventDate: string; startMin: number }, endMin: number, wanted: number | null) {
  const s = await getSettings(tx), jobs = await jobsOn(tx, b.eventDate, b.id), sets = await activeSets(tx);
  if (wanted) {
    if (!isSetFree(wanted, jobs, b.startMin, endMin, s))
      throw new UserError("That set already has a job too close to this time. Choose another set or change the time.");
    return wanted;
  }
  const free = freeSets(sets, jobs, b.startMin, endMin, s);
  if (!free.length) throw new UserError(`No set is free on ${date(b.eventDate)} at ${time(b.startMin)}.`);
  return free[0];
}
export const lockDay = (tx: Tx, day: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"day:" + day}))`);

async function lockBooking(tx: Tx, id: string) {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  if (!b) throw new UserError("Booking not found.");
  return b;
}
export const getPackage = async (tx: Tx, id: number) => {
  const [p] = await tx.select().from(packages).where(eq(packages.id, id));
  if (!p) throw new UserError("Choose a package.");
  return p;
};

// ---------- enquiry ----------
/** The start and end times decide the package and extra hours. */
async function wanted(d: Pick<Details, "startMin" | "endMin">) {
  if (!d.endMin) return null;
  const active = await db().select().from(packages).where(eq(packages.active, true)), hours = (d.endMin - d.startMin) / 60, plan = planFor(active, hours);
  if (!plan) throw new UserError(`The shortest package is ${Math.min(...active.map((p) => p.hours))} hours. Please choose a later end time.`);
  return { hours, packageId: plan.pack.id, extraHours: plan.extraHours };
}
export async function createEnquiry(d: Details, fromClient: boolean) {
  const want = await wanted(d);
  if (fromClient) {
    if (d.eventDate < today()) throw new UserError("Please choose a date in the future.");
    if (!want) throw new UserError("Please choose an end time.");
    if (!SHIFTS.some((s) => d.startMin >= s.start && d.endMin! <= s.end))
      throw new UserError(`That time is not available. Please choose ${SHIFTS.map((s) => `${time(s.start)} to ${time(s.end)}`).join(" or ")}.`);
    if (!(await availableStarts(d.eventDate, want.hours)).includes(d.startMin))
      throw new UserError("Sorry, that time was just taken. Please choose another time.");
  }
  const [b] = await db().insert(bookings).values({ ...d, ...(want && { packageId: want.packageId, extraHours: want.extraHours }), token: token() }).returning();
  if (fromClient)
    await notify(`New enquiry: ${b.name}\n${date(b.eventDate)}, ${time(b.startMin)} to ${time(b.endMin!)} (${want!.hours} hours)\n${b.venue}, ${b.state}\n${adminUrl(b.id)}`);
  return b;
}

// ---------- price, set and approval ----------
/** Saves the price and set. With approve, it also holds the date and opens the client's deposit page. */
export async function saveQuote(id: string, q: Quote, approve: boolean) {
  const result = await db().transaction((tx) => quoteIn(tx, id, q, approve));
  if (result.status === "confirmed") await syncGoogle(id);
  return result;
}
async function quoteIn(tx: Tx, id: string, q: Quote, approve: boolean) {
  const before = await lockBooking(tx, id);
  await lockDay(tx, before.eventDate);
  if (approve ? !["enquiry", "expired"].includes(before.status) : !["approved", "receipt_uploaded", "confirmed", "completed", "cancelled"].includes(before.status))
    throw new UserError("This booking has already moved on. Refresh the page to see its current status.");
  const s = await getSettings(tx), p = await getPackage(tx, q.packageId);
  const endMin = endOf(before.startMin, p, q), addons = addonsFor(q, s);
  const price = {
    // Keep the agreed price unless the package itself changes.
    priceSen: q.agreed?.packageId === p.id ? q.agreed.priceSen : !approve && before.packageId === p.id ? before.priceSen : p.priceSen,
    addons, discountSen: q.discountSen, transportSen: q.transportSen,
    depositSen: approve ? DEPOSIT_SEN : before.depositSen,
  };
  if (totals(price).due < 0) throw new UserError("The total is less than the deposit. Check the discount.");
  // A cancelled booking can still have its invoice corrected, but it doesn't take a set back.
  const setId = before.status === "cancelled" ? null : await reserve(tx, before, endMin, q.setId);
  const [b] = await tx.update(bookings).set({
    ...price, packageId: p.id, extraHours: q.extraHours, endMin, setId, discountNote: q.discountNote, distanceKm: q.distanceKm,
    ...(approve && { status: "approved" as const, holdExpiresAt: new Date(Date.now() + s.holdHours * 3_600_000) }),
  }).where(eq(bookings.id, id)).returning();
  await refreshInvoice(tx, b);
  return b;
}

/** When the job ends with this package and extra hours. Refuses anything past 11pm. */
export function endOf(startMin: number, p: Pick<Package, "hours">, q: Pick<Quote, "extraHours">) {
  const endMin = startMin + (p.hours + q.extraHours) * 60;
  if (endMin > LAST_END) throw new UserError(`This would end at ${time(endMin)}. Service ends at 11pm.`);
  return endMin;
}
export function addonsFor(q: Quote, s: Pick<Settings, "extraHourSen" | "backdropSen">) {
  const addons: Addon[] = [];
  if (q.extraHours) addons.push({ key: "hours", label: `Extra ${q.extraHours} hour${q.extraHours > 1 ? "s" : ""}`, sen: q.extraHours * s.extraHourSen });
  if (q.newBackdrop) addons.push({ key: "backdrop", label: "New backdrop colour", sen: s.backdropSen });
  if (q.otherAddon) addons.push(q.otherAddon);
  return addons;
}

/**
 * Adds a booking the owner arranged by chat. With paid, it also issues the invoice. It all saves or none of it does.
 * formId is the new booking's id, so sending the same form twice can't make two invoices.
 */
export async function createBooking(formId: string, d: Details, q: Quote, paid: Paid | null) {
  await releaseExpired();
  const { id, fresh } = await db().transaction(async (tx) => {
    let [b] = await tx.insert(bookings).values({ ...d, id: formId, token: token() }).onConflictDoNothing().returning();
    if (!b) {
      const [old] = await tx.select().from(bookings).where(eq(bookings.id, formId));
      if (old?.phone === d.phone && old.eventDate === d.eventDate && old.startMin === d.startMin) return { id: old.id, fresh: false };
      // The browser's Back button can bring back a used form for a different client.
      [b] = await tx.insert(bookings).values({ ...d, token: token() }).returning();
    }
    await quoteIn(tx, b.id, q, true);
    if (paid) await confirmIn(tx, b.id, paid);
    return { id: b.id, fresh: true };
  });
  if (fresh && paid) await syncGoogle(id);
  return id;
}

export async function updateDetails(id: string, d: Omit<Details, "packageId">) {
  const want = await wanted(d);
  const result = await db().transaction(async (tx) => {
    const before = await lockBooking(tx, id);
    await lockDay(tx, d.eventDate);
    let place = {};
    if (before.setId && before.endMin && (HOLDING as readonly string[]).includes(before.status)) {
      const endMin = d.startMin + (before.endMin - before.startMin);
      if (endMin > LAST_END) throw new UserError(`This would end at ${time(endMin)}. Service ends at 11pm.`);
      const s = await getSettings(tx), jobs = await jobsOn(tx, d.eventDate, id);
      const keep = isSetFree(before.setId, jobs, d.startMin, endMin, s) ? before.setId : null;
      place = { endMin, setId: await reserve(tx, { id, eventDate: d.eventDate, startMin: d.startMin }, endMin, keep) };
    } else if (!d.endMin && before.endMin && !["enquiry", "expired"].includes(before.status))
      place = { endMin: d.startMin + (before.endMin - before.startMin) }; // The hours are priced, so the end moves with the start.
    else place = { endMin: d.endMin ?? null, ...(want && { packageId: want.packageId, extraHours: want.extraHours }) };
    const [b] = await tx.update(bookings).set({
      name: d.name, phone: d.phone, category: d.category, venue: d.venue, state: d.state, eventDate: d.eventDate,
      startMin: d.startMin, setting: d.setting, notes: d.notes, ...place,
    }).where(eq(bookings.id, id)).returning();
    await refreshInvoice(tx, b);
    return b;
  });
  if (result.status === "confirmed") await syncGoogle(id);
}

/** Gives a job to the other set. swapWith is the jobs the owner agreed to swap, so nothing else moves if the day has changed since. */
export async function moveToSet(id: string, to: number, swapWith: string[]) {
  return db().transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    if (!b.setId || !(HOLDING as readonly string[]).includes(b.status)) throw new UserError("Only a job that holds a date has a set.");
    if (!(await activeSets(tx)).includes(to)) throw new UserError("Choose a set.");
    if (b.setId === to) return;
    await lockDay(tx, b.eventDate);
    const others = await tx.select({ id: bookings.id, setId: bookings.setId, startMin: bookings.startMin, endMin: bookings.endMin }).from(bookings)
      .where(and(eq(bookings.eventDate, b.eventDate), holding, ne(bookings.id, id)));
    const swap = planMove(b as Job, to, others as (Job & { id: string })[], await getSettings(tx));
    if (!swap) throw new UserError("That set has other jobs too close to this time.");
    if (swap.map((x) => x.id).sort().join() !== [...swapWith].sort().join()) throw new UserError("The jobs on this day have changed. Refresh the page and try again.");
    // The database refuses two jobs at once on a set, even for a moment, so this one steps aside while the others move.
    if (swap.length) {
      await tx.update(bookings).set({ status: "enquiry", setId: null }).where(eq(bookings.id, id));
      await tx.update(bookings).set({ setId: b.setId }).where(inArray(bookings.id, swap.map((x) => x.id)));
    }
    await tx.update(bookings).set({ status: b.status, setId: to }).where(eq(bookings.id, id));
  });
}

/** After an edit, the invoice keeps its number and date but shows the new details. */
async function refreshInvoice(tx: Tx, b: Booking) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.bookingId, b.id));
  if (!inv) return;
  const snapshot = buildSnapshot(b, await getPackage(tx, b.packageId!), await getSettings(tx));
  await tx.update(invoices).set({ snapshot: { ...snapshot, tnc: inv.snapshot.tnc } }).where(eq(invoices.id, inv.id));
}

// ---------- deposit ----------
export async function findByToken(t: string) {
  await releaseExpired();
  const [b] = await db().select().from(bookings).where(eq(bookings.token, t));
  return b ?? null;
}

export async function submitReceipt(t: string, receipt: { file: string; mime: string }) {
  await releaseExpired();
  const b = await db().transaction(async (tx) => {
    const [row] = await tx.select().from(bookings).where(eq(bookings.token, t)).for("update");
    if (!row || row.status !== "approved") throw new UserError("This page has changed. Please refresh it.");
    const s = await getSettings(tx);
    await tx.insert(payments).values({ bookingId: row.id, kind: "deposit", amountSen: row.depositSen, receiptFile: receipt.file, receiptMime: receipt.mime });
    await tx.update(bookings).set({ status: "receipt_uploaded", tncAgreedAt: new Date(), tncText: `${s.bookingTnc}\n${s.invoiceTnc}` }).where(eq(bookings.id, row.id));
    return row;
  });
  await notify(`Receipt uploaded: ${b.name}, ${date(b.eventDate)}\nCheck your bank, then tap Deposit received.\n${adminUrl(b.id)}`);
}

export async function rejectReceipt(id: string) {
  await db().transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    if (b.status !== "receipt_uploaded") throw new UserError("There is no receipt waiting on this booking.");
    const s = await getSettings(tx);
    await tx.update(bookings).set({ status: "approved", holdExpiresAt: new Date(Date.now() + s.holdHours * 3_600_000) }).where(eq(bookings.id, id));
  });
}

/** Confirms the booking and issues its invoice. Safe to call twice: the second call returns the same invoice. */
export async function confirmDeposit(id: string, existingNo: number | null, issuedOn = today()) {
  const inv = await db().transaction((tx) => confirmIn(tx, id, { existingNo, issuedOn }));
  await syncGoogle(id);
  return inv;
}
async function confirmIn(tx: Tx, id: string, { existingNo, issuedOn }: Paid) {
  const b = await lockBooking(tx, id);
  const [already] = await tx.select().from(invoices).where(eq(invoices.bookingId, id));
  if (already) return already;
  if (!["approved", "receipt_uploaded"].includes(b.status)) throw new UserError("Approve this booking first.");

  let number = existingNo;
  if (number) {
    const [used] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number));
    if (used) throw new UserError(`${invoiceNo(number)} is already used by another booking.`);
  } else {
    // This update locks the settings row, so two confirmations can't get the same number.
    do {
      const [r] = await tx.update(appSettings).set({ nextInvoiceNo: sql`${appSettings.nextInvoiceNo} + 1` })
        .where(eq(appSettings.id, 1)).returning({ next: appSettings.nextInvoiceNo });
      number = r.next - 1;
    } while ((await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number))).length);
  }

  const [latest] = await tx.select().from(payments).where(and(eq(payments.bookingId, id), eq(payments.kind, "deposit")))
    .orderBy(sql`${payments.createdAt} desc`).limit(1);
  if (latest) await tx.update(payments).set({ verifiedAt: new Date() }).where(eq(payments.id, latest.id));
  else await tx.insert(payments).values({ bookingId: id, kind: "deposit", amountSen: b.depositSen, verifiedAt: new Date() });

  await tx.update(bookings).set({ status: "confirmed", holdExpiresAt: null }).where(eq(bookings.id, id));
  const [row] = await tx.insert(invoices).values({
    number, token: token(), bookingId: id, issuedOn,
    snapshot: buildSnapshot(b, await getPackage(tx, b.packageId!), await getSettings(tx)),
  }).returning();
  return row;
}

export async function markBalancePaid(id: string) {
  await db().transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    if (b.status !== "confirmed") throw new UserError("Only a confirmed booking can have its balance marked as paid.");
    await tx.insert(payments).values({ bookingId: id, kind: "balance", amountSen: totals(b).due, verifiedAt: new Date() }).onConflictDoNothing();
  });
}
export async function undoBalancePaid(id: string) {
  await db().transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    if (!["confirmed", "completed"].includes(b.status)) throw new UserError("This booking is closed.");
    await tx.delete(payments).where(and(eq(payments.bookingId, id), eq(payments.kind, "balance")));
    await tx.update(bookings).set({ status: "confirmed" }).where(eq(bookings.id, id));
  });
}

export async function cancelBooking(id: string) {
  const b = await db().transaction(async (tx) => {
    const row = await lockBooking(tx, id);
    if (row.status === "completed") throw new UserError("A completed booking can't be cancelled.");
    await tx.update(bookings).set({ status: "cancelled", setId: null, holdExpiresAt: null }).where(eq(bookings.id, id));
    return row;
  });
  if (b.calendarSyncedAt && calendarOn()) {
    try { await deleteEvent(b); await db().update(bookings).set({ calendarSyncedAt: null, syncError: null }).where(eq(bookings.id, id)); }
    catch (e) { await db().update(bookings).set({ syncError: `Event not removed. ${(e as Error).message}` }).where(eq(bookings.id, id)); }
  }
}

/** Changes the number or date printed on an invoice. A number can only belong to one invoice. */
export async function editInvoice(id: string, number: number, issuedOn: string) {
  await db().transaction(async (tx) => {
    await lockBooking(tx, id);
    const [inv] = await tx.select().from(invoices).where(eq(invoices.bookingId, id));
    if (!inv) throw new UserError("This booking has no invoice.");
    const [used] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.number, number), ne(invoices.id, inv.id)));
    if (used) throw new UserError(`${invoiceNo(number)} is already used by another booking.`);
    await tx.update(invoices).set({ number, issuedOn }).where(eq(invoices.id, inv.id));
  });
}

/** Removes a booking for good, with its invoice, payments and receipts. Its invoice number is not given out again. */
export async function deleteBooking(id: string) {
  const { b, files } = await db().transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    const pays = await tx.select({ file: payments.receiptFile }).from(payments).where(eq(payments.bookingId, id));
    await tx.delete(payments).where(eq(payments.bookingId, id));
    await tx.delete(invoices).where(eq(invoices.bookingId, id));
    await tx.delete(bookings).where(eq(bookings.id, id));
    return { b, files: pays.map((p) => p.file).filter((f): f is string => !!f) };
  });
  // The booking is already gone, so a leftover file or calendar event is only tidied up, never an error.
  await Promise.all(files.map((f) => removeUpload(f).catch(() => {})));
  if (b.calendarSyncedAt && calendarOn()) await deleteEvent(b).catch(() => {});
}

export async function saveExtras(id: string, x: Pick<Booking, "backdrop" | "template" | "guestbookDesign" | "guestbookOrdered">) {
  await db().update(bookings).set(x).where(eq(bookings.id, id));
}

// ---------- Google ----------
/** Runs after the booking is saved. A Google problem is recorded for retry and never undoes the booking. */
export async function syncGoogle(id: string) {
  const [b] = await db().select().from(bookings).where(eq(bookings.id, id));
  const [inv] = await db().select().from(invoices).where(eq(invoices.bookingId, id));
  if (!b || !inv || b.status !== "confirmed") return;
  const errors: string[] = [];
  const done: Partial<Booking> = {};
  if (calendarOn()) await upsertEvent(b).then(() => { done.calendarSyncedAt = new Date(); }, (e: Error) => { errors.push(e.message); });
  if (sheetOn() && !b.sheetSyncedAt) await writeSalesRow(b, inv).then(() => { done.sheetSyncedAt = new Date(); }, (e: Error) => { errors.push(e.message); });
  await db().update(bookings).set({ ...done, syncError: errors.join(" ") || null }).where(eq(bookings.id, id));
}

// ---------- scheduled work ----------
export async function releaseExpired() {
  return db().update(bookings).set({ status: "expired", setId: null })
    .where(and(eq(bookings.status, "approved"), lt(bookings.holdExpiresAt, new Date())))
    .returning({ id: bookings.id, name: bookings.name, eventDate: bookings.eventDate });
}

/** A booking is complete once its date has passed and the balance is paid. */
export async function completePast() {
  await db().update(bookings).set({ status: "completed" }).where(and(eq(bookings.status, "confirmed"), lt(bookings.eventDate, today()),
    sql`exists (select 1 from ${payments} p where p.booking_id = ${bookings.id} and p.kind = 'balance' and p.verified_at is not null)`));
}

export async function upcoming(from = today(), to = addDays(from, 3650)) {
  return db().select().from(bookings).where(and(eq(bookings.status, "confirmed"), gte(bookings.eventDate, from), lte(bookings.eventDate, to)))
    .orderBy(asc(bookings.eventDate), asc(bookings.startMin));
}
/** True once the balance is paid, or when the deposit already covered everything. */
const fullyPaid = sql<boolean>`(exists (select 1 from ${payments} p where p.booking_id = ${bookings.id} and p.kind = 'balance')
  or ${bookings.priceSen} + (select coalesce(sum((a->>'sen')::int), 0) from jsonb_array_elements(${bookings.addons}) a) - ${bookings.discountSen} + ${bookings.transportSen} <= ${bookings.depositSen})`;
const SOLD = ["confirmed", "completed"] as const;
/**
 * The bookings page. Every sold booking is either on deposit or fully paid. "other" lists the rest: requests, holds and cancellations,
 * and `others` counts how many of those match the same search.
 */
export async function searchBookings({ term = "", from = "", to = "", show = "", set = 0 }: { term?: string; from?: string; to?: string; set?: number; show?: "" | "deposit" | "full" | "other" }) {
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`, no = Number(term.match(/^(?:inv-?)?0*(\d{1,6})$/i)?.[1]);
  const match = and(from ? gte(bookings.eventDate, from) : undefined, to ? lte(bookings.eventDate, to) : undefined,
    set ? eq(bookings.setId, set) : undefined,
    term ? or(ilike(bookings.name, like), ilike(bookings.venue, like), ilike(bookings.phone, like), no ? eq(invoices.number, no) : undefined) : undefined);
  const sold = inArray(bookings.status, [...SOLD]), other = notInArray(bookings.status, [...SOLD]);
  const [rows, [others]] = await Promise.all([
    db().select({ b: bookings, no: invoices.number, full: fullyPaid }).from(bookings).leftJoin(invoices, eq(invoices.bookingId, bookings.id))
      .where(and(match, show === "other" ? other : sold, show === "full" ? fullyPaid : show === "deposit" ? sql`not ${fullyPaid}` : undefined))
      .orderBy(desc(bookings.eventDate)).limit(300),
    db().select({ n: count() }).from(bookings).leftJoin(invoices, eq(invoices.bookingId, bookings.id)).where(and(match, other)),
  ]);
  return { rows, others: others.n };
}
/** Ids of bookings whose balance is paid. */
export async function paidIds(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const r = await db().select({ id: payments.bookingId }).from(payments).where(and(inArray(payments.bookingId, ids), eq(payments.kind, "balance")));
  return new Set(r.map((x) => x.id));
}

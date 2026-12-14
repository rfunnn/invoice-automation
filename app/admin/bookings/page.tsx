import Link from "next/link";
import { and, desc, eq, gte, ilike, lte, or } from "drizzle-orm";
import { BookingRows, STATUS } from "@/components/BookingRows";
import { requireAdmin } from "@/lib/auth";
import { paidIds } from "@/lib/bookings";
import { db } from "@/lib/db";
import { bookings, boothSets, invoices, type Booking } from "@/lib/db/schema";
import { isDate } from "@/lib/domain";

export default async function Bookings({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string }> }) {
  await requireAdmin();
  const { q = "", status = "", ...dates } = await searchParams, term = String(q).trim().slice(0, 80);
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`, no = Number(term.match(/^(?:inv-?)?0*(\d{1,6})$/i)?.[1]);
  let [from, to] = [dates.from, dates.to].map((d) => (isDate(String(d)) ? String(d) : ""));
  if (from && to && from > to) [from, to] = [to, from];
  const found = await db().select({ b: bookings, no: invoices.number }).from(bookings).leftJoin(invoices, eq(invoices.bookingId, bookings.id)).where(and(
    status in STATUS ? eq(bookings.status, status as Booking["status"]) : undefined,
    from ? gte(bookings.eventDate, from) : undefined, to ? lte(bookings.eventDate, to) : undefined,
    term ? or(ilike(bookings.name, like), ilike(bookings.venue, like), ilike(bookings.phone, like), no ? eq(invoices.number, no) : undefined) : undefined,
  )).orderBy(desc(bookings.eventDate)).limit(300);
  const rows = found.map((r) => r.b), numbers = new Map(found.flatMap((r) => (r.no ? [[r.b.id, r.no] as const] : [])));
  const sets = new Map((await db().select().from(boothSets)).map((x) => [x.id, x.name]));
  return <>
    <h1>Bookings</h1>
    <section>
      <form className="filters">
        <input type="search" name="q" defaultValue={term} placeholder="Name, venue, phone or invoice number" aria-label="Search bookings" />
        <select name="status" defaultValue={status} aria-label="Status"><option value="">Any status</option>{Object.entries(STATUS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <label>Event from<input type="date" name="from" defaultValue={from} /></label>
        <label>to<input type="date" name="to" defaultValue={to} /></label>
        <button className="btn secondary">Search</button>
        {(term || status || from || to) && <Link href="/admin/bookings">Clear</Link>}
      </form>
      <BookingRows rows={rows} paid={await paidIds(rows.map((b) => b.id))} sets={sets} invoices={numbers} empty="No bookings match." />
      {rows.length === 300 && <p className="hint">Showing the latest 300. Search to narrow the list.</p>}
    </section>
  </>;
}

import Link from "next/link";
import { AutoSelect } from "@/components/AutoSelect";
import { BookingRows } from "@/components/BookingRows";
import { requireAdmin } from "@/lib/auth";
import { searchBookings } from "@/lib/bookings";
import { db } from "@/lib/db";
import { boothSets } from "@/lib/db/schema";
import { isDate } from "@/lib/domain";

const SHOW = ["deposit", "full", "other"] as const;

export default async function Bookings({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; set?: string }> }) {
  await requireAdmin();
  const { q = "", status, ...dates } = await searchParams, term = String(q).trim().slice(0, 80), show = SHOW.find((x) => x === status) ?? "";
  let [from, to] = [dates.from, dates.to].map((d) => (isDate(String(d)) ? String(d) : ""));
  if (from && to && from > to) [from, to] = [to, from];
  const allSets = await db().select().from(boothSets).orderBy(boothSets.id), set = allSets.find((x) => String(x.id) === dates.set)?.id ?? 0;
  const { rows, others } = await searchBookings({ term, from, to, show, set });
  const numbers = new Map(rows.flatMap((r) => (r.no ? [[r.b.id, r.no] as const] : [])));
  const sets = new Map(allSets.map((x) => [x.id, x.name]));
  const link = (s: string) => `/admin/bookings?${new URLSearchParams(Object.entries({ q: term, from, to, status: s }).filter(([, v]) => v))}`;
  return <>
    <h1>{show === "other" ? "Requests and cancelled bookings" : "Bookings"}</h1>
    <section>
      <form className="filters">
        <input type="search" name="q" defaultValue={term} placeholder="Name, venue, phone or invoice number" aria-label="Search bookings" />
        {show === "other" ? <input type="hidden" name="status" value="other" />
          : <AutoSelect key={show} name="status" defaultValue={show} aria-label="Payment status"><option value="">Any status</option><option value="deposit">Deposit</option><option value="full">Full payment</option></AutoSelect>}
        {show !== "other" && <AutoSelect key={`set${set}`} name="set" defaultValue={set || ""} aria-label="Photobooth set"><option value="">Any set</option>{allSets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</AutoSelect>}
        <span className="range"><label>Event from<input type="date" name="from" defaultValue={from} /></label>
        <label>to<input type="date" name="to" defaultValue={to} /></label></span>
        <button className="btn secondary">Search</button>
        {(term || show || from || to || set > 0) && <Link href="/admin/bookings">Clear</Link>}
      </form>
      <BookingRows rows={rows.map((r) => r.b)} paid={new Set(rows.filter((r) => r.full).map((r) => r.b.id))} sets={sets} invoices={numbers} empty="No bookings match." />
      {rows.length === 300 && <p className="hint">Showing the latest 300. Search to narrow the list.</p>}
      {show === "other" ? <p className="more"><Link href={link("")}>Back to bookings</Link></p>
        : others > 0 && <p className="more"><Link href={link("other")}>Requests and cancelled bookings ({others})</Link></p>}
    </section>
  </>;
}

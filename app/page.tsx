import type { Metadata } from "next";
import Link from "next/link";
import { asc, inArray } from "drizzle-orm";
import { AdminShell } from "@/components/AdminShell";
import { BookingRows } from "@/components/BookingRows";
import { CopyButton } from "@/components/CopyButton";
import { SalesChart } from "@/components/SalesChart";
import { requireAdmin } from "@/lib/auth";
import { paidIds, releaseExpired, upcoming } from "@/lib/bookings";
import { db } from "@/lib/db";
import { bookings, boothSets } from "@/lib/db/schema";
import { money, today } from "@/lib/domain";
import { outstanding, totalRevenue, yearSales } from "@/lib/sales";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Istiadat dashboard", robots: { index: false, follow: false } };

const bookingCount = (n: number) => `${n} booking${n === 1 ? "" : "s"}`;

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireAdmin();
  await releaseExpired();
  const now = today().slice(0, 7), asked = String((await searchParams).month ?? ""), month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const year = Number(month.slice(0, 4)), thisYear = Number(now.slice(0, 4));
  const yearLink = (y: number) => (y === thisYear ? "/" : `/?month=${y}-${y < thisYear ? "12" : "01"}`);
  const [sales, owed, revenue, next, s, sets, open] = await Promise.all([yearSales(year), outstanding(), totalRevenue(), upcoming(), getSettings(), db().select().from(boothSets),
    db().select().from(bookings).where(inArray(bookings.status, ["enquiry", "receipt_uploaded", "approved"])).orderBy(asc(bookings.createdAt))]);
  const paid = await paidIds(next.map((b) => b.id)), m = sales.find((x) => x.month === month)!;
  // Events are often booked for next year, so later years can be opened too.
  const lastYear = Math.max(thisYear, Number(next.at(-1)?.eventDate.slice(0, 4) ?? 0));
  const name = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const total = sales.reduce((n, x) => n + x.sen, 0), count = sales.reduce((n, x) => n + x.count, 0), packs = [...m.packages].sort((a, b) => b[1].count - a[1].count);
  const props = { paid, sets: new Map(sets.map((x) => [x.id, x.name])), showStatus: false };
  const waiting = ([["receipt_uploaded", "Receipts to check"], ["enquiry", "New enquiries"], ["approved", "Waiting for deposit"]] as const)
    .map(([st, title]) => ({ title, rows: open.filter((b) => b.status === st) })).filter((x) => x.rows.length);

  return <AdminShell>
    <div className="head"><h1>Dashboard</h1><div className="actions"><CopyButton text={`${process.env.APP_URL}/book`} label="Copy client booking link" /><Link className="btn" href="/admin/new">Create invoice</Link></div></div>
    {!s.bankAccountNo && !s.bankQr && <p className="msg warn">Clients can&apos;t see where to pay yet. <a href="/admin/settings">Add your bank details</a>.</p>}
    <section className="stack">
      <h2>All bookings to date</h2>
      <dl className="totals">
        <div className="card"><dt>Overall revenue</dt><dd>{money(revenue.sen)}</dd><small>{bookingCount(revenue.count)}</small></div>
        <div className="card"><dt>Collected</dt><dd>{money(revenue.sen - owed.sen)}</dd><small>deposits and balances paid</small></div>
        <div className="card"><dt>Not yet collected</dt><dd>{money(owed.sen)}</dd><small>{owed.count ? `from ${bookingCount(owed.count)}` : "nothing owed"}</small></div>
      </dl>
    </section>
    <section className="card stack">
      <div className="head"><div><h2>Sales by month, {year}</h2><p className="hint">{money(total)} from {bookingCount(count)}, by event date. Choose a month to see its details.</p></div>
        <div className="actions"><Link href={yearLink(year - 1)} scroll={false}>{year - 1}</Link>{year < lastYear && <Link href={yearLink(year + 1)} scroll={false}>{year + 1}</Link>}</div></div>
      <SalesChart months={sales} selected={month} />
      <div className="month stack">
        <div className="head"><h3>{name}</h3>{month !== now && <Link href="/" scroll={false}>Back to this month</Link>}</div>
        <dl className="stats">
          <div><dt>Sales</dt><dd>{money(m.sen)}</dd></div>
          <div><dt>Events</dt><dd>{m.count}</dd></div>
        </dl>
        {packs.length > 0 && <table className="price packs"><thead><tr><th>Package</th><td>Events</td><td>Sales</td></tr></thead><tbody>{packs.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v.count}</td><td>{money(v.sen)}</td></tr>)}</tbody></table>}
      </div>
    </section>
    {waiting.map((x) => <section key={x.title}><h2>{x.title}</h2><BookingRows rows={x.rows} empty="" {...props} /></section>)}
    <section><h2>Coming up</h2><BookingRows rows={next.slice(0, 10)} empty="No confirmed events yet." {...props} />
      {next.length > 10 && <p style={{ marginTop: 12 }}><a href={`/admin/bookings?from=${today()}`}>See all {next.length}</a></p>}</section>
  </AdminShell>;
}

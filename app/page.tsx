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

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireAdmin();
  await releaseExpired();
  const now = today().slice(0, 7), asked = String((await searchParams).month ?? ""), month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const year = Number(month.slice(0, 4)), thisYear = Number(now.slice(0, 4));
  const [sales, owed, revenue, next, s, sets, open] = await Promise.all([yearSales(year), outstanding(), totalRevenue(), upcoming(), getSettings(), db().select().from(boothSets),
    db().select().from(bookings).where(inArray(bookings.status, ["enquiry", "receipt_uploaded", "approved"])).orderBy(asc(bookings.createdAt))]);
  const paid = await paidIds(next.map((b) => b.id)), m = sales.find((x) => x.month === month)!;
  const name = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const total = sales.reduce((n, x) => n + x.sen, 0), count = sales.reduce((n, x) => n + x.count, 0), packs = [...m.packages].sort((a, b) => b[1].count - a[1].count);
  const props = { paid, sets: new Map(sets.map((x) => [x.id, x.name])), showStatus: false };
  const waiting = ([["receipt_uploaded", "Receipts to check"], ["enquiry", "New enquiries"], ["approved", "Waiting for deposit"]] as const)
    .map(([st, title]) => ({ title, rows: open.filter((b) => b.status === st) })).filter((x) => x.rows.length);

  return <AdminShell>
    <div className="head"><h1>Dashboard</h1><div className="actions"><CopyButton text={`${process.env.APP_URL}/book`} label="Copy client booking link" /><Link className="btn" href="/admin/new">Create invoice</Link></div></div>
    {!s.bankAccountNo && <p className="msg warn">Clients can&apos;t see where to pay yet. <a href="/admin/settings">Add your bank details</a>.</p>}
    <section className="stack">
      <div className="head"><h2>{name}</h2>{month !== now && <Link href="/" scroll={false}>Back to this month</Link>}</div>
      <dl className="stats">
        <div><dt>Bookings sold</dt><dd>{m.count}</dd></div>
        <div><dt>Sales</dt><dd>{money(m.sen)}</dd></div>
        <div><dt>Total revenue, all bookings</dt><dd>{money(revenue.sen)}</dd><small>{money(revenue.sen - owed.sen)} received so far</small></div>
        <div><dt>Balance to collect, all bookings</dt><dd>{money(owed.sen)}</dd><small>{owed.count ? `from ${owed.count} booking${owed.count === 1 ? "" : "s"}` : "nothing owed"}</small></div>
      </dl>
      {packs.length > 0 && <table className="price packs"><thead><tr><th>Package</th><td>Sold</td><td>Sales</td></tr></thead><tbody>{packs.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v.count}</td><td>{money(v.sen)}</td></tr>)}</tbody></table>}
    </section>
    <section className="card stack">
      <div className="head"><div><h2>Sales in {year}</h2><p className="hint">{money(total)} from {count} booking{count === 1 ? "" : "s"}, by invoice date. Includes transport and add-ons, not cancelled bookings.</p></div>
        <div className="actions"><Link href={`/?month=${year - 1}-12`} scroll={false}>{year - 1}</Link>{year < thisYear && <Link href={year + 1 === thisYear ? "/" : `/?month=${year + 1}-12`} scroll={false}>{year + 1}</Link>}</div></div>
      <SalesChart months={sales} selected={month} />
    </section>
    {waiting.map((x) => <section key={x.title}><h2>{x.title}</h2><BookingRows rows={x.rows} empty="" {...props} /></section>)}
    <section><h2>Coming up</h2><BookingRows rows={next.slice(0, 10)} empty="No confirmed events yet." {...props} />
      {next.length > 10 && <p style={{ marginTop: 12 }}><a href="/admin/bookings?status=confirmed">See all {next.length}</a></p>}</section>
  </AdminShell>;
}

import type { Metadata } from "next";
import Link from "next/link";
import { asc, inArray } from "drizzle-orm";
import { BookingRows } from "@/components/BookingRows";
import { CopyButton } from "@/components/CopyButton";
import { PeriodSelector } from "@/components/PeriodSelector";
import { SalesChart } from "@/components/SalesChart";
import { isAdmin } from "@/lib/auth";
import { paidIds, releaseExpired, upcoming } from "@/lib/bookings";
import { db } from "@/lib/db";
import { bookings, boothSets } from "@/lib/db/schema";
import { money, today } from "@/lib/domain";
import { outstanding, totalRevenue, yearSales } from "@/lib/sales";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Istiadat dashboard", robots: { index: false, follow: false } };

const bookingCount = (n: number) => `${n} booking${n === 1 ? "" : "s"}`;
const MONTH_NAMES = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const VIEWS = ["month", "year", "all"] as const;
type View = (typeof VIEWS)[number];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string; view?: string }> }) {
  if (!(await isAdmin())) return null; // The layout shows the sign-in form.
  await releaseExpired();
  const { month: askedMonth, view: askedView } = await searchParams;
  const now = today().slice(0, 7), asked = String(askedMonth ?? ""), month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const view: View = VIEWS.find((v) => v === askedView) ?? "all";
  const year = Number(month.slice(0, 4)), thisYear = Number(now.slice(0, 4));

  // Build URLs while preserving context — month stays when switching view, view stays when switching year.
  const adminUrl = (overrides: { month?: string; view?: View }) => {
    const v = overrides.view ?? view, m = overrides.month ?? month;
    const p = new URLSearchParams();
    if (m !== now) p.set("month", m);
    if (v !== "all") p.set("view", v);
    const qs = p.toString();
    return `/admin${qs ? "?" + qs : ""}`;
  };
  const yearLink = (y: number) => adminUrl({ month: `${y}-${y === thisYear ? now.slice(5) : y < thisYear ? "12" : "01"}` });

  const [sales, owed, revenue, next, s, sets, open] = await Promise.all([
    yearSales(year), outstanding(), totalRevenue(), upcoming(), getSettings(),
    db().select().from(boothSets),
    db().select().from(bookings).where(inArray(bookings.status, ["enquiry", "receipt_uploaded", "approved"])).orderBy(asc(bookings.createdAt)),
  ]);
  const paid = await paidIds(next.map((b) => b.id)), m = sales.find((x) => x.month === month)!;
  const lastYear = Math.max(thisYear, Number(next.at(-1)?.eventDate.slice(0, 4) ?? 0));
  const availableYears = Array.from({ length: Math.max(lastYear, thisYear) - 2024 + 1 }, (_, i) => 2024 + i);
  const name = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const total = sales.reduce((n, x) => n + x.sen, 0), count = sales.reduce((n, x) => n + x.count, 0);
  const packs = [...m.packages].sort((a, b) => b[1].count - a[1].count);
  const props = { paid, sets: new Map(sets.map((x) => [x.id, x.name])), showStatus: false };
  const waiting = ([["receipt_uploaded", "Receipts to check"], ["enquiry", "New enquiries"], ["approved", "Waiting for deposit"]] as const)
    .map(([st, title]) => ({ title, rows: open.filter((b) => b.status === st) })).filter((x) => x.rows.length);
  const bestMonth = sales.reduce((best, x) => x.sen > best.sen ? x : best, sales[0]);

  return <>
    <div className="head"><h1>Dashboard</h1><div className="actions"><CopyButton text={`${process.env.APP_URL}/`} label="Copy client booking link" /><Link className="btn" href="/admin/new">Create invoice</Link></div></div>
    {!s.bankAccountNo && !s.bankQr && <p className="msg warn">Clients can&apos;t see where to pay yet. <a href="/admin/settings">Add your bank details</a>.</p>}

    <section className="stack">
      <div className="head">
        <h2>{view === "month" ? name : view === "year" ? `${year}` : "All time"}</h2>
        <div className="period-controls">
          <PeriodSelector year={year} monthNum={month.slice(5)} view={view} years={availableYears} />
          <nav className="seg" aria-label="Revenue period">
            <Link href={adminUrl({ view: "month" })} scroll={false} aria-current={view === "month" ? "page" : undefined}>Month</Link>
            <Link href={adminUrl({ view: "year" })} scroll={false} aria-current={view === "year" ? "page" : undefined}>Year</Link>
            <Link href={adminUrl({ view: "all" })} scroll={false} aria-current={view === "all" ? "page" : undefined}>All time</Link>
          </nav>
        </div>
      </div>
      {view === "month" && (
        <dl className="totals">
          <div className="card"><dt>Revenue</dt><dd>{money(m.sen)}</dd><small>{bookingCount(m.count)}</small></div>
          <div className="card"><dt>Events</dt><dd className="num">{m.count}</dd><small>{m.count ? money(m.sen) : "no bookings this month"}</small></div>
          {packs[0]
            ? <div className="card"><dt>Top package</dt><dd>{packs[0][0]}</dd><small>{bookingCount(packs[0][1].count)}, {money(packs[0][1].sen)}</small></div>
            : <div className="card"><dt>Top package</dt><dd>—</dd><small>no bookings this month</small></div>}
        </dl>
      )}
      {view === "year" && (
        <dl className="totals">
          <div className="card"><dt>Revenue in {year}</dt><dd>{money(total)}</dd><small>{bookingCount(count)}</small></div>
          <div className="card"><dt>Monthly average</dt><dd>{money(Math.round(total / 12))}</dd><small>across 12 months</small></div>
          <div className="card"><dt>Best month</dt><dd>{bestMonth.sen > 0 ? MONTH_NAMES[Number(bestMonth.month.slice(5)) - 1] : "—"}</dd><small>{bestMonth.sen > 0 ? `${money(bestMonth.sen)}, ${bookingCount(bestMonth.count)}` : "no bookings yet"}</small></div>
        </dl>
      )}
      {view === "all" && (
        <dl className="totals">
          <div className="card"><dt>Overall revenue</dt><dd>{money(revenue.sen)}</dd><small>{bookingCount(revenue.count)}</small></div>
          <div className="card"><dt>Collected</dt><dd>{money(revenue.sen - owed.sen)}</dd><small>deposits and balances paid</small></div>
          <div className="card"><dt>Not yet collected</dt><dd>{money(owed.sen)}</dd><small>{owed.count ? `from ${bookingCount(owed.count)}` : "nothing owed"}</small></div>
        </dl>
      )}
    </section>

    <section className="card stack">
      <div className="head">
        <div><h2>Sales by month, {year}</h2><p className="hint">{money(total)} from {bookingCount(count)}, by event date. Choose a month to see its details.</p></div>
        <div className="actions">
          <Link href={yearLink(year - 1)} scroll={false}>{year - 1}</Link>
          {year < lastYear && <Link href={yearLink(year + 1)} scroll={false}>{year + 1}</Link>}
        </div>
      </div>
      <SalesChart months={sales} selected={month} view={view} />
      <div className="month stack">
        <div className="head"><h3>{name}</h3>{month !== now && <Link href={adminUrl({ month: now })} scroll={false}>Back to this month</Link>}</div>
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
  </>;
}

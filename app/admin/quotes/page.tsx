import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { date, money, quoteNo, time, totals, weekday } from "@/lib/domain";
import { QUOTE_STATE, quoteState, searchQuotations } from "@/lib/quotes";

export default async function Quotations({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin();
  const term = String((await searchParams).q ?? "").trim().slice(0, 80), rows = await searchQuotations(term);
  return <>
    <div className="head"><h1>Quotations</h1><Link className="btn" href="/admin/quotes/new">New quotation</Link></div>
    <section>
      <form className="filters">
        <input type="search" name="q" defaultValue={term} placeholder="Name, venue, phone or quotation number" aria-label="Search quotations" />
        <button className="btn secondary">Search</button>
        {term && <Link href="/admin/quotes">Clear</Link>}
      </form>
      {!rows.length ? <p className="hint" style={{ marginTop: 8 }}>{term ? "No quotations match." : "No quotations yet."}</p>
        : <ul className="rows with-inv">{rows.map((qt) => {
          const d = qt.details, [label, tone] = QUOTE_STATE[quoteState(qt)];
          return <li key={qt.id}><Link href={`/admin/quotes/${qt.id}`}>
            <span className="num"><strong>{date(d.eventDate)}</strong><br /><small>{weekday(d.eventDate)}</small></span>
            <span className="inv num">{quoteNo(qt.number)}</span>
            <span className="set" />
            <span className="who"><strong>{d.name}</strong>, {d.venue}<small>{time(d.startMin)}{d.endMin ? ` to ${time(d.endMin)}` : ""}, {d.state}</small></span>
            <span className="flags"><span className="pill">{money(totals(qt.snapshot).subtotal)}</span><span className={`pill ${tone}`}>{label}</span></span>
          </Link></li>;
        })}</ul>}
      {rows.length === 300 && <p className="hint">Showing the latest 300. Search to narrow the list.</p>}
    </section>
  </>;
}

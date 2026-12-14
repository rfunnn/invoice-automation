import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { listCustomers } from "@/lib/customers";
import { date, money, waLink } from "@/lib/domain";

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  await requireAdmin();
  const { q = "", show = "" } = await searchParams, term = String(q).trim().slice(0, 80).toLowerCase(), digits = term.replace(/\D/g, "").replace(/^6?0/, "");
  const all = await listCustomers();
  const rows = all.filter((c) => (show !== "owing" || c.owedSen > 0)
    && (!term || [c.name, ...c.otherNames].some((n) => n.toLowerCase().includes(term)) || (digits.length > 2 && c.key.includes(digits))));
  return <>
    <div className="head"><h1>Customers</h1><Link className="btn secondary" href="/admin/import">Import from Google Sheet</Link></div>
    <section className="stack">
      <form className="filters">
        <input type="search" name="q" defaultValue={q} placeholder="Name or phone" aria-label="Search customers" />
        <select name="show" defaultValue={show} aria-label="Which customers"><option value="">All customers</option><option value="owing">With a balance owed</option></select>
        <button className="btn secondary">Search</button>
      </form>
      {rows.length ? <>
        <p className="hint">{rows.length} customer{rows.length === 1 ? "" : "s"}, latest event first. Bookings with the same phone number are grouped together.</p>
        <div className="scroll"><table className="price people"><thead><tr><th>Customer</th><th>Phone</th><td>Bookings</td><td>Last event</td><td>Total sales</td><td>Balance owed</td></tr></thead>
          <tbody>{rows.map((c) => { const wa = waLink("", c.phone); return <tr key={c.key}>
            <th scope="row"><Link href={`/admin/bookings?q=${encodeURIComponent(c.phone)}`}>{c.name}</Link>{c.otherNames.length > 0 && <small>Also {c.otherNames.join(", ")}</small>}</th>
            <th>{wa ? <a href={wa} target="_blank" rel="noreferrer">{c.phone}</a> : c.phone}</th>
            <td>{c.count}</td><td>{date(c.lastEvent)}</td><td>{money(c.totalSen)}</td><td>{c.owedSen ? money(c.owedSen) : "None"}</td></tr>; })}</tbody></table></div>
      </> : <p className="hint">{all.length ? "No customers match." : "Customers appear here once they have a confirmed booking."}</p>}
    </section>
  </>;
}

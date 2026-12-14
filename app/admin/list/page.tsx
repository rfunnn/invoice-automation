import { CopyButton } from "@/components/CopyButton";
import { requireAdmin } from "@/lib/auth";
import { upcoming } from "@/lib/bookings";
import { groupList, waLink } from "@/lib/domain";
export default async function List({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  await requireAdmin();
  const n = (await searchParams).n ?? "20", all = await upcoming(), rows = n === "all" ? all : all.slice(0, Number(n) || 20);
  const text = groupList(rows);
  return <>
    <h1>Group list</h1>
    <section className="stack">
      <form className="filters"><select name="n" defaultValue={n} aria-label="How many events"><option value="10">Next 10 events</option><option value="20">Next 20 events</option><option value="50">Next 50 events</option><option value="all">All events</option></select><button className="btn secondary">Show</button></form>
      {rows.length ? <>
        <div className="actions"><a className="btn wa" href={waLink(text)!} target="_blank" rel="noreferrer">Share on WhatsApp</a><CopyButton text={text} label="Copy list" /></div>
        <p className="hint">WhatsApp will ask which group to send to. If the list is long or the blue dots look wrong, copy and paste it instead.</p>
        <pre className="text">{text}</pre>
      </> : <p className="hint">Confirmed events will appear here.</p>}
    </section>
  </>;
}

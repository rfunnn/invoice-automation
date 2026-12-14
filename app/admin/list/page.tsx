import { GroupList } from "@/components/GroupList";
import { requireAdmin } from "@/lib/auth";
import { upcoming } from "@/lib/bookings";
import { groupList } from "@/lib/domain";
export default async function List({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  await requireAdmin();
  const n = (await searchParams).n ?? "20", all = await upcoming(), rows = n === "all" ? all : all.slice(0, Number(n) || 20);
  const text = groupList(rows);
  return <>
    <h1>Group list</h1>
    <section className="stack">
      <form className="filters"><select name="n" defaultValue={n} aria-label="How many events"><option value="10">Next 10 events</option><option value="20">Next 20 events</option><option value="50">Next 50 events</option><option value="all">All events</option></select><button className="btn secondary">Show</button></form>
      {rows.length ? <GroupList key={text} text={text} /> : <p className="hint">Confirmed events will appear here.</p>}
    </section>
  </>;
}

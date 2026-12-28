import Link from "next/link";
import { money } from "@/lib/domain";
import type { MonthSales } from "@/lib/sales";

const NAMES = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const short = (m: string) => NAMES[Number(m.slice(5)) - 1];
const rm = (sen: number) => money(sen).replace(/\.00$/, "");
const bc = (n: number) => `${n} booking${n === 1 ? "" : "s"}`;

/** A round axis top with two equal steps, at least RM1,000. */
function axisTop(max: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 100_000)));
  return [1, 2, 4, 6, 8, 10].map((n) => n * unit).find((n) => n >= max)!;
}

/** One bar per month. Clicking a bar navigates to that month on the admin dashboard. */
export function SalesChart({ months, selected, view = "all" }: { months: MonthSales[]; selected: string; view?: string }) {
  const top = axisTop(Math.max(...months.map((m) => m.sen)));
  const href = (m: string) => {
    const p = new URLSearchParams({ month: m });
    if (view && view !== "all") p.set("view", view);
    return `/admin?${p}`;
  };
  return <>
    <div className="chart">
      <div className="axis" aria-hidden="true"><span>{rm(top)}</span><span>{rm(top / 2)}</span><span>RM0</span></div>
      <ol className="bars">{months.map((m) => (
        <li key={m.month}><Link href={href(m.month)} scroll={false} aria-current={m.month === selected ? "true" : undefined} aria-label={`${short(m.month)}: ${rm(m.sen)}, ${bc(m.count)}`}>
          <span className="plot"><span className="bar" style={{ height: `${(m.sen / top) * 100}%` }} /></span>
          <span className="tick">{short(m.month)[0]}<span>{short(m.month).slice(1)}</span></span>
          <span className="tip" aria-hidden="true"><strong>{rm(m.sen)}</strong>{bc(m.count)}</span>
        </Link></li>
      ))}</ol>
    </div>
    <details><summary>Show as a table</summary>
      <table className="price"><thead><tr><th>Month</th><td>Bookings</td><td>Sales</td></tr></thead>
        <tbody>{months.map((m) => <tr key={m.month}><th>{short(m.month)}</th><td>{m.count}</td><td>{money(m.sen)}</td></tr>)}
          <tr className="sum"><th>Total</th><td>{months.reduce((n, m) => n + m.count, 0)}</td><td>{money(months.reduce((n, m) => n + m.sen, 0))}</td></tr></tbody></table></details>
  </>;
}

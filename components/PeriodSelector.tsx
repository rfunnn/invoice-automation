"use client";
import { useRouter } from "next/navigation";

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/** Month + year dropdowns that navigate to /admin with the chosen period. */
export function PeriodSelector({ year, monthNum, view, years }: {
  year: number;
  monthNum: string; // "01"–"12"
  view: string;
  years: number[];
}) {
  const router = useRouter();
  const go = (y: number, mn: string) => {
    const p = new URLSearchParams({ month: `${y}-${mn}` });
    if (view && view !== "all") p.set("view", view);
    router.push(`/admin?${p}`, { scroll: false });
  };
  return (
    <div className="period-sel">
      {view === "month" && (
        <select value={monthNum} aria-label="Month" onChange={(e) => go(year, e.target.value)}>
          {MONTHS.map((name, i) => {
            const val = String(i + 1).padStart(2, "0");
            return <option key={val} value={val}>{name}</option>;
          })}
        </select>
      )}
      <select value={year} aria-label="Year" onChange={(e) => go(Number(e.target.value), monthNum)}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );
}

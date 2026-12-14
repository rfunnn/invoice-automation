"use client";
import { useEffect, useState } from "react";
import { MONTHS_AHEAD, addDays, addMonths, type DayStatus } from "@/lib/domain";

type Days = Record<string, DayStatus>;
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LABEL: Record<DayStatus, string> = { some: "partly booked, still open", full: "fully booked" };
const text = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

/** A month at a time, showing which dates are taken. Choosing a day fills in the event date. */
export function Calendar({ today, hours, value, onPick }: { today: string; hours: number; value: string; onPick: (day: string) => void }) {
  const first = today.slice(0, 7), last = addMonths(first, MONTHS_AHEAD);
  const [month, setMonth] = useState(first);
  const [seen, setSeen] = useState<Record<string, Days>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const days = seen[month], loaded = !!days;

  // A date typed into the field below brings its month into view.
  useEffect(() => { const m = value.slice(0, 7); if (value >= today && m <= last) setMonth(m); }, [value, today, last]);

  useEffect(() => {
    setFailed(false);
    if (loaded) return;
    const stop = new AbortController();
    fetch(`/api/availability/month?month=${month}&hours=${hours}`, { signal: stop.signal })
      .then((r) => { if (!r.ok) throw 0; return r.json(); })
      .then((j: { days: Days }) => setSeen((o) => ({ ...o, [month]: j.days })))
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [month, hours, loaded, attempt]);

  const start = `${month}-01`, blanks = (new Date(start + "T00:00:00Z").getUTCDay() + 6) % 7;
  const count = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8));
  return (
    <section className="cal" aria-label="Dates already booked">
      <div className="cal-head">
        <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <strong aria-live="polite">{text(start, { month: "long", year: "numeric" })}</strong>
        <button type="button" aria-label="Next month" disabled={month >= last} onClick={() => setMonth(addMonths(month, 1))}>›</button>
      </div>
      <div className="cal-grid" aria-busy={!loaded && !failed}>
        {WEEK.map((d) => <span key={d} className="cal-week" aria-hidden="true">{d}</span>)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, "0")}`, past = day < today, status = past ? undefined : days?.[day];
          return <button key={day} type="button" className={`day ${status ?? ""}`} style={i ? undefined : { gridColumnStart: blanks + 1 }} disabled={past || !loaded || status === "full"}
            aria-pressed={day === value} aria-label={`${text(day, { weekday: "long", day: "numeric", month: "long" })}${past ? "" : loaded ? `, ${status ? LABEL[status] : "available"}` : ""}`}
            onClick={() => onPick(day)}>{i + 1}</button>;
        })}
      </div>
      {failed ? <p className="msg bad" role="alert">We couldn&apos;t load this month. <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
        : <ul className="cal-key"><li><i className="day" />Available</li><li><i className="day some" />Partly booked, still open</li><li><i className="day full" />Fully booked</li></ul>}
    </section>
  );
}

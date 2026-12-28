"use client";
import { useEffect, useState } from "react";
import { MONTHS_AHEAD, addDays, addMonths, type DayStatus } from "@/lib/domain";

type Days = Record<string, DayStatus>;
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const text = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

const describeDay = (info: DayStatus | undefined, loaded: boolean) => {
  if (!loaded || !info) return "available";
  if (!info.am && !info.pm) return "fully booked";
  const open = [info.am && "AM", info.pm && "PM"].filter(Boolean).join(" and ");
  const total = new Set([...info.amSetIds, ...info.pmSetIds]).size;
  return `${total} set${total !== 1 ? "s" : ""} booked, ${open} still open`;
};

/** A month at a time, showing which dates are taken. Choosing a day fills in the event date. */
export function Calendar({ today, hours, value, onPick, sets }: {
  today: string; hours: number; value: string; onPick: (day: string) => void;
  /** Optional: pass booth sets so the legend shows each set's name and colour dot. */
  sets?: { id: number; name: string }[];
}) {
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
          const day = `${month}-${String(i + 1).padStart(2, "0")}`, past = day < today;
          const info = past ? undefined : days?.[day];
          const full = !!info && !info.am && !info.pm;
          const statusClass = !info ? "" : full ? "full" : "some";
          return (
            <button key={day} type="button"
              className={`day ${statusClass}`}
              style={i ? undefined : { gridColumnStart: blanks + 1 }}
              disabled={past || !loaded || full}
              aria-pressed={day === value}
              aria-label={`${text(day, { weekday: "long", day: "numeric", month: "long" })}${past ? "" : loaded ? `, ${describeDay(info, loaded)}` : ""}`}
              onClick={() => onPick(day)}>
              <span className="day-num">{i + 1}</span>
              {info && loaded && (
                <span className="day-meta" aria-hidden="true">
                  <span className="day-shifts">
                    <span className={`shift-chip ${info.am ? "open" : "gone"}`}>
                      AM
                      {info.amSetIds.length > 0 && (
                        <span className="shift-dots">
                          {info.amSetIds.map((id) => <i key={id} className={`dot-set s${id}`} />)}
                        </span>
                      )}
                    </span>
                    <span className={`shift-chip ${info.pm ? "open" : "gone"}`}>
                      PM
                      {info.pmSetIds.length > 0 && (
                        <span className="shift-dots">
                          {info.pmSetIds.map((id) => <i key={id} className={`dot-set s${id}`} />)}
                        </span>
                      )}
                    </span>
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {failed
        ? <p className="msg bad" role="alert">We couldn&apos;t load this month. <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
        : <ul className="cal-key">
            <li><i className="day" />Available</li>
            <li><i className="day some" />Partly booked</li>
            <li><i className="day full" />Fully booked</li>
            <li>
              <span className="shift-bar-demo">
                <span className="shift-chip open">AM<span className="shift-dots"><i className="dot-set s1" /></span></span>
                <span className="shift-chip gone">PM<span className="shift-dots"><i className="dot-set s2" /></span></span>
              </span>
              shift open / full — dot = booked set
            </li>
            {sets && sets.map((s) => <li key={s.id}><i className={`dot-set s${s.id}`} /> {s.name}</li>)}
          </ul>
      }
    </section>
  );
}

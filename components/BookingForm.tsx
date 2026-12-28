"use client";
import { useEffect, useRef, useState } from "react";
import { CATEGORIES, LAST_END, MAX_HOURS, SHIFTS, STATES, date, money, planFor, time, waLink, type Addon } from "@/lib/domain";
import { parseWhatsAppForm } from "@/lib/parse";
import type { Result } from "@/lib/forms";
import { ActionForm } from "./ActionForm";
import { Calendar } from "./Calendar";
import { QuoteFields, transportCheck } from "./QuoteForm";

type Priced = { packageId: number; priceSen: number; extraHours: number; addons: Addon[]; discountSen: number; discountNote: string; transportSen: number; distanceKm: number | null };
type Values = { name: string; phone: string; category: string; venue: string; state: string; eventDate: string; startMin: number | ""; setting: string; notes: string };
const BLANK: Values = { name: "", phone: "", category: "Wedding", venue: "", state: "Melaka", eventDate: "", startMin: "", setting: "Indoor", notes: "" };
const ALL_TIMES = Array.from({ length: 27 }, (_, i) => 480 + i * 30);

export function BookingForm({ action, packages, today, mode, initial, id, invoice, endMin, fixedHours, hourSen = 0, waPhone, included, clientSets }: {
  /** Client only: the business WhatsApp number the details are sent to, and what every package includes. */
  waPhone?: string; included?: string[];
  /** Client only: booth sets shown in the calendar legend. */
  clientSets?: { id: number; name: string }[];
  /** Edit only: the saved end time, and whether the hours are already priced and so can't change here. */
  endMin?: number | null; fixedHours?: boolean;
  /** Client only: price of an extra hour. */
  hourSen?: number;
  /** Only for modes "new" and "quote": what the price section needs. priced is a saved quotation's price, when editing one. */
  invoice?: { formId: string; sets: { id: number; name: string }[]; rates: { perKm: number; hour: number; backdrop: number; deposit: number }; holdHours: number; priced?: Priced };
  /** Not used by the client form, which opens WhatsApp instead. "quote" makes or edits a quotation: no deposit and no set. */
  action?: (fd: FormData) => Promise<Result>; today: string; mode: "client" | "new" | "edit" | "quote"; id?: string; initial?: Values;
  packages: { id: number; name: string; hours: number; priceSen: number }[];
}) {
  const client = mode === "client", quoting = mode === "quote";
  const [v, setV] = useState<Values>(initial ?? BLANK);
  // The length is kept, not the end time, so moving the start moves the end with it.
  const [hours, setHours] = useState(initial && endMin && initial.startMin !== "" ? (endMin - initial.startMin) / 60 : 0);
  const [open, setOpen] = useState<{ starts: number[]; latest: number[] } | null>(null);
  const [wantedShift, setWantedShift] = useState("");
  const [problem, setProblem] = useState("");
  const [deposit, setDeposit] = useState("");
  const [paste, setPaste] = useState("");
  const asked = useRef(0);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: k === "startMin" ? (e.target.value ? Number(e.target.value) : "") : e.target.value }));
  const shortest = packages.length ? Math.min(...packages.map((p) => p.hours)) : 1, plan = planFor(packages, hours);
  const start = v.startMin === "" ? null : v.startMin;
  const latest = start === null ? 0 : client ? open?.latest[open.starts.indexOf(start)] ?? 0 : Math.min(LAST_END, start + MAX_HOURS * 60);
  const ends = start === null ? [] : Array.from({ length: MAX_HOURS }, (_, i) => i + 1).filter((n) => n >= shortest && start + n * 60 <= latest);
  const tooLong = start !== null && ends.length > 0 && hours > 0 && !ends.includes(hours);

  useEffect(() => {
    if (!client || !v.eventDate || v.eventDate < today) { setOpen(null); return; }
    const n = ++asked.current;
    setOpen(null); setProblem("");
    fetch(`/api/availability?date=${v.eventDate}&hours=${shortest}`)
      .then((r) => { if (!r.ok) throw 0; return r.json(); })
      .then((j: { starts: number[]; latest: number[] }) => {
        if (n !== asked.current) return;
        setOpen(j);
        setV((o) => (o.startMin !== "" && !j.starts.includes(o.startMin) ? { ...o, startMin: "" } : o));
      })
      .catch(() => n === asked.current && setProblem("We couldn't check this date. Please try again in a minute."));
  }, [client, v.eventDate, shortest, today]);

  const fillFromPaste = () => {
    const f = parseWhatsAppForm(paste);
    const category = CATEGORIES.find((c) => f.categoryText?.toLowerCase().includes(c.toLowerCase().split(" ")[0]))
      ?? (f.categoryText ? (/kahwin|sanding|nikah|resepsi/i.test(f.categoryText) ? "Wedding" : "Other") : undefined);
    const found = { name: f.name, phone: f.phone, venue: f.venue, state: f.state, eventDate: f.eventDate, startMin: f.startMin, setting: f.setting, category };
    setV((o) => ({ ...o, ...Object.fromEntries(Object.entries(found).filter(([, x]) => x !== undefined)) }));
    if (f.startMin !== undefined && f.endMin !== undefined) setHours((f.endMin - f.startMin) / 60);
  };
  // An existing start time outside the usual half-hour list must still be selectable.
  const startsIn = (s: (typeof SHIFTS)[number]) => open?.starts.filter((t) => t >= s.start && t < s.end) ?? [];
  // A shift chosen earlier is dropped when the new date has no room in it.
  const shift = SHIFTS.find((s) => s.key === wantedShift && (!open || startsIn(s).length > 0));
  const times = client ? (shift ? startsIn(shift) : []) : [...new Set([...ALL_TIMES, ...(v.startMin !== "" ? [v.startMin] : [])])].sort((a, b) => a - b);

  // Labels match parseWhatsAppForm, so the owner can paste the message into "New booking".
  const sendOnWhatsApp = async (): Promise<Result> => {
    if (!plan || start === null || !ends.includes(hours)) return { error: "Choose a package, shift, start and end time." };
    const extra = plan.extraHours > 0 ? ` + ${plan.extraHours} extra hour${plan.extraHours > 1 ? "s" : ""}` : "";
    const lines = [
      "Hi Istiadat Photobooth! I'd like to book:", "",
      `Name: ${v.name}`, `Phone: ${v.phone}`,
      `Package: ${plan.pack.name}${extra} (${money(plan.pack.priceSen + plan.extraHours * hourSen)})`,
      `Event category: ${v.category}`, `Date: ${date(v.eventDate)}`,
      `Time: ${time(start)} - ${time(start + hours * 60)}`,
      `Event venue: ${v.venue}, ${v.state}`, `Indoor/Outdoor: ${v.setting}`,
      ...(v.notes.trim() ? [`Notes: ${v.notes.trim()}`] : []),
    ];
    const link = waLink(lines.join("\n"), waPhone);
    if (!link) return { error: "Our WhatsApp number isn't set up. Please call us instead." };
    window.location.href = link;
    return { ok: "Opening WhatsApp…" };
  };

  const dateField =<label>Event date<input type="date" name="eventDate" required min={client ? today : undefined} value={v.eventDate} onChange={set("eventDate")} /></label>;

  return (
    <>
      {(mode === "new" || (quoting && !id)) && (
        <details className="card paste">
          <summary>Paste a form the client filled in on WhatsApp</summary>
          <label>Client&apos;s message<textarea rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} /></label>
          <button type="button" className="btn secondary" onClick={fillFromPaste}>Fill in the form below</button>
          <p className="hint">Check every field afterwards, especially the date, time and state.</p>
        </details>
      )}
      <ActionForm action={client || !action ? sendOnWhatsApp : action} className="form" submit={client ? "Send details on WhatsApp" : mode === "edit" ? "Save details" : quoting ? (id ? "Save quotation" : "Create quotation") : deposit === "no" ? "Hold this date" : "Create invoice"}
        confirm={mode === "new" || quoting ? transportCheck(v.state) : undefined} busy={client ? "Opening WhatsApp…" : "Saving…"}>
        {id && <input type="hidden" name="id" value={id} />}
        {client && <Calendar today={today} hours={shortest} value={v.eventDate} onPick={(eventDate) => setV((o) => ({ ...o, eventDate }))} sets={clientSets} />}
        {client && <p className="hint">Subject to availability and changes. For further confirmation, kindly WhatsApp us.</p>}
        {client && !!included?.length && <section><h2>In every package</h2><ul>{included.map((x) => <li key={x}>{x}</li>)}</ul></section>}
        {client && (
          <fieldset className="packages">
            <legend>Package</legend>
            {packages.map((p) => (
              <label key={p.id} className="option">
                <input type="radio" name="packageId" value={p.id} checked={plan?.pack.id === p.id} onChange={() => setHours(p.hours)} />
                <span><strong>{p.name}</strong><small>{p.hours} hours</small></span><b>{money(p.priceSen).replace(".00", "")}</b>
              </label>
            ))}
          </fieldset>
        )}
        {client && <>{dateField}
          <fieldset>
            <legend>Shift</legend>
            {SHIFTS.map((s) => { const full = !!open && !startsIn(s).length; return (
              <label key={s.key} className="option">
                <input type="radio" name="shift" value={s.key} required disabled={full} checked={shift?.key === s.key} onChange={() => { setWantedShift(s.key); setV((o) => ({ ...o, startMin: "" })); }} />
                <span><strong>{s.name}</strong><small>{time(s.start)} to {time(s.end)}</small></span>{full && <b>Fully booked</b>}
              </label>); })}
          </fieldset></>}
        <div className="when">
          {!client && dateField}
          <label>Start time
            <select name="startMin" required value={v.startMin} onChange={set("startMin")} disabled={client && !times.length}>
              <option value="">{client && !v.eventDate ? "Choose a date first" : client && !open && !problem ? "Checking…" : client && !shift ? "Choose a shift first" : "Choose a time"}</option>
              {times.map((t) => <option key={t} value={t}>{time(t)}</option>)}
            </select>
          </label>
          {!fixedHours && <label>End time
            <select name="endMin" required={mode !== "edit"} disabled={start === null} value={ends.includes(hours) ? start! + hours * 60 : ""} onChange={(e) => setHours(e.target.value ? (Number(e.target.value) - start!) / 60 : 0)}>
              <option value="">{start === null ? "Choose a start first" : mode === "edit" ? "Not given" : "Choose a time"}</option>
              {ends.map((n) => <option key={n} value={start! + n * 60}>{time(start! + n * 60)} ({n} hour{n > 1 ? "s" : ""})</option>)}
            </select>
          </label>}
        </div>
        {fixedHours && start !== null && hours > 0 && <p className="hint">Ends at {time(start + hours * 60)}. To change the hours, use &ldquo;Change price, package or set&rdquo;.</p>}
        {tooLong && !fixedHours && <p className="msg warn" role="status">{hours} hours won&apos;t fit from {time(start!)}. {client ? "Choose an earlier start, a shorter time or the other shift." : "Choose an earlier start or a shorter time."}</p>}
        {client && start === null && hours > 0 && <p className="hint">The end time follows your package. You can change it after choosing a start.</p>}
        {client && plan && ends.includes(hours) && <p className="total" role="status"><span>{time(start!)} to {time(start! + hours * 60)}, {hours} hours</span>
          <span>{plan.pack.name}{plan.extraHours > 0 && ` + ${plan.extraHours} extra hour${plan.extraHours > 1 ? "s" : ""}`} <strong>{money(plan.pack.priceSen + plan.extraHours * hourSen)}</strong></span></p>}
        {client && open?.starts.length === 0 && <p className="msg bad" role="status">This date is fully booked. Please try another date.</p>}
        {problem && <p className="msg bad" role="alert">{problem}</p>}
        <label>Venue<input name="venue" required maxLength={160} autoComplete="off" placeholder="Hall name and town" value={v.venue} onChange={set("venue")} /></label>
        <div className="grid2">
          <label>State<select name="state" value={v.state} onChange={set("state")}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Indoor or outdoor<select name="setting" value={v.setting} onChange={set("setting")}>{!v.setting && <option value="">Choose</option>}<option>Indoor</option><option>Outdoor</option></select></label>
        </div>
        {client && v.state !== "Melaka" && <p className="hint">Transport is free within Melaka. We&apos;ll include the charge for {v.state} in your quote.</p>}
        {client && v.setting === "Outdoor" && <p className="hint">The booth must be under a roof and out of direct sunlight.</p>}
        <label>Event category<select name="category" value={v.category} onChange={set("category")}>{!v.category && <option value="">Choose</option>}{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <div className="grid2">
          <label>{client ? "Your name" : "Client name"}<input name="name" required maxLength={80} autoComplete={client ? "name" : "off"} value={v.name} onChange={set("name")} /></label>
          <label>WhatsApp number<input name="phone" type="tel" required maxLength={20} autoComplete={client ? "tel" : "off"} placeholder="0123456789" value={v.phone} onChange={set("phone")} /></label>
        </div>
        <label>Notes (optional)<textarea name="notes" rows={2} maxLength={1000} value={v.notes} onChange={set("notes")} /></label>
        {invoice && <>
          <input type="hidden" name="formId" value={invoice.formId} />
          <h2>Price</h2>
          <QuoteFields approving={!invoice.priced} noSet={quoting} wanted={hours} onLength={setHours} packages={packages} sets={invoice.sets} rates={invoice.rates} day={v.eventDate >= today ? v.eventDate : undefined}
            mapsUrl={`https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: "Cheng, Melaka", destination: `${v.venue}, ${v.state}`, travelmode: "driving" })}`}
            b={{ id: "", state: v.state, startMin: v.startMin === "" ? -1 : v.startMin, setId: null,
              ...(invoice.priced ?? { packageId: null, priceSen: 0, extraHours: 0, addons: [], discountSen: 0, discountNote: "", transportSen: 0, distanceKm: null }) }} />
          {!quoting && <><fieldset>
            <legend>Is the {money(invoice.rates.deposit)} deposit in your bank account?</legend>
            {[["yes", "Yes, create the invoice", "The date is confirmed straight away"], ["no", "Not yet, hold the date", `Released after ${invoice.holdHours} hours without a deposit`]].map(([k, t, d]) => (
              <label key={k} className="option"><input type="radio" name="deposit" value={k} required checked={deposit === k} onChange={() => setDeposit(k)} /><span><strong>{t}</strong><small>{d}</small></span></label>
            ))}
          </fieldset>
          {deposit === "yes" && <details><summary>This booking already has an invoice</summary>
            <div className="grid2"><label>Invoice number<input name="existingNo" placeholder="INV-00113" /></label>
              <label>Invoice date<input type="date" name="issuedOn" defaultValue={today} max={today} /></label></div></details>}
          </>}
        </>}
      </ActionForm>
    </>
  );
}

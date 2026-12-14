"use client";
import { useEffect, useRef, useState } from "react";
import { CATEGORIES, STATES, money, time } from "@/lib/domain";
import { parseWhatsAppForm } from "@/lib/parse";
import type { Result } from "@/lib/forms";
import { ActionForm } from "./ActionForm";

type Values = { name: string; phone: string; category: string; venue: string; state: string; eventDate: string; startMin: number | ""; setting: string; notes: string };
const BLANK: Values = { name: "", phone: "", category: "Wedding", venue: "", state: "Melaka", eventDate: "", startMin: "", setting: "Indoor", notes: "" };
const ALL_TIMES = Array.from({ length: 27 }, (_, i) => 480 + i * 30);

export function BookingForm({ action, packages, today, mode, initial, id }: {
  action: (fd: FormData) => Promise<Result>; today: string; mode: "client" | "new" | "edit"; id?: string; initial?: Values;
  packages: { id: number; name: string; hours: number; priceSen: number }[];
}) {
  const client = mode === "client";
  const [v, setV] = useState<Values>(initial ?? BLANK);
  const [pkg, setPkg] = useState("");
  const [open, setOpen] = useState<number[] | null>(null);
  const [problem, setProblem] = useState("");
  const [paste, setPaste] = useState("");
  const latest = useRef(0);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: k === "startMin" ? (e.target.value ? Number(e.target.value) : "") : e.target.value }));
  const hours = packages.find((p) => String(p.id) === pkg)?.hours ?? 2;

  useEffect(() => {
    if (!client || !v.eventDate || v.eventDate < today) { setOpen(null); return; }
    const n = ++latest.current;
    setOpen(null); setProblem("");
    fetch(`/api/availability?date=${v.eventDate}&hours=${hours}`)
      .then((r) => { if (!r.ok) throw 0; return r.json(); })
      .then((j: { starts: number[] }) => {
        if (n !== latest.current) return;
        setOpen(j.starts);
        setV((o) => (o.startMin !== "" && !j.starts.includes(o.startMin) ? { ...o, startMin: "" } : o));
      })
      .catch(() => n === latest.current && setProblem("We couldn't check this date. Please try again in a minute."));
  }, [client, v.eventDate, hours, today]);

  const fillFromPaste = () => {
    const f = parseWhatsAppForm(paste);
    const category = CATEGORIES.find((c) => f.categoryText?.toLowerCase().includes(c.toLowerCase().split(" ")[0]))
      ?? (f.categoryText ? (/kahwin|sanding|nikah|resepsi/i.test(f.categoryText) ? "Wedding" : "Other") : undefined);
    const found = { name: f.name, phone: f.phone, venue: f.venue, state: f.state, eventDate: f.eventDate, startMin: f.startMin, setting: f.setting, category };
    setV((o) => ({ ...o, ...Object.fromEntries(Object.entries(found).filter(([, x]) => x !== undefined)) }));
  };
  // An existing start time outside the usual half-hour list must still be selectable.
  const times = client ? open ?? [] : [...new Set([...ALL_TIMES, ...(v.startMin !== "" ? [v.startMin] : [])])].sort((a, b) => a - b);

  return (
    <>
      {mode === "new" && (
        <details className="card paste">
          <summary>Paste a form the client filled in on WhatsApp</summary>
          <label>Client&apos;s message<textarea rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} /></label>
          <button type="button" className="btn secondary" onClick={fillFromPaste}>Fill in the form below</button>
          <p className="hint">Check every field afterwards, especially the date, time and state.</p>
        </details>
      )}
      <ActionForm action={action} className="form" submit={client ? "Check my date" : mode === "new" ? "Add booking" : "Save details"} busy={client ? "Sending…" : "Saving…"}>
        {id && <input type="hidden" name="id" value={id} />}
        {mode !== "edit" && (
          <fieldset className="packages">
            <legend>Package</legend>
            {[...packages.map((p) => ({ v: String(p.id), t: p.name, d: `${p.hours} hours`, m: money(p.priceSen).replace(".00", "") })),
              { v: "", t: "Not sure yet", d: "We'll recommend one", m: "" }].map((p) => (
              <label key={p.v} className="option">
                <input type="radio" name="packageId" value={p.v} checked={pkg === p.v} onChange={() => setPkg(p.v)} />
                <span><strong>{p.t}</strong><small>{p.d}</small></span><b>{p.m}</b>
              </label>
            ))}
          </fieldset>
        )}
        <div className="grid2">
          <label>Event date<input type="date" name="eventDate" required min={client ? today : undefined} value={v.eventDate} onChange={set("eventDate")} /></label>
          <label>Start time
            <select name="startMin" required value={v.startMin} onChange={set("startMin")} disabled={client && !open?.length}>
              <option value="">{client && !v.eventDate ? "Choose a date first" : client && !open && !problem ? "Checking…" : "Choose a time"}</option>
              {times.map((t) => <option key={t} value={t}>{time(t)}</option>)}
            </select>
          </label>
        </div>
        {client && open?.length === 0 && <p className="msg bad" role="status">This date is fully booked. Please try another date.</p>}
        {problem && <p className="msg bad" role="alert">{problem}</p>}
        <label>Venue<input name="venue" required maxLength={160} autoComplete="off" placeholder="Hall name and town" value={v.venue} onChange={set("venue")} /></label>
        <div className="grid2">
          <label>State<select name="state" value={v.state} onChange={set("state")}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Indoor or outdoor<select name="setting" value={v.setting} onChange={set("setting")}><option>Indoor</option><option>Outdoor</option></select></label>
        </div>
        {client && v.state !== "Melaka" && <p className="hint">Transport is free within Melaka. We&apos;ll include the charge for {v.state} in your quote.</p>}
        {client && v.setting === "Outdoor" && <p className="hint">The booth must be under a roof and out of direct sunlight.</p>}
        <label>Event category<select name="category" value={v.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <div className="grid2">
          <label>{client ? "Your name" : "Client name"}<input name="name" required maxLength={80} autoComplete={client ? "name" : "off"} value={v.name} onChange={set("name")} /></label>
          <label>WhatsApp number<input name="phone" type="tel" required maxLength={20} autoComplete={client ? "tel" : "off"} placeholder="0123456789" value={v.phone} onChange={set("phone")} /></label>
        </div>
        <label>Notes (optional)<textarea name="notes" rows={2} maxLength={1000} value={v.notes} onChange={set("notes")} /></label>
        {client && <div className="trap" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>}
      </ActionForm>
    </>
  );
}

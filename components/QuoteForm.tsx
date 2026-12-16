"use client";
import { useEffect, useState } from "react";
import { money, parseMoney, planFor, suggestTransport, time, totals, type Addon } from "@/lib/domain";
import type { Result } from "@/lib/forms";
import { ActionForm } from "./ActionForm";

type Pkg = { id: number; name: string; hours: number; priceSen: number };
type Fields = {
  approving: boolean; packages: Pkg[]; sets: { id: number; name: string; jobs?: string[] }[]; mapsUrl: string;
  rates: { perKm: number; hour: number; backdrop: number; deposit: number };
  b: { id: string; state: string; startMin: number; packageId: number | null; priceSen: number; setId: number | null; extraHours: number; addons: Addon[]; discountSen: number; discountNote: string; transportSen: number; distanceKm: number | null };
  /** A quotation holds no set, so it hides the set picker. */
  noSet?: boolean;
  /** When given, shows whether a set is free on this day. */
  day?: string;
  /** Hours between the start and end time on the same form. Package and extra hours follow it, and report back when changed. */
  wanted?: number; onLength?: (hours: number) => void;
};
/** Asks before saving when an out-of-state booking has no transport charge. */
export const transportCheck = (state: string) => (fd: FormData) =>
  state !== "Melaka" && !String(fd.get("transport") ?? "").trim() ? `Transport to ${state} is blank, so it will be free. Continue?` : undefined;

export function QuoteForm({ action, ...p }: Fields & { action: (fd: FormData) => Promise<Result> }) {
  return (
    <ActionForm action={action} className="form" submit={p.approving ? "Approve" : "Save price and set"} confirm={transportCheck(p.b.state)}>
      <input type="hidden" name="id" value={p.b.id} />
      <QuoteFields {...p} />
    </ActionForm>
  );
}

export function QuoteFields(p: Fields) {
  const { b, rates } = p, rm = (sen: number) => (sen ? String(sen / 100) : ""), other = b.addons.find((a) => a.key === "other");
  const [pkg, setPkg] = useState(b.packageId ? String(b.packageId) : "");
  const [hours, setHours] = useState(String(b.extraHours));
  const [backdrop, setBackdrop] = useState(b.addons.some((a) => a.key === "backdrop"));
  const [oAmt, setOAmt] = useState(rm(other?.sen ?? 0));
  const [km, setKm] = useState(b.distanceKm ? String(b.distanceKm) : "");
  const [transport, setTransport] = useState(p.approving && !b.transportSen ? "" : rm(b.transportSen));
  const [discount, setDiscount] = useState(rm(b.discountSen));

  const chosen = p.packages.find((x) => String(x.id) === pkg), xh = Number(hours) || 0;
  const suggested = suggestTransport(b.state, Number(km) || null, rates.perKm);
  const addons: Addon[] = [{ key: "hours", label: "", sen: xh * rates.hour }, { key: "backdrop", label: "", sen: backdrop ? rates.backdrop : 0 }, { key: "other", label: "", sen: parseMoney(oAmt) ?? 0 }];
  const t = chosen && totals({ priceSen: !p.approving && b.packageId === chosen.id ? b.priceSen : chosen.priceSen, addons, discountSen: parseMoney(discount) ?? 0, transportSen: parseMoney(transport) ?? 0, depositSen: rates.deposit });
  const length = chosen ? chosen.hours + xh : 0;
  useEffect(() => {
    const plan = p.wanted && p.wanted !== length ? planFor(p.packages, p.wanted) : undefined;
    if (plan) { setPkg(String(plan.pack.id)); setHours(String(plan.extraHours)); }
  }, [p.wanted]);
  const pick = (id: string, extra: string) => {
    setPkg(id); setHours(extra);
    const x = p.packages.find((k) => String(k.id) === id);
    if (x) p.onLength?.(x.hours + (Number(extra) || 0));
  };
  const [open, setOpen] = useState<number[] | null>(null);
  useEffect(() => {
    setOpen(null);
    if (!p.day || !length) return;
    const stop = new AbortController();
    fetch(`/api/availability?date=${p.day}&hours=${length}&any=1`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null)).then((j) => setOpen(j?.starts ?? null)).catch(() => {});
    return () => stop.abort();
  }, [p.day, length]);

  return (
    <>
      <div className="grid2">
        <label>Package<select name="packageId" required value={pkg} onChange={(e) => pick(e.target.value, hours)}>
          <option value="">Choose a package</option>
          {p.packages.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.hours} hours, {money(x.priceSen)}</option>)}
        </select></label>
        {!p.noSet && <label>Photobooth set<select name="setId" defaultValue={b.setId ?? ""}>
          <option value="">Choose a free set for me</option>
          {p.sets.map((x) => <option key={x.id} value={x.id}>{x.name}{!x.jobs ? "" : x.jobs.length ? ` (${x.jobs.join(", ")})` : " (no other job)"}</option>)}
        </select></label>}
      </div>
      {open && b.startMin >= 0 && b.startMin % 30 === 0 && (open.includes(b.startMin)
        ? <p className="msg good" role="status">A set is free at {time(b.startMin)}.</p>
        : <p className="msg bad" role="status">No set is free at {time(b.startMin)}. {open.length ? `Free start times: ${open.map(time).join(", ")}.` : "This date is full."}</p>)}
      <div className="grid2">
        <label>Extra hours, {money(rates.hour)} each<input name="extraHours" type="number" min={0} max={8} value={hours} onChange={(e) => pick(pkg, e.target.value)} /></label>
        <label className="check"><input type="checkbox" name="newBackdrop" checked={backdrop} onChange={(e) => setBackdrop(e.target.checked)} /> New backdrop colour, {money(rates.backdrop)}</label>
      </div>
      {b.state === "Melaka" ? <p className="hint">Transport is free within Melaka. You can still enter a charge.</p> : (
        <div className="grid2">
          <label>One-way distance (km)<input name="distanceKm" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          <p className="hint aligned"><a href={p.mapsUrl} target="_blank" rel="noreferrer">Check the distance in Google Maps</a>
            {suggested > 0 && <><br />At {money(rates.perKm)}/km: {money(suggested)} <button type="button" className="link" onClick={() => setTransport(String(suggested / 100))}>Use this</button></>}</p>
        </div>
      )}
      <div className="grid2">
        <label>Transport charge (RM)<input name="transport" inputMode="decimal" value={transport} onChange={(e) => setTransport(e.target.value)} placeholder="Any amount you decide" /></label>
        <label>Discount (RM)<input name="discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
      </div>
      <details><summary>Discount reason or another add-on</summary>
        <label>Discount reason<input name="discountNote" maxLength={60} defaultValue={b.discountNote} /></label>
        <div className="grid2">
          <label>Other add-on<input name="otherLabel" maxLength={60} defaultValue={other?.label} /></label>
          <label>Amount (RM)<input name="otherAmount" inputMode="decimal" value={oAmt} onChange={(e) => setOAmt(e.target.value)} /></label>
        </div>
      </details>
      {t && chosen && b.startMin >= 0 && <p className="total" aria-live="polite"><span>{time(b.startMin)} to {time(b.startMin + (chosen.hours + xh) * 60)}</span>
        <span>Total <strong>{money(t.subtotal)}</strong></span><span>Balance after deposit <strong>{money(t.due)}</strong></span></p>}
    </>
  );
}

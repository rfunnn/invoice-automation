"use client";
import { useState } from "react";
import { money, parseMoney, suggestTransport, time, totals, type Addon } from "@/lib/domain";
import type { Result } from "@/lib/forms";
import { ActionForm } from "./ActionForm";

type Pkg = { id: number; name: string; hours: number; priceSen: number };
export function QuoteForm(p: {
  action: (fd: FormData) => Promise<Result>; approving: boolean; packages: Pkg[]; sets: { id: number; name: string; jobs: string[] }[]; mapsUrl: string;
  rates: { perKm: number; hour: number; backdrop: number; deposit: number };
  b: { id: string; state: string; startMin: number; packageId: number | null; priceSen: number; setId: number | null; extraHours: number; addons: Addon[]; discountSen: number; discountNote: string; transportSen: number; distanceKm: number | null };
}) {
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
  const needsTransport = b.state !== "Melaka" && transport.trim() === "";

  return (
    <ActionForm action={p.action} className="form" submit={p.approving ? "Approve" : "Save price and set"}
      confirm={needsTransport ? `Transport to ${b.state} is blank, so it will be free. Continue?` : undefined}>
      <input type="hidden" name="id" value={b.id} />
      <div className="grid2">
        <label>Package<select name="packageId" required value={pkg} onChange={(e) => setPkg(e.target.value)}>
          <option value="">Choose a package</option>
          {p.packages.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.hours} hours, {money(x.priceSen)}</option>)}
        </select></label>
        <label>Photobooth set<select name="setId" defaultValue={b.setId ?? ""}>
          <option value="">Choose a free set for me</option>
          {p.sets.map((x) => <option key={x.id} value={x.id}>{x.name}{x.jobs.length ? ` (${x.jobs.join(", ")})` : " (no other job)"}</option>)}
        </select></label>
      </div>
      <div className="grid2">
        <label>Extra hours, {money(rates.hour)} each<input name="extraHours" type="number" min={0} max={8} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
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
      {t && chosen && <p className="total" aria-live="polite"><span>{time(b.startMin)} to {time(b.startMin + (chosen.hours + xh) * 60)}</span>
        <span>Total <strong>{money(t.subtotal)}</strong></span><span>Balance after deposit <strong>{money(t.due)}</strong></span></p>}
    </ActionForm>
  );
}

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { BookingForm } from "@/components/BookingForm";
import { CopyButton } from "@/components/CopyButton";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { bookings, quotations } from "@/lib/db/schema";
import { DEPOSIT_SEN, date, money, quoteNo, time, today, totals, waLink, weekday } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { QUOTE_STATE, quoteMessage, quoteState } from "@/lib/quotes";
import { getSettings } from "@/lib/settings";
import * as act from "../../actions";

export default async function QuotationAdmin({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [qt] = await db().select().from(quotations).where(eq(quotations.id, id));
  if (!qt) notFound();
  const [s, pk] = await Promise.all([getSettings(), listPackages()]);
  const [booking] = qt.bookingId ? await db().select({ id: bookings.id, status: bookings.status }).from(bookings).where(eq(bookings.id, qt.bookingId)) : [];
  const d = qt.details, sn = qt.snapshot, t = totals(sn), state = quoteState(qt), [label, tone] = QUOTE_STATE[state];
  const text = quoteMessage(qt, s), wa = waLink(text, d.phone), pdf = `/q/${qt.token}`, hid = <input type="hidden" name="id" value={id} />;

  return <>
    <div className="head"><div><h1>{quoteNo(qt.number)}, {d.name}</h1>
      <p>{weekday(d.eventDate)}, {date(d.eventDate)}, {time(d.startMin)}{d.endMin ? ` to ${time(d.endMin)}` : ""}</p></div>
      <div className="actions"><span className={`pill ${tone}`}>{label}</span></div></div>
    <div className="cols">
      <div className="stack">
        {booking ? <section className="card next stack"><h2>The client accepted</h2>
          <p>This quotation is now a booking.</p><div className="actions"><Link className="btn" href={`/admin/bookings/${booking.id}`}>Open the booking</Link>
            <a className="btn secondary" href={pdf} target="_blank">Open PDF</a></div></section>
        : <>
          <section className="card next stack"><h2>Send to the client</h2>
            {state === "expired" && <p className="msg warn">This quotation expired on {date(qt.validUntil)}. Change &ldquo;Valid until&rdquo; below before sending it again.</p>}
            <div className="actions">{wa && <a className="btn wa" href={wa} target="_blank" rel="noreferrer">Send on WhatsApp</a>}<CopyButton text={text} label="Copy message" />
              <a className="btn secondary" href={pdf} target="_blank">Open PDF</a></div></section>
          <section className="card stack"><h2>The client accepted?</h2>
            <p className="hint">Makes a booking at the quoted price and picks a free set. It refuses if no set is free at that time.</p>
            <ActionForm className="form" action={act.acceptQuotation} submit="Make the booking" busy="Booking…">{hid}
              <fieldset><legend>Is the {money(sn.depositSen)} deposit in your bank account?</legend>
                <label className="option"><input type="radio" name="deposit" value="yes" required /><span><strong>Yes, create the invoice</strong><small>The date is confirmed straight away</small></span></label>
                <label className="option"><input type="radio" name="deposit" value="no" required /><span><strong>Not yet, hold the date</strong><small>Released after {s.holdHours} hours without a deposit</small></span></label>
              </fieldset></ActionForm></section>
          <details className="card"><summary>Edit client, event and price</summary>
            <BookingForm key={JSON.stringify([d, qt.quote])} mode="quote" id={id} action={act.saveQuotation} today={today()} endMin={d.endMin}
              packages={pk.filter((p) => p.active || p.id === qt.quote.packageId).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))}
              initial={{ name: d.name, phone: d.phone, category: d.category, venue: d.venue, state: d.state, eventDate: d.eventDate, startMin: d.startMin, setting: d.setting, notes: d.notes }}
              invoice={{ formId: randomUUID(), sets: [], holdHours: s.holdHours, rates: { perKm: s.ratePerKmSen, hour: s.extraHourSen, backdrop: s.backdropSen, deposit: DEPOSIT_SEN },
                priced: { packageId: qt.quote.packageId, priceSen: sn.priceSen, extraHours: qt.quote.extraHours, addons: sn.addons, discountSen: sn.discountSen, discountNote: sn.discountNote, transportSen: sn.transportSen, distanceKm: qt.quote.distanceKm } }} />
          </details>
        </>}
        <details className="card"><summary>Change quotation number or dates</summary>
          <ActionForm key={`${qt.number}-${qt.issuedOn}-${qt.validUntil}`} className="form" action={act.saveQuotationMeta} submit="Save" kind="secondary">{hid}
            <label>Quotation number<input name="number" required defaultValue={quoteNo(qt.number)} /></label>
            <div className="grid2"><label>Quotation date<input type="date" name="issuedOn" required defaultValue={qt.issuedOn} /></label>
              <label>Valid until<input type="date" name="validUntil" required defaultValue={qt.validUntil} /></label></div></ActionForm></details>
      </div>
      <div className="stack">
        <section className="card"><h2>Details</h2><dl className="facts">
          <dt>Phone</dt><dd><a href={waLink("", d.phone) ?? "#"} target="_blank" rel="noreferrer">{d.phone}</a></dd><dt>Venue</dt><dd>{d.venue}</dd><dt>State</dt><dd>{d.state}</dd>
          <dt>Event</dt><dd>{[d.category, d.setting.toLowerCase()].filter(Boolean).join(", ")}</dd>
          <dt>Issued</dt><dd>{date(qt.issuedOn)}</dd><dt>Valid until</dt><dd>{date(qt.validUntil)}</dd>{d.notes && <><dt>Notes</dt><dd>{d.notes}</dd></>}</dl></section>
        <section className="card"><h2>Price</h2><table className="price"><tbody>
          <tr><th scope="row">Package {sn.packageName}</th><td>{money(sn.priceSen)}</td></tr>
          {sn.addons.map((a, i) => <tr key={i}><th scope="row">{a.label}</th><td>{money(a.sen)}</td></tr>)}
          {sn.discountSen > 0 && <tr><th scope="row">{sn.discountNote || "Discount"}</th><td>{money(-sn.discountSen)}</td></tr>}
          <tr><th scope="row">Transport, {d.state}</th><td>{sn.transportSen ? money(sn.transportSen) : "Free"}</td></tr>
          <tr className="sum"><th scope="row">Total</th><td>{money(t.subtotal)}</td></tr>
          <tr><th scope="row">Deposit to lock the date</th><td>{money(sn.depositSen)}</td></tr>
          <tr className="sum"><th scope="row">Balance after deposit</th><td>{money(t.due)}</td></tr>
        </tbody></table></section>
        <ActionForm action={act.deleteQuotation} submit="Delete quotation" kind="danger" busy="Deleting…"
          confirm={`Delete ${quoteNo(qt.number)} for good?${booking ? " The booking it became stays." : ""} This can't be undone.`}>{hid}</ActionForm>
      </div>
    </div>
  </>;
}

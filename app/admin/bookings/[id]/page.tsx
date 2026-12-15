import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { BookingForm } from "@/components/BookingForm";
import { PaidPill, SetPill } from "@/components/BookingRows";
import { CopyButton } from "@/components/CopyButton";
import { PriceTable } from "@/components/PriceTable";
import { QuoteForm } from "@/components/QuoteForm";
import { requireAdmin } from "@/lib/auth";
import { releaseExpired } from "@/lib/bookings";
import { db } from "@/lib/db";
import { bookings, boothSets, invoices, packages, payments } from "@/lib/db/schema";
import { BACKDROPS, DEPOSIT_SEN, HOLDING, date, invoiceNo, money, planMove, time, today, totals, travelWarning, waLink, weekday } from "@/lib/domain";
import { calendarLink, calendarOn } from "@/lib/google";
import { holdText, messages } from "@/lib/messages";
import { getSettings } from "@/lib/settings";
import * as act from "../../actions";

function Send({ text, phone, label }: { text: string; phone: string; label: string }) {
  const href = waLink(text, phone);
  return <div className="actions">{href && <a className="btn wa" href={href} target="_blank" rel="noreferrer">{label}</a>}<CopyButton text={text} label="Copy message" /></div>;
}

export default async function BookingAdmin({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await releaseExpired();
  const [b] = await db().select().from(bookings).where(eq(bookings.id, id));
  if (!b) notFound();
  const s = await getSettings(), pk = await db().select().from(packages).orderBy(packages.hours), sets = await db().select().from(boothSets).orderBy(boothSets.id);
  const [inv] = await db().select().from(invoices).where(eq(invoices.bookingId, id));
  const pays = await db().select().from(payments).where(eq(payments.bookingId, id)).orderBy(desc(payments.createdAt));
  const others = await db().select().from(bookings).where(and(eq(bookings.eventDate, b.eventDate), inArray(bookings.status, [...HOLDING]), ne(bookings.id, id)));

  const p = pk.find((x) => x.id === b.packageId), paid = pays.some((x) => x.kind === "balance"), m = messages(b, s, p, inv, paid);
  const receipt = pays.find((x) => x.kind === "deposit" && x.receiptFile), due = totals(b).due;
  const km = (x: typeof b) => (x.state === "Melaka" ? 15 : x.distanceKm ?? 100);
  const warnings = b.setId && b.endMin ? others.filter((o) => o.setId === b.setId)
    .map((o) => travelWarning({ startMin: b.startMin, endMin: b.endMin!, km: km(b) }, { startMin: o.startMin, endMin: o.endMin!, km: km(o), name: o.name })).filter(Boolean) : [];
  const hid = <input type="hidden" name="id" value={id} />;
  const approving = b.status === "enquiry" || b.status === "expired", live = ["approved", "receipt_uploaded", "confirmed"].includes(b.status), closed = b.status === "cancelled" || b.status === "completed";
  const { name: _n, phone: _p, ...forQuote } = { ...b, tncText: null };
  const quote = <QuoteForm key={`${b.status}-${b.setId}-${b.state}-${b.startMin}-${b.endMin}`} action={approving ? act.approve : act.saveQuote} approving={approving}
    packages={pk.filter((x) => x.active || x.id === b.packageId).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))}
    sets={sets.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, jobs: others.filter((o) => o.setId === x.id).map((o) => `${time(o.startMin)} to ${time(o.endMin!)}, ${o.venue}`) }))}
    mapsUrl={`https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: "Cheng, Melaka", destination: `${b.venue}, ${b.state}`, travelmode: "driving" })}`}
    rates={{ perKm: s.ratePerKmSen, hour: s.extraHourSen, backdrop: s.backdropSen, deposit: approving ? DEPOSIT_SEN : b.depositSen }} b={forQuote} />;

  const setName = (x: number | null) => sets.find((k) => k.id === x)?.name;
  const moves = b.setId && b.endMin && b.status !== "completed" ? sets.filter((x) => x.active && x.id !== b.setId).map((x) => ({ ...x,
    swap: planMove({ setId: b.setId!, startMin: b.startMin, endMin: b.endMin! }, x.id, others.map((o) => ({ ...o, setId: o.setId!, endMin: o.endMin! })), s) })) : [];

  return <>
    <div className="head"><div><h1>{b.name}</h1><p>{weekday(b.eventDate)}, {date(b.eventDate)}, {time(b.startMin)}{b.endMin ? ` to ${time(b.endMin)}` : ""}</p></div><div className="actions">{b.setId && <SetPill id={b.setId} name={setName(b.setId)} />}<PaidPill b={b} full={paid || due <= 0} /></div></div>
    {warnings.map((w) => <p key={w} className="msg warn">{w}</p>)}
    {b.syncError && <div className="msg bad stack"><p>{b.syncError}</p>{b.status === "confirmed" && <ActionForm action={act.retryGoogle} submit="Try Google again" kind="secondary">{hid}</ActionForm>}</div>}
    <div className="cols">
      <div className="stack">
        {approving && <section className="card next"><h2>{b.status === "expired" ? "The hold ended. Approve again?" : "Set the price and approve"}</h2>{quote}
          <details style={{ marginTop: 16 }}><summary>No slot for this date?</summary><Send text={m.unavailable} phone={b.phone} label="Tell the client" /></details></section>}
        {b.status === "approved" && <section className="card next stack"><h2>Ask for the deposit</h2>
          <p>On hold until {b.holdExpiresAt && holdText(b.holdExpiresAt)}.</p><Send text={m.approved} phone={b.phone} label="Send on WhatsApp" />
          <details><summary>The client paid another way</summary><p className="hint" style={{ marginBottom: 12 }}>Use this if the receipt came through chat, or the booking already has an invoice.</p>
            <ActionForm className="form" action={act.depositReceived} submit="Deposit received" confirm={`Have you seen the ${money(b.depositSen)} in your bank account?`}>{hid}<label>Existing invoice number, if any<input name="existingNo" placeholder="INV-00113" /></label>
              <label>Invoice date<input type="date" name="issuedOn" defaultValue={today()} max={today()} /></label></ActionForm></details></section>}
        {b.status === "receipt_uploaded" && <section className="card next stack"><h2>Check the deposit</h2>
          <p>Look for {money(b.depositSen)} in your bank account. A screenshot alone isn&apos;t proof.</p>
          {receipt && <a href={`/admin/receipts/${receipt.id}`} target="_blank" rel="noreferrer">
            {receipt.receiptMime!.startsWith("image/") ? <img className="receipt" src={`/admin/receipts/${receipt.id}`} alt="Receipt from the client" /> : "Open the receipt (PDF)"}</a>}
          <div className="actions"><ActionForm action={act.depositReceived} submit="Deposit received" busy="Creating invoice…">{hid}</ActionForm>
            <ActionForm action={act.receiptNotOk} submit="Receipt isn't right" kind="secondary" confirm="Let the client upload again? The date stays on hold.">{hid}</ActionForm></div></section>}
        {b.status === "confirmed" && inv && <section className="card next stack"><h2>{invoiceNo(inv.number)}</h2>
          <Send text={m.invoice} phone={b.phone} label="Send invoice" />
          <div className="actions"><a className="btn secondary" href={`/i/${inv.token}`} target="_blank">Open PDF</a><a className="btn secondary" href="/admin/list">Share group list</a>
            {!calendarOn() && <a className="btn secondary" href={calendarLink(b)} target="_blank" rel="noreferrer">Add to Google Calendar</a>}</div>
          {calendarOn() && b.calendarSyncedAt && <p className="hint">Added to Google Calendar.</p>}
          <details><summary>Send a reminder</summary><Send text={m.reminder} phone={b.phone} label="Send reminder" /></details></section>}
        {closed && inv && <section className="card"><h2>{invoiceNo(inv.number)}{b.status === "cancelled" && " (cancelled)"}</h2><a className="btn secondary" href={`/i/${inv.token}`} target="_blank">Open PDF</a></section>}

        {!approving && b.status !== "cancelled" && <section className="card"><h2>Setup and guestbook</h2>
          <ActionForm className="form" action={act.saveExtras} submit="Save setup" kind="secondary">{hid}
            <div className="grid2"><label>Backdrop<select name="backdrop" defaultValue={b.backdrop}><option value="">Not chosen</option>{BACKDROPS.map((x) => <option key={x}>{x}</option>)}<option>New colour</option></select></label>
              <label>Photostrip template<input name="template" maxLength={200} defaultValue={b.template} /></label></div>
            <label>Guestbook design<input name="guestbookDesign" maxLength={200} defaultValue={b.guestbookDesign} /></label>
            <label className="check"><input type="checkbox" name="guestbookOrdered" defaultChecked={b.guestbookOrdered} /> Guestbook ordered</label></ActionForm></section>}
        {(live || (closed && inv)) && <details className="card"><summary>Change price, package or set</summary>{quote}</details>}
        {inv && <details className="card"><summary>Change invoice number or date</summary>
          <ActionForm key={`${inv.number}-${inv.issuedOn}`} className="form" action={act.editInvoice} submit="Save invoice" kind="secondary">{hid}
            <div className="grid2"><label>Invoice number<input name="number" required defaultValue={invoiceNo(inv.number)} /></label>
              <label>Invoice date<input type="date" name="issuedOn" required defaultValue={inv.issuedOn} /></label></div></ActionForm></details>}
        <details className="card"><summary>Edit client and event</summary><BookingForm key={`${b.eventDate}-${b.startMin}-${b.endMin}`} mode="edit" endMin={b.endMin} fixedHours={!approving} id={id} action={act.saveDetails} today={today()} packages={pk.filter((x) => x.active).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))}
          initial={{ name: b.name, phone: b.phone, category: b.category, venue: b.venue, state: b.state, eventDate: b.eventDate, startMin: b.startMin, setting: b.setting, notes: b.notes }} /></details>
      </div>
      <div className="stack">
        {moves.length > 0 && <section className="card stack"><h2>Photobooth set</h2>
          <p>{setName(b.setId)} is doing this job.</p>
          {moves.map((x) => x.swap ? <ActionForm key={`${b.setId}-${x.id}`} action={act.moveToSet} kind="secondary" submit={x.swap.length ? `Swap with ${x.name}` : `Give to ${x.name}`}
              confirm={x.swap.length ? `${x.name} is busy then. Swap sets with ${x.swap.map((o) => `${o.name} (${time(o.startMin)} to ${time(o.endMin)})`).join(" and ")}?` : undefined}>
              {hid}<input type="hidden" name="to" value={x.id} /><input type="hidden" name="swap" value={x.swap.map((o) => o.id).join()} />
              {x.swap.length > 0 && <p className="hint">{x.name} is doing {x.swap.map((o) => `${o.name}, ${time(o.startMin)} to ${time(o.endMin)}`).join(" and ")}.</p>}</ActionForm>
            : <p key={x.id} className="hint">{x.name} has other jobs too close to this time.</p>)}</section>}
        <section className="card"><h2>Details</h2><dl className="facts">
          <dt>Phone</dt><dd><a href={waLink("", b.phone) ?? "#"} target="_blank" rel="noreferrer">{b.phone}</a></dd><dt>Venue</dt><dd>{b.venue}</dd><dt>State</dt><dd>{b.state}</dd>
          <dt>Event</dt><dd>{[b.category, b.setting.toLowerCase()].filter(Boolean).join(", ") || "Not recorded"}</dd>{approving && p && <><dt>Wants</dt><dd>{p.name}{b.extraHours > 0 && `, ${b.extraHours} extra hour${b.extraHours > 1 ? "s" : ""}`}</dd></>}{b.notes && <><dt>Notes</dt><dd>{b.notes}</dd></>}</dl></section>
        {others.length > 0 && <section className="card"><h2>Same day</h2><ul>{others.map((o) => <li key={o.id}><a href={`/admin/bookings/${o.id}`}>{time(o.startMin)} to {time(o.endMin!)}</a>, {sets.find((x) => x.id === o.setId)?.name}, {o.venue}</li>)}</ul></section>}
        {(live || inv) && p && <section className="card"><h2>Price</h2><PriceTable b={b} packageName={p.name} /></section>}
        {(b.status === "confirmed" || b.status === "completed") && due > 0 && <section className="card"><h2>Balance</h2>
          {paid ? <div className="stack"><p className="msg good">{money(due)} paid.</p><ActionForm action={act.balanceUndo} submit="Undo" kind="secondary">{hid}</ActionForm></div>
            : <div className="stack"><p>{money(due)} due by {date(b.eventDate)}.</p><ActionForm action={act.balancePaid} submit="Balance received">{hid}</ActionForm></div>}</section>}
        {!closed && <ActionForm action={act.cancel} submit="Cancel booking" kind="danger" confirm={`Cancel ${b.name}'s booking? This frees the date${inv ? " and removes the calendar event" : ""}.`}>{hid}</ActionForm>}
        <ActionForm action={act.deleteBooking} submit={inv ? "Delete booking and invoice" : "Delete booking"} kind="danger" busy="Deleting…"
          confirm={`Delete ${b.name}'s booking${inv ? ` and ${invoiceNo(inv.number)}` : ""} for good? Its payments and receipts go too. This can't be undone.`}>{hid}</ActionForm>
      </div>
    </div>
  </>;
}

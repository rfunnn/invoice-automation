import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { uploadReceipt } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { CopyButton } from "@/components/CopyButton";
import { PriceTable } from "@/components/PriceTable";
import { Tnc } from "@/components/Tnc";
import { findByToken, paidIds } from "@/lib/bookings";
import { db } from "@/lib/db";
import { invoices, packages } from "@/lib/db/schema";
import { date, money, time, totals, waLink, weekday } from "@/lib/domain";
import { holdText } from "@/lib/messages";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Your booking | Istiadat Photobooth", robots: { index: false, follow: false } };

export default async function BookingPage({ params }: { params: Promise<{ token: string }> }) {
  const b = await findByToken((await params).token);
  if (!b) notFound();
  const s = await getSettings();
  const [p] = b.packageId ? await db().select().from(packages).where(eq(packages.id, b.packageId)) : [];
  const [inv] = await db().select().from(invoices).where(eq(invoices.bookingId, b.id));
  const paid = (await paidIds([b.id])).has(b.id);
  const wa = waLink(`Hi, I'm asking about my booking on ${date(b.eventDate)} (${b.name}).`, s.businessPhone);
  const text: Record<typeof b.status, [string, string]> = {
    enquiry: ["We've got your request", "We're checking your date and will send your price on WhatsApp. There's nothing to pay yet."],
    approved: ["Your date is available", `Pay the ${money(b.depositSen)} deposit and upload your receipt by ${b.holdExpiresAt ? holdText(b.holdExpiresAt) : "the agreed time"} to lock it.`],
    receipt_uploaded: ["We've got your receipt", "We'll check the payment and send your invoice on WhatsApp."],
    confirmed: ["Your date is locked", paid ? "Your balance is paid. See you at your event!" : `Please pay the balance of ${money(totals(b).due)} on or before your event.`],
    completed: ["Thank you", "We hope you enjoyed your photos."],
    expired: ["This hold has ended", "We didn't receive a deposit in time, so the date was released. It may still be free, so message us to check. Please don't pay until we confirm."],
    cancelled: ["This booking is cancelled", "Please message us if this is a mistake."],
  };
  const priced = ["approved", "receipt_uploaded", "confirmed", "completed"].includes(b.status);
  return (
    <main className="client">
      <img className="brand" src="/brand.png" alt="Istiadat" width={800} height={626} />
      <header><h1>{text[b.status][0]}</h1><p className="intro">{text[b.status][1]}</p></header>
      {inv && b.status !== "cancelled" && <a className="btn" href={`/i/${inv.token}`}>Open your invoice (PDF)</a>}
      <section><h2>Your event</h2>
        <dl className="facts">
          <dt>Name</dt><dd>{b.name}</dd>
          <dt>Date</dt><dd>{weekday(b.eventDate)}, {date(b.eventDate)}</dd>
          <dt>Time</dt><dd>{time(b.startMin)}{b.endMin ? ` to ${time(b.endMin)}` : ""}</dd>
          <dt>Venue</dt><dd>{b.venue}, {b.state}</dd>
        </dl></section>
      {priced && p && <section><h2>Price</h2><PriceTable b={b} packageName={p.name} /></section>}
      {b.status === "approved" && <>
        <section className="bank"><h2>Pay the deposit</h2><div>
          {s.bankAccountNo ? <>
            <dl className="facts"><dt>Amount</dt><dd>{money(b.depositSen)}</dd><dt>Bank</dt><dd>{s.bankName}</dd><dt>Account name</dt><dd>{s.bankAccountName}</dd></dl>
            <div className="acct"><span className="num">{s.bankAccountNo}</span><CopyButton text={s.bankAccountNo.replace(/\D/g, "")} label="Copy number" /></div>
          </> : !s.bankQr && <p>Please message us on WhatsApp for our bank details.</p>}
          {s.bankQr && <div className="pay-qr"><img className="qr" src={`/api/bank-qr?booking=${b.token}&v=${s.bankQr}`} alt={`DuitNow QR${s.bankAccountName && ` for ${s.bankAccountName}`}`} width={220} />
            <p><strong>Or scan with your banking app</strong><br />Enter {money(b.depositSen)} as the amount.</p>
            <p className="hint">On this phone? <a href={`/api/bank-qr?booking=${b.token}&v=${s.bankQr}`} download="istiadat-qr">Save the QR image</a>, then open it from your banking app.</p></div>}
        </div></section>
        <section><h2>Terms and conditions</h2><div className="tnc" tabIndex={0} role="region" aria-label="Terms and conditions"><Tnc text={`${s.bookingTnc}\n## Syarat invois\n${s.invoiceTnc}`} /></div></section>
        <section><h2>Upload your receipt</h2>
          <ActionForm className="form" action={uploadReceipt.bind(null, b.token)} submit="Send receipt" busy="Uploading…">
            <label>Receipt (photo, screenshot or PDF, up to 8 MB)<input type="file" name="receipt" required accept="image/jpeg,image/png,image/webp,application/pdf" /></label>
            <label className="agree"><input type="checkbox" name="agree" required /><span>I have read and agree to the terms and conditions, including that the deposit is non-refundable if I cancel.</span></label>
          </ActionForm></section>
      </>}
      <footer>{wa && <a href={wa}>Message us on WhatsApp</a>}</footer>
    </main>
  );
}

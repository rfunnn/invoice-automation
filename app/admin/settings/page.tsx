import type { InputHTMLAttributes } from "react";
import { ActionForm } from "@/components/ActionForm";
import { requireAdmin } from "@/lib/auth";
import { DEPOSIT_SEN, money } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { calendarOn, sheetOn } from "@/lib/google";
import { getSettings } from "@/lib/settings";
import { saveBankQr, savePackages, saveSettings } from "../actions";

const F = ({ n, l, v, ...r }: { n: string; l: string; v: string | number } & InputHTMLAttributes<HTMLInputElement>) => <label>{l}<input name={n} defaultValue={v} {...r} /></label>;
const T = ({ n, l, v, rows }: { n: string; l: string; v: string; rows: number }) => <label>{l}<textarea name={n} rows={rows} defaultValue={v} /></label>;
const On = ({ x }: { x: boolean }) => <span className={`pill ${x ? "good" : "warn"}`}>{x ? "On" : "Not set up"}</span>;

export default async function SettingsPage() {
  await requireAdmin();
  const s = await getSettings(), pk = await listPackages();
  return <>
    <h1>Settings</h1>
    <section className="card"><h2>Connections</h2>
      <p className="actions">Google Calendar <On x={calendarOn()} /> Google Sheets <On x={sheetOn()} /></p>
      <p className="hint" style={{ marginTop: 10 }}>These are set on the server. The steps are in README.md.</p></section>
    <ActionForm action={saveSettings} className="form card" submit="Save settings">
      <h2>Bank account for deposits</h2>
      <div className="grid2"><F n="bankName" l="Bank" v={s.bankName} /><F n="bankAccountNo" l="Account number" v={s.bankAccountNo} inputMode="numeric" /></div>
      <F n="bankAccountName" l="Account name" v={s.bankAccountName} />
      <h2>Prices</h2>
      <p className="hint">The deposit is always {money(DEPOSIT_SEN)}.</p>
      <F n="ratePerKmSen" l="Suggested transport, RM per km, one way" v={(s.ratePerKmSen / 100).toFixed(2)} />
      <div className="grid2"><F n="extraHourSen" l="Extra hour (RM)" v={s.extraHourSen / 100} /><F n="backdropSen" l="New backdrop colour (RM)" v={s.backdropSen / 100} /></div>
      <h2>Booking rules</h2>
      <div className="grid2"><F n="gapHours" l="Hours needed between two jobs on one set" v={s.gapMin / 60} type="number" step="0.5" min={0} max={12} /><F n="maxJobs" l="Most jobs per set in a day" v={s.maxJobs} type="number" min={1} max={5} /></div>
      <div className="grid2"><F n="holdHours" l="Hours to hold a date without a deposit" v={s.holdHours} type="number" min={1} max={720} /><F n="nextInvoiceNo" l="Next invoice number" v={s.nextInvoiceNo} type="number" min={1} /></div>
      <div className="grid2"><F n="quoteValidDays" l="Days a quotation stays valid" v={s.quoteValidDays} type="number" min={1} max={365} /><F n="nextQuoteNo" l="Next quotation number" v={s.nextQuoteNo} type="number" min={1} /></div>
      <h2>Invoice header</h2>
      <F n="businessName" l="Business name" v={s.businessName} />
      <div className="grid2"><F n="businessPhone" l="Phone" v={s.businessPhone} /><F n="businessEmail" l="Email" v={s.businessEmail} /></div>
      <h2>WhatsApp messages</h2>
      <p className="hint">These fill themselves in: {"{name} {date} {time} {venue} {package} {total} {deposit} {balance} {hold} {link} {invoice} {invoiceLink}"}. The quotation message also has {"{quote} {quoteLink} {validUntil}"}.</p>
      <T n="msgQuote" l="Quotation" v={s.msgQuote} rows={10} />
      <T n="msgApproved" l="Date available, asks for deposit" v={s.msgApproved} rows={9} /><T n="msgInvoice" l="Deposit received, with invoice" v={s.msgInvoice} rows={9} />
      <T n="msgReminder" l="Reminder before the event" v={s.msgReminder} rows={7} /><T n="msgUnavailable" l="Date not available" v={s.msgUnavailable} rows={3} />
      <h2>Terms and conditions</h2>
      <p className="hint">One point per line. Start a line with ## for a heading and put ** around bold words.</p>
      <T n="bookingTnc" l="Shown before the client pays" v={s.bookingTnc} rows={12} /><T n="invoiceTnc" l="Shown before payment and printed on the invoice" v={s.invoiceTnc} rows={10} />
    </ActionForm>
    <section className="card stack"><h2>Bank QR for deposits</h2>
      {s.bankQr ? <img className="qr" src={`/api/bank-qr?v=${s.bankQr}`} alt="Your payment QR" width={220} /> : <p className="hint">No QR yet. Clients see only the account number.</p>}
      <ActionForm key={s.bankQr} action={saveBankQr} className="form" submit={s.bankQr ? "Replace QR" : "Save QR"} busy="Uploading…">
        <label>QR image (JPG, PNG or WebP)<input type="file" name="qr" required accept="image/jpeg,image/png,image/webp" /></label></ActionForm>
      {s.bankQr && <ActionForm action={saveBankQr} submit="Remove QR" kind="danger" confirm="Remove the QR from the deposit page?"><input type="hidden" name="remove" value="yes" /></ActionForm>}
    </section>
    <ActionForm action={savePackages} className="form card" submit="Save packages">
      <h2>Packages</h2>
      {pk.map((p) => <fieldset key={p.id} className="stack"><legend>{p.hours} hours</legend>
        <div className="grid2"><F n={`name${p.id}`} l="Name" v={p.name} /><F n={`price${p.id}`} l="Price (RM)" v={p.priceSen / 100} /></div>
        <T n={`inc${p.id}`} l="Inclusions, one per line" v={p.inclusions.join("\n")} rows={8} />
        <label className="check"><input type="checkbox" name={`active${p.id}`} defaultChecked={p.active} /> Offer this package</label></fieldset>)}
    </ActionForm>
  </>;
}

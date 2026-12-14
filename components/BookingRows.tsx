import Link from "next/link";
import type { Booking } from "@/lib/db/schema";
import { date, invoiceNo, money, time, totals, weekday } from "@/lib/domain";
export const STATUS: Record<Booking["status"], [string, string]> = {
  enquiry: ["New enquiry", "warn"], approved: ["Waiting for deposit", ""], receipt_uploaded: ["Check receipt", "warn"], confirmed: ["Confirmed", "good"],
  completed: ["Completed", ""], expired: ["Hold ended", "bad"], cancelled: ["Cancelled", "bad"],
};
/** The photobooth set doing the job. Each set keeps its own colour. */
export function SetPill({ id, name }: { id: number; name?: string }) { return <span className={`pill set-${id % 2 ? "a" : "b"}`}>{name}</span>; }
export function Pill({ status }: { status: Booking["status"] }) { return <span className={`pill ${STATUS[status][1]}`}>{STATUS[status][0]}</span>; }
/** Sold bookings show only how much has been paid. Anything else shows where it has got to. */
export function PaidPill({ b, full }: { b: Booking; full: boolean }) {
  if (b.status !== "confirmed" && b.status !== "completed") return <Pill status={b.status} />;
  return <span className={`pill ${full ? "good" : "warn"}`}>{full ? "Full payment" : "Deposit"}</span>;
}
export function BookingRows({ rows, paid, sets, empty, showStatus = true, invoices }: { rows: Booking[]; paid: Set<string>; sets: Map<number, string>; empty: string; showStatus?: boolean;
  /** Invoice numbers by booking id. Adds an invoice column. */
  invoices?: Map<string, number> }) {
  if (!rows.length) return <p className="hint" style={{ marginTop: 8 }}>{empty}</p>;
  return <ul className={invoices ? "rows with-inv" : "rows"}>{rows.map((b) => (
    <li key={b.id}><Link href={`/admin/bookings/${b.id}`}>
      <span className="num"><strong>{date(b.eventDate)}</strong><br /><small>{weekday(b.eventDate)}</small></span>
      {invoices && <span className="inv num">{invoices.has(b.id) ? invoiceNo(invoices.get(b.id)!) : <small>No invoice</small>}</span>}
      <span className="set">{b.setId && <SetPill id={b.setId} name={sets.get(b.setId)} />}</span>
      <span className="who"><strong>{b.name}</strong>, {b.venue}<small>{time(b.startMin)}{b.endMin ? ` to ${time(b.endMin)}` : ""}, {b.state}</small></span>
      <span className="flags">
        {showStatus && <PaidPill b={b} full={paid.has(b.id)} />}
        {b.status === "confirmed" && !paid.has(b.id) && totals(b).due > 0 && <span className="pill">{money(totals(b).due)} due</span>}
        {b.status === "confirmed" && !b.guestbookOrdered && <span className="pill warn">Guestbook not ordered</span>}
        {b.syncError && <span className="pill bad">Google problem</span>}
      </span>
    </Link></li>
  ))}</ul>;
}

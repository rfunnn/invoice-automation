import { date, fill, invoiceNo, money, time, totals, weekday } from "./domain";
import type { Booking, Invoice, Package } from "./db/schema";
import type { Settings } from "./settings";

export function messages(b: Booking, s: Settings, p?: Package, inv?: Invoice, balancePaid = false) {
  const t = totals(b), url = process.env.APP_URL;
  const vars = {
    name: b.name, date: `${date(b.eventDate)} ${weekday(b.eventDate)}`,
    time: time(b.startMin) + (b.endMin ? `-${time(b.endMin)}` : ""), venue: b.venue,
    package: p ? `${p.name}, ${p.hours + b.extraHours} hours` : "", total: money(t.subtotal), deposit: money(b.depositSen),
    balance: balancePaid ? "Paid, thank you" : money(t.due), link: `${url}/b/${b.token}`,
    hold: b.holdExpiresAt ? holdText(b.holdExpiresAt) : "",
    invoice: inv ? invoiceNo(inv.number) : "", invoiceLink: inv ? `${url}/i/${inv.token}` : "",
  };
  return {
    approved: fill(s.msgApproved, vars), invoice: fill(s.msgInvoice, vars),
    reminder: fill(s.msgReminder, vars), unavailable: fill(s.msgUnavailable, vars),
  };
}
export const holdText = (d: Date) =>
  d.toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

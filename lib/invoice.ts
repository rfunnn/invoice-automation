import { date, invoiceNo, time, totals, weekday, type Addon } from "./domain";
import type { Booking, Package } from "./db/schema";
import type { Settings } from "./settings";

/** Everything printed on an invoice, frozen so later price or T&C edits don't alter old invoices. */
export type InvoiceSnapshot = {
  business: { name: string; phone: string; email: string };
  client: { name: string; venue: string; state: string; phone: string };
  eventDate: string;
  packageName: string;
  inclusions: string[];
  priceSen: number;
  time: string;
  addons: Addon[];
  discountSen: number;
  discountNote: string;
  transportSen: number;
  depositSen: number;
  tnc: string;
};

export type Snapshotted = Pick<Booking, "name" | "venue" | "state" | "phone" | "eventDate" | "priceSen" | "startMin" | "endMin"
  | "addons" | "discountSen" | "discountNote" | "transportSen" | "depositSen">;
export function buildSnapshot(b: Snapshotted, p: Package, s: Settings): InvoiceSnapshot {
  return {
    business: { name: s.businessName, phone: s.businessPhone, email: s.businessEmail },
    client: { name: b.name, venue: b.venue, state: b.state, phone: b.phone },
    eventDate: b.eventDate,
    packageName: p.name,
    inclusions: [...p.inclusions, `${p.hours} hours coverage`],
    priceSen: b.priceSen,
    time: `${time(b.startMin)} till ${time(b.endMin!)}`.toUpperCase(),
    addons: b.addons,
    discountSen: b.discountSen,
    discountNote: b.discountNote,
    transportSen: b.transportSen,
    depositSen: b.depositSen,
    tnc: s.invoiceTnc,
  };
}

/** e.g. INV-00111_AISYAH_SHAH_ALAM.pdf, or QUO-00001_... with quoteNo. */
export function invoiceFilename(n: number, s: InvoiceSnapshot, label = invoiceNo) {
  const clean = (v: string) => v.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  const place = clean(s.client.venue.split(/[,@]/).pop() ?? "");
  return [label(n), clean(s.client.name), place].filter(Boolean).join("_").slice(0, 100) + ".pdf";
}
export const invoiceTotals = (s: InvoiceSnapshot) => totals(s);
export const lockDate = (s: InvoiceSnapshot) => `${date(s.eventDate)} ${weekday(s.eventDate)}`;

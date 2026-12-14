import { and, between, eq, inArray } from "drizzle-orm";
import { paidIds } from "./bookings";
import { db } from "./db";
import { bookings, invoices } from "./db/schema";
import { totals } from "./domain";

export type MonthSales = { month: string; count: number; sen: number; packages: Map<string, { count: number; sen: number }> };

/** Sales by the month the invoice was issued. Cancelled bookings don't count. */
export async function yearSales(year: number): Promise<MonthSales[]> {
  const months: MonthSales[] = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, "0")}`, count: 0, sen: 0, packages: new Map() }));
  const rows = await db().select({ b: bookings, issuedOn: invoices.issuedOn, snapshot: invoices.snapshot }).from(invoices)
    .innerJoin(bookings, eq(bookings.id, invoices.bookingId))
    .where(and(between(invoices.issuedOn, `${year}-01-01`, `${year}-12-31`), inArray(bookings.status, ["confirmed", "completed"])));
  for (const r of rows) {
    const m = months[Number(r.issuedOn.slice(5, 7)) - 1], sen = totals(r.b).subtotal, name = r.snapshot.packageName;
    const p = m.packages.get(name) ?? { count: 0, sen: 0 };
    m.packages.set(name, { count: p.count + 1, sen: p.sen + sen });
    m.count++; m.sen += sen;
  }
  return months;
}

/** Balances still unpaid on every confirmed booking, whatever month it was sold. */
export async function outstanding() {
  const rows = await db().select().from(bookings).where(eq(bookings.status, "confirmed")), paid = await paidIds(rows.map((b) => b.id));
  const due = rows.filter((b) => !paid.has(b.id)).map((b) => totals(b).due).filter((n) => n > 0);
  return { count: due.length, sen: due.reduce((a, n) => a + n, 0) };
}

/** Full value of every confirmed and completed booking, in any year, whether or not the balance is paid yet. */
export async function totalRevenue() {
  const rows = await db().select().from(bookings).where(inArray(bookings.status, ["confirmed", "completed"]));
  return { count: rows.length, sen: rows.reduce((n, b) => n + totals(b).subtotal, 0) };
}

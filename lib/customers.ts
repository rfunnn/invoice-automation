import { desc, inArray } from "drizzle-orm";
import { paidIds } from "./bookings";
import { db } from "./db";
import { bookings } from "./db/schema";
import { totals, waNumber } from "./domain";

export type Customer = { key: string; name: string; otherNames: string[]; phone: string; count: number; totalSen: number; owedSen: number; lastEvent: string };

/** Everyone with a confirmed or completed booking. The same phone number is the same customer. */
export async function listCustomers(): Promise<Customer[]> {
  const rows = await db().select().from(bookings).where(inArray(bookings.status, ["confirmed", "completed"])).orderBy(desc(bookings.eventDate));
  const paid = await paidIds(rows.map((b) => b.id)), all = new Map<string, Customer>();
  for (const b of rows) {
    const key = waNumber(b.phone) ?? b.phone, t = totals(b);
    const c = all.get(key) ?? { key, name: b.name, otherNames: [], phone: b.phone, count: 0, totalSen: 0, owedSen: 0, lastEvent: b.eventDate };
    if (b.name !== c.name && !c.otherNames.includes(b.name)) c.otherNames.push(b.name);
    c.count++; c.totalSen += t.subtotal;
    if (b.status === "confirmed" && !paid.has(b.id)) c.owedSen += Math.max(0, t.due);
    all.set(key, c);
  }
  return [...all.values()];
}

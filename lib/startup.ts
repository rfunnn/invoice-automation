import path from "node:path";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { completePast, paidIds, releaseExpired, upcoming } from "./bookings";
import { db } from "./db";
import { appSettings, bookings } from "./db/schema";
import { addDays, date, hourNow, money, time, today, totals } from "./domain";
import { notify } from "./telegram";

export const runMigrations = () => migrate(db(), { migrationsFolder: path.join(process.cwd(), "drizzle") });

/** Morning summary for the owner, or null when there is nothing to say. */
export async function buildDigest(day = today()) {
  const soon = await upcoming(day, addDays(day, 14)), paid = await paidIds(soon.map((b) => b.id));
  const line = (b: (typeof soon)[number]) => `• ${date(b.eventDate)} ${time(b.startMin)}-${time(b.endMin!)}, ${b.name}, ${b.venue}`;
  const next = soon.filter((b) => b.eventDate <= addDays(day, 1));
  const owing = soon.filter((b) => b.eventDate <= addDays(day, 3) && !paid.has(b.id) && totals(b).due > 0);
  const books = soon.filter((b) => !b.guestbookOrdered);
  const open = await db().select({ status: bookings.status }).from(bookings).where(or(eq(bookings.status, "enquiry"), eq(bookings.status, "receipt_uploaded")));
  const enquiries = open.filter((o) => o.status === "enquiry").length, receipts = open.length - enquiries;
  const parts = [
    next.length && `Today and tomorrow:\n${next.map(line).join("\n")}`,
    owing.length && `Balance not paid, event within 3 days:\n${owing.map((b) => `${line(b)}: ${money(totals(b).due)}`).join("\n")}`,
    books.length && `Guestbook not ordered, event within 14 days:\n${books.map(line).join("\n")}`,
    receipts && `Receipts to check: ${receipts}`,
    enquiries && `Enquiries to answer: ${enquiries}`,
  ].filter(Boolean);
  return parts.length ? `${parts.join("\n\n")}\n\n${process.env.APP_URL}/admin` : null;
}

export async function runJobs() {
  const released = await releaseExpired();
  if (released.length) await notify(`Date released, no deposit received:\n${released.map((b) => `• ${b.name}, ${date(b.eventDate)}`).join("\n")}`);
  await completePast();
  if (hourNow() >= 8) {
    // Claiming the day in one statement means a restart can't send the summary twice.
    const claimed = await db().update(appSettings).set({ lastDigestOn: today() })
      .where(and(eq(appSettings.id, 1), or(isNull(appSettings.lastDigestOn), lt(appSettings.lastDigestOn, today())))).returning({ id: appSettings.id });
    const text = claimed.length ? await buildDigest() : null;
    if (text) await notify(text);
  }
}

export async function start() {
  await runMigrations();
  const g = globalThis as unknown as { __jobs?: NodeJS.Timeout };
  clearInterval(g.__jobs);
  g.__jobs = setInterval(() => runJobs().catch((e) => console.error("Scheduled jobs failed:", e)), 10 * 60_000);
}

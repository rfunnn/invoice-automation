import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { activeSets, jobsOn, lockDay, token } from "./bookings";
import { db } from "./db";
import { appSettings, bookings, invoices, packages, payments } from "./db/schema";
import { freeSets, invoiceNo, today, type Job } from "./domain";
import { UserError } from "./errors";
import { buildSnapshot } from "./invoice";
import { getSettings } from "./settings";
import { readSales, type SheetRow } from "./sheet";

export type ImportLine = { invoice: string; name: string; notes: string[] };
export type ImportReport = { saved: boolean; added: number; addedSen: number; updated: ImportLine[]; same: number; skipped: ImportLine[]; check: ImportLine[] };

/**
 * Copies the Sales tab into the app, matching rows by invoice number so running it again never makes duplicates.
 * For an invoice already here it only corrects the invoice date, adds a missing deposit and marks the balance paid. Without save, it only reports.
 */
export async function importSales(cells: string[][], save: boolean): Promise<ImportReport> {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('import'))`);
    const s = await getSettings(tx), packs = await tx.select().from(packages).orderBy(asc(packages.id)), now = today();
    const read = readSales(cells, packs, { today: now, extraHourSen: s.extraHourSen });
    if (!read) throw new UserError("This doesn't look like the Sales tab. Open that tab first, then download it as CSV.");
    const line = (r: { no: number; name: string }, notes: string[]): ImportLine => ({ invoice: r.no ? invoiceNo(r.no) : "No number", name: r.name, notes });
    const out: ImportReport = { saved: save, added: 0, addedSen: 0, updated: [], same: 0, skipped: read.bad.map((b) => line(b, [b.problem])), check: [] };

    const nos = read.good.map((r) => r.no);
    const have = new Map((nos.length ? await tx.select({ inv: invoices, b: bookings }).from(invoices).innerJoin(bookings, eq(bookings.id, invoices.bookingId))
      .where(inArray(invoices.number, nos)) : []).map((x) => [x.inv.number, x]));
    const balance = new Set((have.size ? await tx.select({ id: payments.bookingId }).from(payments)
      .where(and(eq(payments.kind, "balance"), inArray(payments.bookingId, [...have.values()].map((x) => x.b.id)))) : []).map((x) => x.id));
    const pay = (bookingId: string, kind: "deposit" | "balance", amountSen: number) =>
      tx.insert(payments).values({ bookingId, kind, amountSen, verifiedAt: new Date() }).onConflictDoNothing();

    const fresh: SheetRow[] = [];
    for (const r of read.good) {
      const old = have.get(r.no);
      if (!old) { fresh.push(r); continue; }
      if (old.b.phone !== r.phone && old.b.eventDate !== r.eventDate) { out.skipped.push(line(r, ["This invoice number belongs to a different booking in the app."])); continue; }
      const notes: string[] = [], settle = r.paid && old.b.status === "confirmed" && !balance.has(old.b.id);
      if (old.inv.issuedOn !== r.issuedOn) {
        notes.push("Invoice date corrected.");
        if (save) await tx.update(invoices).set({ issuedOn: r.issuedOn }).where(eq(invoices.id, old.inv.id));
      }
      // Rows first imported without a deposit amount.
      if (!r.paid && r.depositSen && !old.b.depositSen && old.b.status === "confirmed" && !balance.has(old.b.id)) {
        notes.push("Deposit recorded.");
        if (save) {
          await tx.update(bookings).set({ depositSen: r.depositSen }).where(eq(bookings.id, old.b.id));
          await tx.update(invoices).set({ snapshot: { ...old.inv.snapshot, depositSen: r.depositSen } }).where(eq(invoices.id, old.inv.id));
          await pay(old.b.id, "deposit", r.depositSen);
        }
      }
      if (settle) {
        notes.push("Balance marked as paid.");
        if (save) {
          await pay(old.b.id, "balance", r.totalSen - old.b.depositSen);
          if (old.b.eventDate < now) await tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, old.b.id));
        }
      }
      if (notes.length) out.updated.push(line(r, notes)); else out.same++;
    }

    // Earliest first within a day, so each set takes the next job it can reach.
    fresh.sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startMin - b.startMin);
    const sets = await activeSets(tx);
    let day = "", jobs: Job[] = [];
    for (const r of fresh) {
      if (r.eventDate !== day) { day = r.eventDate; await lockDay(tx, day); jobs = await jobsOn(tx, day); }
      let setId = freeSets(sets, jobs, r.startMin, r.endMin, s)[0];
      if (!setId) {
        // These were agreed before the app's gap rule, so a short gap is allowed. A real overlap is not.
        setId = freeSets(sets, jobs, r.startMin, r.endMin, { gapMin: 0, maxJobs: 99 })[0];
        if (!setId) { out.skipped.push(line(r, ["Every set already has a job at this time."])); continue; }
        r.warnings.push("There is little time between this and another job on the same set.");
      }
      jobs.push({ setId, startMin: r.startMin, endMin: r.endMin });
      out.added++; out.addedSen += r.totalSen;
      if (r.warnings.length) out.check.push(line(r, r.warnings));
      if (!save) continue;
      const { no, issuedOn, totalSen, paid, warnings: _, ...details } = r;
      const [b] = await tx.insert(bookings).values({
        ...details, setId, token: token(), status: paid && r.eventDate < now ? "completed" : "confirmed",
        category: "", setting: "", // The sheet doesn't record these.
        sheetSyncedAt: new Date(), // Already in the sheet, so never add a row for it.
      }).returning();
      if (r.depositSen) await pay(b.id, "deposit", r.depositSen);
      if (paid) await pay(b.id, "balance", totalSen - r.depositSen);
      await tx.insert(invoices).values({ number: no, token: token(), bookingId: b.id, issuedOn, snapshot: buildSnapshot(b, packs.find((p) => p.id === r.packageId)!, s) });
    }
    if (save && nos.length) await tx.update(appSettings).set({ nextInvoiceNo: sql`greatest(${appSettings.nextInvoiceNo}, ${Math.max(...nos) + 1})` }).where(eq(appSettings.id, 1));
    for (const l of [out.check, out.skipped, out.updated]) l.sort((a, b) => a.invoice.localeCompare(b.invoice));
    return out;
  });
}

"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import * as B from "@/lib/bookings";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { appSettings, packages } from "@/lib/db/schema";
import { BACKDROPS, parseMoney } from "@/lib/domain";
import { UserError } from "@/lib/errors";
import { attempt, detailsSchema, listPackages, parse, quoteSchema, type Result } from "@/lib/forms";
import { getSettings, settingsSchema } from "@/lib/settings";

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
/** Shared by every booking action: checks the login and the id, then refreshes the screens. */
async function onBooking(fd: FormData, fn: (id: string) => Promise<Result>) {
  await requireAdmin();
  return attempt(async () => {
    const id = str(fd, "id");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError("Booking not found.");
    const r = await fn(id);
    revalidatePath("/admin", "layout");
    return r;
  });
}

export async function addBooking(fd: FormData) {
  await requireAdmin();
  return attempt(async () => { const b = await B.createEnquiry(parse(detailsSchema, fd), false); redirect(`/admin/bookings/${b.id}`); });
}
export async function approve(fd: FormData) { return onBooking(fd, async (id) => { await B.saveQuote(id, parse(quoteSchema, fd), true); }); }
export async function saveQuote(fd: FormData) { return onBooking(fd, async (id) => { await B.saveQuote(id, parse(quoteSchema, fd), false); return { ok: "Saved." }; }); }
export async function saveDetails(fd: FormData) { return onBooking(fd, async (id) => { await B.updateDetails(id, parse(detailsSchema, fd)); return { ok: "Saved." }; }); }
export async function depositReceived(fd: FormData) {
  return onBooking(fd, async (id) => {
    const raw = str(fd, "existingNo"), no = raw.match(/^(?:inv-?)?0*([1-9]\d{0,6})$/i)?.[1];
    if (raw && !no) throw new UserError("Enter the invoice number like INV-00111, or leave it blank.");
    await B.confirmDeposit(id, no ? Number(no) : null);
  });
}
export async function receiptNotOk(fd: FormData) { return onBooking(fd, B.rejectReceipt); }
export async function balancePaid(fd: FormData) { return onBooking(fd, B.markBalancePaid); }
export async function balanceUndo(fd: FormData) { return onBooking(fd, B.undoBalancePaid); }
export async function cancel(fd: FormData) { return onBooking(fd, B.cancelBooking); }
export async function retryGoogle(fd: FormData) { return onBooking(fd, B.syncGoogle); }
export async function saveExtras(fd: FormData) {
  return onBooking(fd, async (id) => {
    const backdrop = str(fd, "backdrop");
    await B.saveExtras(id, {
      backdrop: BACKDROPS.includes(backdrop) || backdrop === "New colour" ? backdrop : "", template: str(fd, "template"),
      guestbookDesign: str(fd, "guestbookDesign"), guestbookOrdered: fd.get("guestbookOrdered") === "on",
    });
    return { ok: "Saved." };
  });
}

export async function saveSettings(fd: FormData) {
  await requireAdmin();
  return attempt(async () => {
    const raw: Record<string, unknown> = Object.fromEntries(fd);
    for (const k of ["depositSen", "ratePerKmSen", "extraHourSen", "backdropSen"]) {
      const n = parseMoney(str(fd, k));
      if (n === null) throw new UserError("Amounts must look like 150 or 0.70.");
      raw[k] = n;
    }
    raw.gapMin = Math.round(Number(fd.get("gapHours")) * 60);
    const r = settingsSchema.safeParse(raw);
    if (!r.success) throw new UserError(`Please check this setting: ${r.error.issues[0].path.join(".")}.`);
    const next = Number(str(fd, "nextInvoiceNo")), now = await getSettings();
    if (!Number.isInteger(next) || next < 1 || next > 9_999_999) throw new UserError("The next invoice number must be a whole number.");
    await db().update(appSettings).set({ data: r.data, ...(next !== now.nextInvoiceNo && { nextInvoiceNo: next }) }).where(eq(appSettings.id, 1));
    revalidatePath("/", "layout");
    return { ok: "Settings saved." };
  });
}
export async function savePackages(fd: FormData) {
  await requireAdmin();
  return attempt(async () => {
    const list = await listPackages();
    await db().transaction(async (tx) => {
      for (const p of list) {
        const name = str(fd, `name${p.id}`, 40), price = parseMoney(str(fd, `price${p.id}`));
        const inclusions = str(fd, `inc${p.id}`, 3000).split("\n").map((l) => l.trim()).filter(Boolean);
        if (!name || !price || !inclusions.length) throw new UserError(`Check the name, price and inclusions for ${p.name}.`);
        await tx.update(packages).set({ name, priceSen: price, inclusions, active: fd.get(`active${p.id}`) === "on" }).where(eq(packages.id, p.id));
      }
    });
    revalidatePath("/", "layout");
    return { ok: "Packages saved. Existing bookings keep their agreed price." };
  });
}

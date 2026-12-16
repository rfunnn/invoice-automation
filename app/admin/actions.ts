"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import * as B from "@/lib/bookings";
import * as Q from "@/lib/quotes";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { appSettings, packages } from "@/lib/db/schema";
import { BACKDROPS, isDate, parseMoney, today } from "@/lib/domain";
import { UserError } from "@/lib/errors";
import { attempt, detailsSchema, listPackages, parse, quoteSchema, type Result } from "@/lib/forms";
import { readSalesTab, sheetOn } from "@/lib/google";
import { importSales, type ImportReport } from "@/lib/import";
import { parseCsv } from "@/lib/sheet";
import { removeUpload, saveQr } from "@/lib/receipts";
import { getSettings, settingsSchema } from "@/lib/settings";

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
/** Shared by every booking action: checks the login and the id, then refreshes the screens. */
async function onBooking(fd: FormData, fn: (id: string) => Promise<Result>) {
  await requireAdmin();
  return attempt(async () => {
    const id = str(fd, "id");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError("Booking not found.");
    const r = await fn(id);
    revalidatePath("/", "layout");
    return r;
  });
}

function paidFrom(fd: FormData): B.Paid {
  const raw = str(fd, "existingNo"), no = raw.match(/^(?:inv-?)?0*([1-9]\d{0,6})$/i)?.[1], issuedOn = str(fd, "issuedOn") || today();
  if (raw && !no) throw new UserError("Enter the invoice number like INV-00113, or leave it blank.");
  if (!isDate(issuedOn) || issuedOn > today()) throw new UserError("The invoice date can't be in the future.");
  return { existingNo: no ? Number(no) : null, issuedOn };
}

/** One form for a booking arranged by chat: creates the invoice, or only holds the date. */
export async function createInvoice(fd: FormData) {
  await requireAdmin();
  return attempt(async () => {
    const formId = str(fd, "formId"), deposit = str(fd, "deposit");
    if (!/^[0-9a-f-]{36}$/.test(formId)) throw new UserError("Refresh this page and try again.");
    if (!["yes", "no"].includes(deposit)) throw new UserError("Choose whether the deposit has arrived.");
    const id = await B.createBooking(formId, parse(detailsSchema, fd), parse(quoteSchema, fd), deposit === "yes" ? paidFrom(fd) : null);
    revalidatePath("/", "layout");
    redirect(`/admin/bookings/${id}`);
  });
}
// ---------- quotations ----------
async function onQuotation(fd: FormData, fn: (id: string) => Promise<Result>) {
  await requireAdmin();
  return attempt(async () => {
    const id = str(fd, "id");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError("Quotation not found.");
    const r = await fn(id);
    revalidatePath("/", "layout");
    return r;
  });
}
export async function createQuotation(fd: FormData) {
  await requireAdmin();
  return attempt(async () => {
    const formId = str(fd, "formId");
    if (!/^[0-9a-f-]{36}$/.test(formId)) throw new UserError("Refresh this page and try again.");
    const id = await Q.createQuotation(formId, parse(detailsSchema, fd), parse(quoteSchema, fd));
    revalidatePath("/", "layout");
    redirect(`/admin/quotes/${id}`);
  });
}
export async function saveQuotation(fd: FormData) {
  return onQuotation(fd, async (id) => { await Q.updateQuotation(id, parse(detailsSchema, fd), parse(quoteSchema, fd)); return { ok: "Saved." }; });
}
export async function saveQuotationMeta(fd: FormData) {
  return onQuotation(fd, async (id) => {
    const no = str(fd, "number").match(/^(?:quo-?)?0*([1-9]\d{0,6})$/i)?.[1], issuedOn = str(fd, "issuedOn"), validUntil = str(fd, "validUntil");
    if (!no) throw new UserError("Enter the quotation number like QUO-00012.");
    if (!isDate(issuedOn) || !isDate(validUntil)) throw new UserError("Choose both dates.");
    await Q.editQuotationMeta(id, Number(no), issuedOn, validUntil);
    return { ok: "Saved." };
  });
}
/** The client accepted: the quotation becomes a booking that holds the date, or is confirmed with its invoice. */
export async function acceptQuotation(fd: FormData) {
  return onQuotation(fd, async (id) => {
    const deposit = str(fd, "deposit");
    if (!["yes", "no"].includes(deposit)) throw new UserError("Choose whether the deposit has arrived.");
    const bookingId = await Q.acceptQuotation(id, deposit === "yes" ? paidFrom(fd) : null);
    revalidatePath("/", "layout");
    redirect(`/admin/bookings/${bookingId}`);
  });
}
export async function deleteQuotation(fd: FormData) {
  const r = await onQuotation(fd, async (id) => { await Q.deleteQuotation(id); });
  if (r?.error) return r;
  redirect("/admin/quotes");
}

export async function approve(fd: FormData) { return onBooking(fd, async (id) => { await B.saveQuote(id, parse(quoteSchema, fd), true); }); }
export async function saveQuote(fd: FormData) { return onBooking(fd, async (id) => { await B.saveQuote(id, parse(quoteSchema, fd), false); return { ok: "Saved." }; }); }
export async function saveDetails(fd: FormData) { return onBooking(fd, async (id) => { await B.updateDetails(id, parse(detailsSchema, fd)); return { ok: "Saved." }; }); }
export async function depositReceived(fd: FormData) {
  return onBooking(fd, async (id) => {
    const p = paidFrom(fd);
    await B.confirmDeposit(id, p.existingNo, p.issuedOn);
  });
}
export async function moveToSet(fd: FormData) {
  return onBooking(fd, async (id) => { await B.moveToSet(id, Number(fd.get("to")), str(fd, "swap", 400).split(",").filter(Boolean)); });
}
export async function receiptNotOk(fd: FormData) { return onBooking(fd, B.rejectReceipt); }
export async function balancePaid(fd: FormData) { return onBooking(fd, B.markBalancePaid); }
export async function balanceUndo(fd: FormData) { return onBooking(fd, B.undoBalancePaid); }
export async function cancel(fd: FormData) { return onBooking(fd, B.cancelBooking); }
export async function editInvoice(fd: FormData) {
  return onBooking(fd, async (id) => {
    const no = str(fd, "number").match(/^(?:inv-?)?0*([1-9]\d{0,6})$/i)?.[1], issuedOn = str(fd, "issuedOn");
    if (!no) throw new UserError("Enter the invoice number like INV-00113.");
    if (!isDate(issuedOn)) throw new UserError("Choose the invoice date.");
    await B.editInvoice(id, Number(no), issuedOn);
    return { ok: "Invoice saved." };
  });
}
export async function deleteBooking(fd: FormData) {
  const r = await onBooking(fd, async (id) => { await B.deleteBooking(id); });
  if (r?.error) return r;
  redirect("/admin/bookings");
}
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
    for (const k of ["ratePerKmSen", "extraHourSen", "backdropSen"]) {
      const n = parseMoney(str(fd, k));
      if (n === null) throw new UserError("Amounts must look like 150 or 0.70.");
      raw[k] = n;
    }
    raw.gapMin = Math.round(Number(fd.get("gapHours")) * 60);
    const now = await getSettings();
    raw.bankQr = now.bankQr;
    const r = settingsSchema.safeParse(raw);
    if (!r.success) throw new UserError(`Please check this setting: ${r.error.issues[0].path.join(".")}.`);
    const next = Number(str(fd, "nextInvoiceNo")), nextQuote = Number(str(fd, "nextQuoteNo"));
    if (!Number.isInteger(next) || next < 1 || next > 9_999_999) throw new UserError("The next invoice number must be a whole number.");
    if (!Number.isInteger(nextQuote) || nextQuote < 1 || nextQuote > 9_999_999) throw new UserError("The next quotation number must be a whole number.");
    await db().update(appSettings).set({ data: r.data, ...(next !== now.nextInvoiceNo && { nextInvoiceNo: next }),
      ...(nextQuote !== now.nextQuoteNo && { nextQuoteNo: nextQuote }) }).where(eq(appSettings.id, 1));
    revalidatePath("/", "layout");
    return { ok: "Settings saved." };
  });
}
/** Replaces the payment QR, or removes it when asked to. */
export async function saveBankQr(fd: FormData) {
  await requireAdmin();
  return attempt(async () => {
    const remove = fd.get("remove") === "yes", old = (await getSettings()).bankQr, bankQr = remove ? "" : await saveQr(fd.get("qr"));
    await db().update(appSettings).set({ data: sql`${appSettings.data} || ${JSON.stringify({ bankQr })}::jsonb` }).where(eq(appSettings.id, 1));
    if (old) await removeUpload(old);
    revalidatePath("/", "layout");
    return { ok: remove ? "QR removed." : "QR saved." };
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

/** Reads the Sales tab from an uploaded CSV, or from Google when no file is sent. Saves only when asked to. */
export async function importSheet(fd: FormData): Promise<{ report?: ImportReport; error?: string }> {
  await requireAdmin();
  let report: ImportReport | undefined;
  const r = await attempt(async () => {
    const file = fd.get("file"), save = fd.get("save") === "yes";
    let cells: string[][];
    if (file instanceof File) {
      if (file.size > 4_000_000) throw new UserError("That file is too big. Download only the Sales tab, as CSV.");
      cells = parseCsv(await file.text());
    } else {
      if (!sheetOn()) throw new UserError("Choose a CSV file first.");
      try { cells = await readSalesTab(); }
      catch (e) { throw new UserError(`Couldn't read the sheet. ${(e as Error).message}`); }
    }
    report = await importSales(cells, save);
    if (save) revalidatePath("/", "layout");
  });
  return { report, error: r?.error };
}

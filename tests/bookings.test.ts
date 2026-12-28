import { readFileSync, writeFileSync } from "node:fs";
import { Client } from "pg";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ADMIN = process.env.TEST_PG || "postgres://istiadat:istiadat@127.0.0.1:5440/istiadat";
const url = new URL(ADMIN); url.pathname = "/istiadat_test";
process.env.DATABASE_URL = url.href;
process.env.APP_URL = "https://book.test";

const B = await import("@/lib/bookings");
const { db } = await import("@/lib/db");
const S = await import("@/lib/db/schema");
const { runMigrations, buildDigest } = await import("@/lib/startup");
const { renderInvoice, renderQuotation } = await import("@/lib/invoice-pdf");
const { addDays, totals } = await import("@/lib/domain");
const { randomUUID } = await import("node:crypto");

const h = (n: number) => n * 60, DAY = "2030-05-04";
const details = (o = {}) => ({ name: "Aina", phone: "0123456789", category: "Wedding", venue: "Dewan, Klebang", state: "Melaka", eventDate: DAY, startMin: h(12), setting: "Indoor", packageId: null, notes: "", ...o });
const quote = (o = {}) => ({ packageId: 2, setId: null, extraHours: 0, newBackdrop: false, otherAddon: null, discountSen: 0, discountNote: "", transportSen: 0, distanceKm: null, ...o });
const make = async (o = {}, q = {}) => { const b = await B.createEnquiry(details(o), false); return B.saveQuote(b.id, quote(q), true); };
const get = async (id: string) => (await db().select().from(S.bookings).where(eq(S.bookings.id, id)))[0];

beforeAll(async () => {
  const c = new Client(ADMIN); await c.connect();
  await c.query("drop database if exists istiadat_test with (force)"); await c.query("create database istiadat_test"); await c.end();
  await runMigrations();
});
beforeEach(async () => {
  await db().execute("truncate quotations, bookings, payments, invoices");
  await db().update(S.appSettings).set({ nextInvoiceNo: 112, nextQuoteNo: 1, data: {} });
});
afterAll(() => db().$client.end());

describe("client calendar", () => {
  it("shows a day as partly booked until nothing fits, and frees it after a cancellation", async () => {
    const rest = () => B.monthStatus("2030-05", 2);
    const isOpen = (info: { am: boolean; pm: boolean } | undefined) => !!(info?.am || info?.pm);
    expect(await rest()).toEqual({});
    const b = await make({ startMin: h(12) }, { packageId: 3 });
    await make({ eventDate: "2030-06-01" });
    expect(isOpen((await rest())[DAY])).toBe(true);
    await make({ startMin: h(12) }, { packageId: 3 });
    expect((await rest())[DAY]?.pm).toBe(true); // The evening is still open.
    for (let i = 0; i < 2; i++) await make({ startMin: h(18) }, { packageId: 3 });
    expect(await rest()).toEqual({ [DAY]: expect.objectContaining({ am: false, pm: false }) });
    await B.cancelBooking(b.id);
    expect(isOpen((await rest())[DAY])).toBe(true);
  });
  it("ignores enquiries, which don't hold a date", async () => {
    await B.createEnquiry(details(), false);
    expect(await B.monthStatus("2030-05", 2)).toEqual({});
  });
});

describe("choosing the set", () => {
  it("moves a job to a free set, and swaps when both are busy", async () => {
    const a = await make({}, { setId: 1 });
    await B.moveToSet(a.id, 2, []); expect((await get(a.id)).setId).toBe(2);
    const b = await make({ name: "Busy" }, { setId: 1 });
    await expect(B.moveToSet(a.id, 1, [])).rejects.toThrow("have changed");
    expect((await get(a.id))).toMatchObject({ setId: 2, status: "approved" });
    await B.moveToSet(a.id, 1, [b.id]);
    expect([(await get(a.id)), (await get(b.id))]).toMatchObject([{ setId: 1, status: "approved" }, { setId: 2, status: "approved" }]);
  });
  it("won't move a job next to another one, and filters by set", async () => {
    const day = await make({}, { setId: 1 }), night = await make({ startMin: h(17) }, { setId: 1 }), long = await make({ startMin: h(13) }, { setId: 2, extraHours: 4 });
    // The long job would have to come back to set 1, where the evening job still is.
    await expect(B.moveToSet(day.id, 2, [long.id])).rejects.toThrow("too close");
    for (const b of [day, long]) await B.confirmDeposit(b.id, null);
    expect((await B.searchBookings({ set: 2 })).rows.map((r) => r.b.id)).toEqual([long.id]);
    expect((await get(night.id)).setId).toBe(1);
    await expect(B.moveToSet((await B.createEnquiry(details(), false)).id, 2, [])).rejects.toThrow("holds a date");
  });
});

describe("uploads", () => {
  it("accepts a QR image only, whatever the file is called", async () => {
    const { saveQr, saveReceipt, removeUpload } = await import("@/lib/receipts"), os = await import("node:os"), fs = await import("node:fs/promises");
    process.env.DATA_DIR = await fs.mkdtemp(os.tmpdir() + "/ist-");
    try {
      const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "qr.jpg"), pdf = new File(["%PDF-1.4"], "qr.jpg");
      const name = await saveQr(jpg); expect(name).toMatch(/\.jpg$/);
      await expect(saveQr(pdf)).rejects.toThrow("JPG, PNG or WebP"); expect((await saveReceipt(pdf)).mime).toBe("application/pdf");
      await removeUpload(name); await removeUpload(name);
    } finally { await fs.rm(process.env.DATA_DIR, { recursive: true }); delete process.env.DATA_DIR; }
  });
});

describe("bookings page", () => {
  it("splits sold bookings into deposit and full payment, and keeps the rest separate", async () => {
    const sold = async (o = {}, q = {}) => { const b = await make(o, q); await B.confirmDeposit(b.id, null); return b.id; };
    const onDeposit = await sold(), paid = await sold(), covered = await sold({ eventDate: "2030-07-01" }, { discountSen: 54900 });
    await B.markBalancePaid(paid);
    const gone = await sold({ eventDate: "2030-07-02" }); await B.cancelBooking(gone);
    const ask = await B.createEnquiry(details(), false);
    const ids = async (o = {}) => (await B.searchBookings(o)).rows.map((r) => r.b.id).sort();
    expect(await ids()).toEqual([onDeposit, paid, covered].sort());
    expect(await ids({ show: "deposit" })).toEqual([onDeposit]);
    expect(await ids({ show: "full" })).toEqual([paid, covered].sort());
    expect(await ids({ show: "other" })).toEqual([gone, ask.id].sort());
    expect((await B.searchBookings({ from: "2030-07-01", to: "2030-07-31" }))).toMatchObject({ others: 1, rows: [{ no: 114, full: true }] });
    expect(await ids({ term: "INV-00113" })).toEqual([paid]);
  });
});

describe("booking flow", () => {
  it("goes from enquiry to invoice with the right numbers", async () => {
    const b = await make({ state: "Selangor" }, { packageId: 3, transportSen: 8600, distanceKm: 154 });
    expect(b).toMatchObject({ status: "approved", priceSen: 89900, endMin: h(16), depositSen: 15000 });
    await db().update(S.appSettings).set({ data: { depositSen: 99900 } }); // Left over from when this could be changed.
    expect((await make({ eventDate: "2030-05-05" })).depositSen).toBe(15000);
    await B.submitReceipt(b.token, { file: "x.jpg", mime: "image/jpeg" });
    expect((await get(b.id)).tncText).toContain("non-refundable");
    const inv = await B.confirmDeposit(b.id, null);
    expect(inv.number).toBe(112);
    expect(inv.snapshot).toMatchObject({ packageName: "Mahligai", transportSen: 8600, time: "12PM TILL 4PM" });
    expect((await renderInvoice(inv.number, inv.issuedOn, inv.snapshot)).subarray(0, 5).toString()).toBe("%PDF-");
    const qr = { data: readFileSync("public/brand.png"), format: "png" as const };
    const pdf = await renderInvoice(inv.number, inv.issuedOn, inv.snapshot, { name: "Maybank", accountName: "Istiadat Enterprise", accountNo: "5123 4567 8901", qr });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.SAVE_PDF) writeFileSync(process.env.SAVE_PDF, pdf);
    await renderInvoice(inv.number, inv.issuedOn, inv.snapshot, { name: "", accountName: "", accountNo: "" }); // Nothing set up yet.
  });
  it("issues one invoice when Deposit received is tapped many times at once", async () => {
    const b = await make();
    const all = await Promise.all(Array.from({ length: 6 }, () => B.confirmDeposit(b.id, null)));
    expect(new Set(all.map((i) => i.number))).toEqual(new Set([112]));
    expect(await db().select().from(S.payments)).toHaveLength(1);
  });
  it("gives different numbers to bookings confirmed together and skips used ones", async () => {
    const list = [];
    for (let i = 0; i < 4; i++) list.push(await make({ eventDate: `2030-06-0${i + 1}` }));
    await B.confirmDeposit(list[0].id, 113);
    const nos = (await Promise.all(list.slice(1).map((b) => B.confirmDeposit(b.id, null)))).map((i) => i.number).sort();
    expect(nos).toEqual([112, 114, 115]);
    const extra = await make({ eventDate: "2030-06-09" });
    await expect(B.confirmDeposit(extra.id, 113)).rejects.toThrow("already used");
  });
  it("keeps the invoice number after an edit", async () => {
    const b = await make(); const inv = await B.confirmDeposit(b.id, null);
    await B.updateDetails(b.id, details({ name: "Aina Sofea", startMin: h(18) }));
    const [now] = await db().select().from(S.invoices);
    expect(now).toMatchObject({ number: inv.number, snapshot: { client: { name: "Aina Sofea" }, time: "6PM TILL 9PM" } });
  });
});

describe("editing and deleting invoices", () => {
  it("edits a cancelled or completed booking's invoice without taking a set", async () => {
    const b = await make(); await B.confirmDeposit(b.id, null); await B.cancelBooking(b.id);
    await B.updateDetails(b.id, details({ name: "Aina Sofea", startMin: h(13), endMin: null }));
    await B.saveQuote(b.id, quote({ packageId: 3, discountSen: 5000 }), false);
    expect(await get(b.id)).toMatchObject({ status: "cancelled", setId: null, startMin: h(13), endMin: h(17), packageId: 3 });
    const [inv] = await db().select().from(S.invoices);
    expect(inv.snapshot).toMatchObject({ client: { name: "Aina Sofea" }, packageName: "Mahligai", discountSen: 5000, time: "1PM TILL 5PM" });

    const c = await make({ eventDate: "2020-01-01" }); await B.confirmDeposit(c.id, null); await B.markBalancePaid(c.id); await B.completePast();
    await B.updateDetails(c.id, details({ eventDate: "2020-01-01", venue: "Dewan Baru", endMin: null }));
    expect(await get(c.id)).toMatchObject({ status: "completed", venue: "Dewan Baru", endMin: h(15) });
  });
  it("changes the invoice number and date, but never to a number in use", async () => {
    const a = await make(), b = await make({ eventDate: "2030-06-01" });
    await B.confirmDeposit(a.id, null); await B.confirmDeposit(b.id, null);
    await B.editInvoice(a.id, 200, "2026-01-02");
    expect((await db().select().from(S.invoices).where(eq(S.invoices.bookingId, a.id)))[0]).toMatchObject({ number: 200, issuedOn: "2026-01-02" });
    await expect(B.editInvoice(b.id, 200, "2026-01-02")).rejects.toThrow("already used");
    await B.editInvoice(a.id, 200, "2026-01-03"); // Keeping its own number is fine.
  });
  it("deletes a booking with its invoice and payments, and frees the set", async () => {
    const a = await make(); await B.submitReceipt(a.token, { file: "gone.jpg", mime: "image/jpeg" }); await B.confirmDeposit(a.id, null);
    await make();
    await B.deleteBooking(a.id);
    expect(await get(a.id)).toBeUndefined();
    expect(await db().select().from(S.invoices)).toHaveLength(0);
    expect(await db().select().from(S.payments)).toHaveLength(0);
    expect((await make()).setId).toBe(a.setId);
    expect((await B.confirmDeposit((await make({ eventDate: "2030-06-01" })).id, null)).number).toBe(113); // 112 isn't reused.
  });
});

describe("double bookings", () => {
  it("lets only two of five simultaneous approvals through", async () => {
    const es = await Promise.all(Array.from({ length: 5 }, () => B.createEnquiry(details(), false)));
    const r = await Promise.allSettled(es.map((b) => B.saveQuote(b.id, quote(), true)));
    const ok = r.filter((x) => x.status === "fulfilled").map((x) => x.value.setId).sort();
    expect(ok).toEqual([1, 2]);
  });
  it("allows 6pm after 12pm-3pm on the same set, and 4 a day at most", async () => {
    for (const s of [12, 12, 18, 18]) await make({ startMin: h(s) });
    await expect(make({ startMin: h(8) }, { packageId: 1 })).rejects.toThrow("No set is free");
  });
  it("is also enforced by the database", async () => {
    const a = await make({}, { setId: 1 }), b = await make({}, { setId: 2 });
    await expect(db().update(S.bookings).set({ setId: a.setId }).where(eq(S.bookings.id, b.id))).rejects.toThrow();
  });
  it("hides full times from clients and refuses them", async () => {
    await make(); await make();
    const open = await B.availableStarts(DAY, 2);
    expect(open).not.toContain(h(12)); expect(open).toContain(h(19));
    await expect(B.createEnquiry(details({ endMin: h(14) }), true)).rejects.toThrow("just taken");
  });
  it("refuses client times outside the shifts but lets the owner use them", async () => {
    for (const [s, e] of [[8, 10], [17, 20], [18, 21]]) await expect(B.createEnquiry(details({ startMin: h(s), endMin: h(e) }), true)).rejects.toThrow("not available");
    expect((await B.createEnquiry(details({ startMin: h(19), endMin: h(23) }), true)).status).toBe("enquiry");
    expect((await B.availableSlots(DAY, 3, true)).map((x) => x.start)).toContain(h(18));
    expect((await make({ startMin: h(18) })).status).toBe("approved");
  });
  it("takes the package and extra hours from the client's start and end time", async () => {
    const b = await B.createEnquiry(details({ startMin: h(12), endMin: h(17) }), true);
    expect(b).toMatchObject({ packageId: 3, extraHours: 1, endMin: h(17), status: "enquiry" });
    await expect(B.createEnquiry(details(), true)).rejects.toThrow("end time");
    await expect(B.createEnquiry(details({ endMin: h(13) }), true)).rejects.toThrow("shortest package");
    await B.updateDetails(b.id, details({ startMin: h(12), endMin: h(15) }));
    expect(await get(b.id)).toMatchObject({ packageId: 2, extraHours: 0, endMin: h(15) });
  });
  it("doesn't change the hours of a priced booking when its details are edited", async () => {
    const b = await make(); await B.updateDetails(b.id, details({ startMin: h(13), endMin: h(20) }));
    expect(await get(b.id)).toMatchObject({ startMin: h(13), endMin: h(16), packageId: 2, extraHours: 0 });
  });
});

describe("holds and closing", () => {
  it("releases an unpaid hold but not one with a receipt", async () => {
    const a = await make(), b = await make();
    await B.submitReceipt(b.token, { file: "x.jpg", mime: "image/jpeg" });
    await db().update(S.bookings).set({ holdExpiresAt: new Date(Date.now() - 1000) });
    await B.releaseExpired();
    expect((await get(a.id)).status).toBe("expired"); expect((await get(b.id)).status).toBe("receipt_uploaded");
    await expect(B.submitReceipt(a.token, { file: "y.jpg", mime: "image/jpeg" })).rejects.toThrow();
    expect((await B.saveQuote(a.id, quote(), true)).status).toBe("approved");
  });
  it("frees the set on cancel", async () => {
    const a = await make(); await make(); await B.cancelBooking(a.id);
    expect((await make()).setId).toBe(a.setId);
  });
  it("completes only past events with the balance paid", async () => {
    const b = await make({ eventDate: "2020-01-01" }); await B.confirmDeposit(b.id, null);
    await B.completePast(); expect((await get(b.id)).status).toBe("confirmed");
    await B.markBalancePaid(b.id); await B.markBalancePaid(b.id);
    await B.completePast(); expect((await get(b.id)).status).toBe("completed");
  });
  it("summarises what needs attention", async () => {
    const b = await make(); await B.confirmDeposit(b.id, null);
    const t = await buildDigest("2030-05-03");
    expect(t).toContain("Balance not paid"); expect(t).toContain("RM549.00"); expect(t).toContain("Guestbook not ordered");
  });
});

describe("create invoice in one step", () => {
  const ID = "11111111-1111-4111-8111-111111111111", paid = { existingNo: null, issuedOn: "2026-12-14" };
  it("makes the booking and invoice once, even if sent many times", async () => {
    const ids = await Promise.all(Array.from({ length: 4 }, () => B.createBooking(ID, details(), quote(), paid)));
    expect(new Set(ids).size).toBe(1);
    expect((await get(ids[0])).status).toBe("confirmed");
    expect((await db().select().from(S.invoices)).map((i) => i.number)).toEqual([112]);
  });
  it("keeps a different client entered on a reused form", async () => {
    const a = await B.createBooking(ID, details(), quote(), paid), b = await B.createBooking(ID, details({ phone: "0199999999" }), quote(), paid);
    expect(a).not.toBe(b);
  });
  it("saves nothing and uses no number when no set is free", async () => {
    await make(); await make();
    await expect(B.createBooking(ID, details(), quote(), paid)).rejects.toThrow("No set is free");
    expect(await db().select().from(S.bookings)).toHaveLength(2);
    expect((await db().select().from(S.appSettings))[0].nextInvoiceNo).toBe(112);
  });
  it("can hold the date without an invoice", async () => {
    const id = await B.createBooking(ID, details(), quote(), null);
    expect((await get(id)).status).toBe("approved"); expect(await db().select().from(S.invoices)).toHaveLength(0);
  });
});

describe("quotations", () => {
  const Q = () => import("@/lib/quotes"), ID = "22222222-2222-4222-8222-222222222222";
  it("numbers quotations on their own, once per form, and holds no date", async () => {
    const { createQuotation } = await Q();
    const ids = await Promise.all(Array.from({ length: 4 }, () => createQuotation(ID, details(), quote({ extraHours: 1, transportSen: 5000 }))));
    expect(new Set(ids).size).toBe(1);
    const other = await createQuotation(ID, details({ phone: "0199999999" }), quote()); // A reused form for another client.
    const rows = await db().select().from(S.quotations).orderBy(S.quotations.number);
    expect(rows.map((r) => [r.id === other, r.number])).toEqual([[false, 1], [true, 2]]);
    expect(rows[0]).toMatchObject({ validUntil: addDays(rows[0].issuedOn, 14), details: { endMin: h(16), packageId: 2 }, quote: { setId: null } });
    expect(totals(rows[0].snapshot).subtotal).toBe(69900 + 20000 + 5000);
    expect((await db().select().from(S.appSettings))[0].nextInvoiceNo).toBe(112);
    expect(await B.monthStatus("2030-05", 2)).toEqual({});
    const pdf = await renderQuotation(rows[0].number, rows[0].issuedOn, rows[0].validUntil, rows[0].snapshot);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("becomes one booking at the quoted price, even after the package price changes", async () => {
    const { createQuotation, acceptQuotation, updateQuotation, quoteState } = await Q();
    const id = await createQuotation(ID, details(), quote());
    await db().update(S.packages).set({ priceSen: 99900 }).where(eq(S.packages.id, 2));
    try {
      await updateQuotation(id, details({ venue: "Dewan Baru, Klebang" }), quote()); // Same package keeps its quoted price.
      const ids = await Promise.all([acceptQuotation(id, null), acceptQuotation(id, null)]);
      expect(new Set(ids).size).toBe(1);
      expect(await get(ids[0])).toMatchObject({ status: "approved", priceSen: 69900, venue: "Dewan Baru, Klebang" });
      const [qt] = await db().select().from(S.quotations);
      expect(quoteState(qt)).toBe("booked");
      await expect(updateQuotation(id, details(), quote())).rejects.toThrow("already a booking");
    } finally { await db().update(S.packages).set({ priceSen: 69900 }).where(eq(S.packages.id, 2)); }
  });
  it("issues the invoice when the deposit is in, and refuses a full day", async () => {
    const { createQuotation, acceptQuotation } = await Q();
    const a = await acceptQuotation(await createQuotation(ID, details(), quote()), { existingNo: null, issuedOn: "2026-12-14" });
    expect((await get(a)).status).toBe("confirmed");
    expect((await db().select().from(S.invoices)).map((i) => i.number)).toEqual([112]);
    await make();
    const full = await createQuotation(randomUUID(), details({ phone: "0177777777" }), quote());
    await expect(acceptQuotation(full, null)).rejects.toThrow("No set is free");
  });
  it("keeps quotation numbers unique when edited", async () => {
    const { createQuotation, editQuotationMeta } = await Q();
    const a = await createQuotation(ID, details(), quote()), b = await createQuotation(randomUUID(), details({ phone: "0177777777" }), quote());
    await expect(editQuotationMeta(b, 1, "2026-12-01", "2026-12-15")).rejects.toThrow("already used");
    await expect(editQuotationMeta(a, 9, "2026-12-15", "2026-12-01")).rejects.toThrow("before");
    await editQuotationMeta(a, 9, "2026-12-01", "2026-12-15");
  });
});

describe("sales", () => {
  it("adds up by event month, whatever the invoice date, and leaves out cancelled bookings", async () => {
    const { yearSales, outstanding } = await import("@/lib/sales");
    const sell = async (day: string, issuedOn: string, q = {}) => B.confirmDeposit((await make({ eventDate: day }, q)).id, null, issuedOn);
    await sell("2030-11-30", "2026-01-05"); await sell("2030-12-01", "2026-12-01", { packageId: 1, transportSen: 8600 });
    const gone = await sell("2030-12-03", "2026-12-02"); await B.cancelBooking(gone.bookingId);
    await sell("2031-01-04", "2026-12-31");
    const y = await yearSales(2030);
    expect(y[10]).toMatchObject({ count: 1, sen: 69900 }); expect(y[11]).toMatchObject({ count: 1, sen: 68500 });
    expect(y[11].packages.get("Seri")).toEqual({ count: 1, sen: 68500 });
    expect(await outstanding()).toEqual({ count: 3, sen: 54900 + 53500 + 54900 });
  });
});

describe("Google", () => {
  it("records a failure, keeps the booking, and updates one event on retry", async () => {
    const { generateKeyPairSync } = await import("node:crypto"), fs = await import("node:fs/promises"), os = await import("node:os");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const dir = await fs.mkdtemp(os.tmpdir() + "/ist-"), f = dir + "/sa.json";
    await fs.writeFile(f, JSON.stringify({ client_email: "a@b.c", private_key: privateKey }));
    Object.assign(process.env, { GOOGLE_SERVICE_ACCOUNT_FILE: f, GOOGLE_CALENDAR_ID: "cal", GOOGLE_SHEET_ID: "sheet" });
    const seen: string[] = [], written: { range: string; values: unknown[][] }[] = []; let calendarDown = true;
    const tab = ["NO,INVOICE DATE,INVOICE NO. ,EVENT DATE,TIME,CUSTOMER NAME,PHONE NO.,VENUE,STATE,PACKAGE,,AMOUNT,DISCOUNT,TRANSPORT,GRAND TOTAL,PAYMENT,DEPOSIT".split(","),
      ...Array.from({ length: 200 }, (_, i) => [String(i + 1), "", `INV-${String(i + 1).padStart(5, "0")}`])];
    vi.stubGlobal("fetch", async (u: string, o: RequestInit) => {
      seen.push(`${o.method} ${new URL(u).pathname}`);
      if (u.includes("token")) return Response.json({ access_token: "t" });
      if (u.includes("/calendar/")) return calendarDown ? new Response("down", { status: 500 }) : new Response("{}", { status: o.method === "POST" ? 409 : 200 });
      if (u.endsWith(":batchUpdate")) { written.push(...JSON.parse(o.body as string).data); return Response.json({}); }
      return Response.json({ values: u.includes("UNFORMATTED") ? [[699]] : tab });
    });
    try {
      const b = await make(); await B.confirmDeposit(b.id, null);
      let now = await get(b.id);
      expect(now.status).toBe("confirmed"); expect(now.syncError).toContain("Google Calendar"); expect(now.sheetSyncedAt).not.toBeNull();
      calendarDown = false; await B.syncGoogle(b.id); now = await get(b.id);
      expect(now.syncError).toBeNull(); expect(now.calendarSyncedAt).not.toBeNull();
      expect(seen.at(-1)).toMatch(/^PUT .*\/events\/[0-9a-f]{32}$/);
      expect(seen.filter((s) => s.includes("batchUpdate"))).toHaveLength(1);
      expect(written.find((w) => /!F\d+$/.test(w.range))?.values).toEqual([[b.name]]);
    } finally {
      vi.unstubAllGlobals(); await fs.rm(dir, { recursive: true });
      for (const k of ["GOOGLE_SERVICE_ACCOUNT_FILE", "GOOGLE_CALENDAR_ID", "GOOGLE_SHEET_ID"]) delete process.env[k];
    }
  });
});

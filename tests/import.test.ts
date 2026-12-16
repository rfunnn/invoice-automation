import { Client } from "pg";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const ADMIN = process.env.TEST_PG || "postgres://istiadat:istiadat@127.0.0.1:5440/istiadat";
const url = new URL(ADMIN); url.pathname = "/istiadat_import_test";
process.env.DATABASE_URL = url.href;

const { importSales } = await import("@/lib/import");
const { fillSalesRow, parseCsv, readSales } = await import("@/lib/sheet");
const { listCustomers } = await import("@/lib/customers");
const { outstanding, totalRevenue, yearSales } = await import("@/lib/sales");
const { db } = await import("@/lib/db");
const S = await import("@/lib/db/schema");
const { runMigrations } = await import("@/lib/startup");

const HEAD = "NO,INVOICE DATE,INVOICE NO. ,EVENT DATE,TIME,CUSTOMER NAME,PHONE NO.,VENUE,STATE,PACKAGE,,AMOUNT,DISCOUNT,TRANSPORT,GRAND TOTAL,PAYMENT,DEPOSIT,BALANCE,DUE,ATTACHMENT,ATTACHMENT";
type R = { issued?: string; no?: number; event?: string; time?: string; name?: string; phone?: string; state?: string; pack?: string; amount?: string; discount?: string; transport?: string; total?: string; pay?: string; deposit?: string; note?: string };
const row = (o: R = {}) => {
  const v = { issued: "01/05/2026", no: 1, event: "01/05/2099Fri", time: "12PM TILL 3PM", name: "TEST ONE", phone: "0120000001", state: "MELAKA", pack: "IMPIAN", amount: "RM699.00", discount: "-", transport: "-", total: "RM699.00", pay: "DEPOSIT", deposit: "-RM150.00", note: "", ...o };
  return ["1", v.issued, `INV-${String(v.no).padStart(5, "0")}`, v.event, v.time, v.name, v.phone, "DEWAN, KLEBANG", v.state, v.pack, "•One\n•Two", v.amount, v.discount, v.transport, v.total, v.pay, v.deposit, "", "", "x.pdf", v.note].map((c) => `"${c}"`).join(",");
};
const sheet = (...rows: string[]) => parseCsv([HEAD, ...rows].join("\r\n"));
const PACKS = [{ id: 1, name: "Seri", hours: 2 }, { id: 2, name: "Impian", hours: 3 }, { id: 3, name: "Mahligai", hours: 4 }];
const read = (o: R) => readSales(sheet(row(o)), PACKS, { today: "2026-12-14", extraHourSen: 20000 })!;

beforeAll(async () => {
  const c = new Client(ADMIN); await c.connect();
  await c.query("drop database if exists istiadat_import_test with (force)"); await c.query("create database istiadat_import_test"); await c.end();
  await runMigrations();
});
beforeEach(async () => { await db().execute("truncate quotations, bookings, payments, invoices"); await db().update(S.appSettings).set({ nextInvoiceNo: 5 }); });
afterAll(() => db().$client.end());

describe("reading the sheet", () => {
  it("reads a normal row", () => {
    expect(read({ state: "N.SEMBILAN", discount: "-RM139.80", transport: "RM50.00", total: "RM609.20", note: "Call first" }).good[0]).toMatchObject({
      no: 1, issuedOn: "2026-05-01", eventDate: "2099-05-01", startMin: 720, endMin: 900, state: "Negeri Sembilan", discountSen: 13980, transportSen: 5000, totalSen: 60920, depositSen: 15000, paid: false, notes: "Call first", warnings: [] });
  });
  it("reads odd times and flags them", () => {
    expect(read({ time: "11.30PM TILL 2.30PM" }).good[0]).toMatchObject({ startMin: 690, endMin: 870, warnings: [expect.stringContaining("11:30am")] });
    expect(read({ time: "tbc" }).good[0]).toMatchObject({ startMin: 720, endMin: 900, warnings: [expect.stringContaining("No time yet")] });
    expect(read({ time: "7.30PM TIL 10.30PM" }).good[0]).toMatchObject({ startMin: 1170, endMin: 1350, warnings: [] });
  });
  it("turns a positive discount into an extra hour or extra charge", () => {
    expect(read({ time: "6PM TILL 10PM", discount: "RM200.00", total: "RM899.00" }).good[0]).toMatchObject({ extraHours: 1, discountSen: 0, addons: [{ key: "hours", sen: 20000 }] });
    expect(read({ discount: "RM200.00", total: "RM899.00" }).good[0]).toMatchObject({ extraHours: 0, addons: [{ key: "other", sen: 20000 }] });
  });
  it("refuses rows it can't trust", () => {
    for (const [o, why] of [[{ total: "RM700.00" }, "add up"], [{ issued: "23/06/2027" }, "future"], [{ event: "" }, "event date"], [{ pack: "GOLD" }, "package"], [{ amount: "#REF!" }, "amounts"], [{ time: "lunch" }, "time"], [{ pay: "REFUNDED" }, "payment"]] as [R, string][]) {
      const r = read(o); expect(r.good).toEqual([]); expect(r.bad[0].problem).toContain(why);
    }
    expect(readSales(parseCsv("a,b\n1,2"), PACKS, { today: "2026-12-14", extraHourSen: 20000 })).toBeNull();
  });
});

describe("writing an invoice to the sheet", () => {
  const b = { name: "=TEST()", phone: "0120000001", venue: "DEWAN", state: "Negeri Sembilan", eventDate: "2099-05-01", startMin: 690, endMin: 930, priceSen: 69900,
    addons: [{ key: "hours", label: "Extra 1 hour", sen: 20000 }], discountSen: 0, transportSen: 5800, depositSen: 15000 } as unknown as Parameters<typeof fillSalesRow>[1];
  const inv = { number: 2, issuedOn: "2026-04-05", snapshot: { packageName: "Impian" } } as Parameters<typeof fillSalesRow>[2];
  const blank = ["2", "", "INV-00002", "", "", "", "", "", "", "", "#REF!", "#REF!", "", "", "#REF!", "", "", "#REF!"];
  it("fills the numbered row and leaves the formulas alone", () => {
    const { cells, totalCell } = fillSalesRow([...sheet(row()), blank], b, inv), v = Object.fromEntries(cells.map((c) => [c.cell, c.value]));
    expect(totalCell).toBe("O3");
    expect(v).toEqual({ B3: 46117, D3: 72806, E3: "11.30AM TILL 3.30PM", F3: "=TEST()", G3: "0120000001", H3: "DEWAN", I3: "N.SEMBILAN", J3: "IMPIAN", M3: 200, N3: 58, P3: "DEPOSIT", Q3: -150 });
  });
  it("doesn't write a row twice or over another booking", () => {
    const used = (o: R) => sheet(row({ no: 2, ...o }));
    expect(fillSalesRow(used({}), b, inv).cells).toEqual([]);
    expect(() => fillSalesRow(used({ phone: "0129999999" }), b, inv)).toThrow("already used");
    expect(() => fillSalesRow(sheet(row()), b, inv)).toThrow("no row numbered INV-00002");
  });
});

describe("importing", () => {
  const rows = () => [row(), row({ no: 2, name: "TEST TWO", event: "02/05/2026Sat", pay: "FULL PAYMENT" }), row({ no: 9, name: "TEST THREE", phone: "0120000003", event: "01/05/2099Fri" })];
  it("saves nothing in a preview", async () => {
    expect(await importSales(sheet(...rows()), false)).toMatchObject({ saved: false, added: 3, addedSen: 209700 });
    expect(await db().select().from(S.bookings)).toHaveLength(0);
  });
  it("feeds the dashboard and customers, and is safe to repeat", async () => {
    expect((await importSales(sheet(...rows()), true)).added).toBe(3);
    expect((await yearSales(2026))[4]).toMatchObject({ count: 1, sen: 69900 });
    expect((await yearSales(2099))[4]).toMatchObject({ count: 2, sen: 139800 });
    expect(await outstanding()).toEqual({ count: 2, sen: 109800 });
    expect(await totalRevenue()).toEqual({ count: 3, sen: 209700 });
    const people = await listCustomers();
    expect(people).toHaveLength(2);
    expect(people.find((c) => c.phone === "0120000001")).toMatchObject({ count: 2, totalSen: 139800, owedSen: 54900 });
    expect((await db().select().from(S.appSettings))[0].nextInvoiceNo).toBe(10);
    expect(await importSales(sheet(...rows()), true)).toMatchObject({ added: 0, same: 3, updated: [] });
    expect(await db().select().from(S.bookings)).toHaveLength(3);
  });
  it("brings over a later payment and a corrected invoice date", async () => {
    await importSales(sheet(row()), true);
    const r = await importSales(sheet(row({ pay: "FULL PAYMENT", issued: "03/06/2026" })), true);
    expect(r.updated[0].notes).toHaveLength(2);
    expect((await outstanding()).count).toBe(0);
    expect((await db().select().from(S.invoices).where(eq(S.invoices.number, 1)))[0].issuedOn).toBe("2026-06-03");
  });
  it("uses RM150 when a DEPOSIT row has no amount, and repairs rows imported without one", async () => {
    expect(read({ deposit: "" }).good[0]).toMatchObject({ depositSen: 15000, warnings: [expect.stringContaining("RM150")] });
    expect(read({ deposit: "-RM300.00" }).good[0].depositSen).toBe(30000);
    await importSales(sheet(row({ pay: "", deposit: "" })), true);
    expect(await outstanding()).toEqual({ count: 1, sen: 69900 });
    expect((await importSales(sheet(row({ deposit: "" })), true)).updated[0].notes).toEqual(["Deposit recorded."]);
    expect(await outstanding()).toEqual({ count: 1, sen: 54900 });
    expect((await importSales(sheet(row({ deposit: "" })), true)).same).toBe(1);
  });
  it("uses both sets, then refuses a third job at the same time", async () => {
    const r = await importSales(sheet(...[1, 2, 3].map((no) => row({ no, phone: `012000000${no}` }))), true);
    expect(r.added).toBe(2); expect(r.skipped[0].notes[0]).toContain("Every set");
    expect(new Set((await db().select().from(S.bookings)).map((b) => b.setId)).size).toBe(2);
  });
  it("won't touch a different booking that has the same invoice number", async () => {
    await importSales(sheet(row()), true);
    const r = await importSales(sheet(row({ phone: "0129999999", event: "05/05/2099", pay: "FULL PAYMENT" })), true);
    expect(r).toMatchObject({ added: 0, updated: [] }); expect(r.skipped[0].notes[0]).toContain("different booking");
  });
});

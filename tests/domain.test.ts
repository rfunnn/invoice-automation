import { describe, expect, it } from "vitest";
import { SHIFTS, addDays, dayStatus, freeSets, groupList, isDate, money, openSlots, openStarts, parseMoney, planFor, suggestTransport, time, totals, travelWarning, waLink, waNumber } from "@/lib/domain";
import { parseWhatsAppForm } from "@/lib/parse";

const R = { gapMin: 120, maxJobs: 2 }, h = (n: number) => n * 60;

describe("availability", () => {
  it("allows 6pm-10pm after a 12pm-3pm job on the same set", () => {
    expect(freeSets([1], [{ setId: 1, startMin: h(12), endMin: h(15) }], h(18), h(22), R)).toEqual([1]);
  });
  it("refuses a clash or too short a gap", () => {
    const jobs = [{ setId: 1, startMin: h(12), endMin: h(15) }];
    expect(freeSets([1], jobs, h(14), h(16), R)).toEqual([]);
    expect(freeSets([1], jobs, h(16), h(18), R)).toEqual([]);
    expect(freeSets([1], jobs, h(17), h(19), R)).toEqual([1]);
  });
  it("uses the other set first and stops at 2 jobs each", () => {
    const a = { setId: 1, startMin: h(12), endMin: h(14) };
    expect(freeSets([1, 2], [a], h(19), h(21), R)).toEqual([2, 1]);
    const full = [a, { setId: 1, startMin: h(16), endMin: h(18) }];
    expect(freeSets([1], full, h(20), h(22), R)).toEqual([]);
  });
  it("never offers a start that would pass 11pm", () => {
    expect(openStarts([1], [], 4, R).at(-1)).toBe(h(19));
    expect(openStarts([1], [], 2, R).at(-1)).toBe(h(21));
  });
  it("gives the latest end before the next job", () => {
    const slots = openSlots([1], [{ setId: 1, startMin: h(19), endMin: h(22) }], 2, R);
    expect(slots.find((x) => x.start === h(12))).toEqual({ start: h(12), latest: h(17) });
    expect(slots.find((x) => x.start === h(16))).toBeUndefined();
  });
  it("keeps client bookings inside the AM and PM shifts", () => {
    const starts = (n: number, jobs: Parameters<typeof openSlots>[1] = []) => openSlots([1], jobs, n, R, SHIFTS).map((x) => x.start / 60);
    expect(starts(4)).toEqual([10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 19]);
    expect(starts(5)).toEqual([10, 10.5, 11, 11.5, 12, 12.5, 13]);
    expect(openSlots([1], [], 2, R, SHIFTS).find((x) => x.start === h(17))).toBeUndefined();
    expect(openSlots([1], [], 2, R, SHIFTS).find((x) => x.start === h(10))!.latest).toBe(h(18));
    // The set still needs 2 hours after an AM event that ends at 6pm.
    expect(starts(3, [{ setId: 1, startMin: h(14), endMin: h(18) }]).filter((x) => x >= 19)).toEqual([20]);
    const day = [{ setId: 1, startMin: h(12), endMin: h(16) }, { setId: 1, startMin: h(19), endMin: h(23) }];
    expect([dayStatus([1], [], 2, R), dayStatus([1, 2], day, 2, R), dayStatus([1], day, 2, R)]).toEqual([
      null,
      { amSetIds: [1], pmSetIds: [1], am: true, pm: true },
      { amSetIds: [1], pmSetIds: [1], am: false, pm: false },
    ]);
  });
  it("matches hours to a package and extra hours", () => {
    const packs = [2, 3, 4].map((hours) => ({ hours }));
    expect([1, 2, 3, 6].map((n) => { const x = planFor(packs, n); return x && [x.pack.hours, x.extraHours]; })).toEqual([undefined, [2, 0], [3, 0], [4, 2]]);
  });
  it("warns when two venues are too far apart", () => {
    const a = { startMin: h(12), endMin: h(15), km: 154 };
    expect(travelWarning(a, { startMin: h(19), endMin: h(22), km: 200, name: "X" })).toContain("Tight");
    expect(travelWarning({ ...a, km: 15 }, { startMin: h(19), endMin: h(22), km: 15, name: "X" })).toBeNull();
  });
});

describe("money", () => {
  it("matches INV-00111", () => {
    expect(totals({ priceSen: 89900, addons: [], discountSen: 0, transportSen: 8600, depositSen: 15000 })).toEqual({ subtotal: 98500, due: 83500 });
  });
  it("parses and prints amounts", () => {
    expect(parseMoney("RM 1,086.50")).toBe(108650);
    expect(parseMoney("-5")).toBeNull();
    expect(money(-15000)).toBe("-RM150.00");
    expect(suggestTransport("Melaka", 20, 70)).toBe(0);
    expect(suggestTransport("Selangor", 154, 70)).toBe(10780);
  });
});

describe("text", () => {
  it("writes the group list in the owner's format", () => {
    expect(groupList([{ eventDate: "2026-12-12", name: "Aisyah", venue: "Melaka", startMin: h(19), endMin: h(23), guestbookOrdered: true }]))
      .toBe("🔵12/12/2026 - Aisyah, Melaka\n-7pm-11pm\n-guestbook ordered");
  });
  it("formats times and dates", () => {
    expect([time(0), time(h(12)), time(h(19) + 30)]).toEqual(["12am", "12pm", "7:30pm"]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isDate("2027-02-30")).toBe(false);
  });
  it("normalises phone numbers", () => {
    expect(waNumber("012-345 6789")).toBe("60123456789");
    expect(waNumber("+65 9123 4567")).toBe("6591234567");
    expect(waNumber("123")).toBeNull();
    expect(waLink("a b&c", "0123456789")).toBe("https://wa.me/60123456789?text=a%20b%26c");
  });
  it("reads the WhatsApp form", () => {
    const f = parseWhatsAppForm("Hi!\n*Name:* Aisyah\n*Phone No:* 0123456789\n*Event Category:* Wedding\n*Event venue:* Dewan Contoh, Selangor\n*Date:* 13/12/2026\n*Time:* 12pm-3pm\n*Indoor / Outdoor:* Indoor");
    expect(f).toMatchObject({ name: "Aisyah", phone: "0123456789", venue: "Dewan Contoh, Selangor", state: "Selangor", eventDate: "2026-12-13", startMin: h(12), setting: "Indoor" });
  });
  it.each([["7-11pm", 19], ["11-3pm", 11], ["11am to 3pm", 11], ["7 malam", 19], ["19:00", 19], ["12-3pm", 12]])("reads time %s", (t, hr) => {
    expect(parseWhatsAppForm(`Time: ${t}`).startMin).toBe(h(hr as number));
  });
  it.each([["7-11pm", 23], ["11-3pm", 15], ["11am to 3pm", 15], ["7pm till 10pm", 22], ["12-3pm", 15], ["7 malam", 0], ["2pm 4 hours", 0], ["12pm-3.30pm", 0]])("reads the end of %s", (t, hr) => {
    expect(parseWhatsAppForm(`Time: ${t}`).endMin).toBe(hr ? h(hr as number) : undefined);
  });
  it("reads written dates", () => expect(parseWhatsAppForm("Date: 5 Disember 2027").eventDate).toBe("2027-12-05"));
  it("leaves blanks blank", () => expect(parseWhatsAppForm("*Name:* \n*Phone No:* \n*Date:*").name).toBeUndefined());
});

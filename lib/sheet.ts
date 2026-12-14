// Reads the rows of the owner's hand-kept Sales tab. No database or network access, so everything here is easy to test.
import type { Booking, Invoice } from "./db/schema";
import { DEPOSIT_SEN, STATES, date, invoiceNo, isDate, parseMoney, time, totals, waNumber, type Addon } from "./domain";

export type SheetRow = {
  no: number; name: string; phone: string; venue: string; state: string; issuedOn: string; eventDate: string; startMin: number; endMin: number;
  packageId: number; priceSen: number; extraHours: number; addons: Addon[]; discountSen: number; transportSen: number; depositSen: number;
  totalSen: number; paid: boolean; notes: string; warnings: string[];
};
export type BadRow = { no: number; name: string; problem: string };
type Pack = { id: number; name: string; hours: number };

/** Rows and cells of a CSV file. Cells may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") { rows.at(-1)!.push(cell); cell = ""; if (c === "\n") rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows;
}

const SHORT: Record<string, string> = { "n.sembilan": "Negeri Sembilan", "n. sembilan": "Negeri Sembilan", kl: "Kuala Lumpur", penang: "Pulau Pinang" };
const COLUMNS = { no: "INVOICE NO.", issuedOn: "INVOICE DATE", eventDate: "EVENT DATE", time: "TIME", name: "CUSTOMER NAME", phone: "PHONE NO.", venue: "VENUE", state: "STATE",
  pack: "PACKAGE", price: "AMOUNT", discount: "DISCOUNT", transport: "TRANSPORT", total: "GRAND TOTAL", payment: "PAYMENT", deposit: "DEPOSIT" } as const;

/** "10/04/2026Fri" to "2026-04-10". */
function day(v: string) {
  const m = v.match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/), iso = m && `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return iso && isDate(iso) ? iso : null;
}
/** Like parseMoney, but the sheet also has negative amounts and "-" for nothing. */
function amount(v: string) {
  const s = v.trim();
  if (s === "-") return 0;
  const n = parseMoney(s.replace(/^-/, ""));
  return n === null ? null : s.startsWith("-") ? -n : n;
}
function hours(v: string) {
  const m = v.match(/(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)\s*(?:till?|to|-)\s*(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)/i);
  if (!m) return null;
  const at = (h: string, min: string | undefined, half: string) => (Number(h) % 12) * 60 + Number(min ?? 0) + (half.toLowerCase() === "pm" ? 720 : 0);
  return { start: at(m[1], m[2], m[3]), end: at(m[4], m[5], m[6]) };
}

/** Finds the heading row and where each column is. */
function columns(cells: string[][]) {
  const head = cells.findIndex((r) => r.some((c) => c.trim().toUpperCase() === COLUMNS.no));
  if (head < 0) return null;
  const titles = cells[head].map((c) => c.trim().toUpperCase());
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, t]) => [k, titles.indexOf(t)])) as Record<keyof typeof COLUMNS, number>;
  return Object.values(at).some((i) => i < 0) ? null : { head, titles, at };
}

/** The names in the sheet's STATE dropdown. Other states are written in full. */
const DROPDOWN: Record<string, string> = { "Negeri Sembilan": "N.SEMBILAN", "Kuala Lumpur": "KL", "Pulau Pinang": "PENANG" };
/** Sheets stores a date as the number of days since 30/12/1899, and the column's own format displays it. */
const serial = (iso: string) => Date.parse(iso) / 86_400_000 + 25_569;
const clock = (min: number) => time(min).replace(":", ".").toUpperCase();

/**
 * The cells to type into the row already numbered for this invoice. The number, package details, amount, total and balance
 * are formulas in the sheet, so they are never written. Returns no cells when the row already holds this booking.
 */
export function fillSalesRow(cells: string[][], b: Booking, inv: Pick<Invoice, "number" | "issuedOn" | "snapshot">) {
  const found = columns(cells), no = invoiceNo(inv.number);
  if (!found) throw new Error("The Sales tab's headings have changed, so the invoice wasn't added.");
  const { head, at } = found, i = cells.findIndex((r, n) => n > head && (r[at.no] ?? "").trim().toUpperCase() === no);
  if (i < 0) throw new Error(`The Sales tab has no row numbered ${no}. Extend the numbering, then try again.`);
  const get = (k: keyof typeof COLUMNS) => (cells[i][at[k]] ?? "").trim();
  const cell = (k: keyof typeof COLUMNS) => `${String.fromCharCode(65 + at[k])}${i + 1}`;
  const totalCell = cell("total");
  if ((["name", "phone", "eventDate", "venue", "pack"] as const).some((k) => get(k))) {
    const same = day(get("eventDate")) === b.eventDate && waNumber(get("phone")) === waNumber(b.phone);
    if (!same) throw new Error(`${no} is already used in the Sales tab for ${get("name") || "another booking"}, so nothing was changed there.`);
    return { cells: [], totalCell };
  }
  const t = totals(b), values: Partial<Record<keyof typeof COLUMNS, string | number>> = {
    issuedOn: serial(inv.issuedOn), eventDate: serial(b.eventDate), time: `${clock(b.startMin)} TILL ${clock(b.endMin!)}`,
    name: b.name, phone: b.phone, venue: b.venue, state: DROPDOWN[b.state] ?? b.state.toUpperCase(), pack: inv.snapshot.packageName.toUpperCase(),
    // As in the hand-kept rows, add-ons go in this column as a positive amount.
    discount: (t.subtotal - b.priceSen - b.transportSen) / 100, transport: b.transportSen / 100, payment: "DEPOSIT", deposit: -b.depositSen / 100,
  };
  return { cells: Object.entries(values).map(([k, value]) => ({ cell: cell(k as keyof typeof COLUMNS), value })), totalCell };
}

/** Turns the sheet into bookings. A row that can't be trusted is returned in `bad` with the reason, never guessed at. */
export function readSales(cells: string[][], packs: Pack[], o: { today: string; extraHourSen: number }) {
  const found = columns(cells);
  if (!found) return null;
  const { head, titles, at } = found;
  const extra = titles.flatMap((t, i) => (t === "ATTACHMENT" ? [i] : []));

  const good: SheetRow[] = [], bad: BadRow[] = [], seen = new Set<number>();
  for (const r of cells.slice(head + 1)) {
    const get = (k: keyof typeof COLUMNS) => (r[at[k]] ?? "").trim().replace(/\s+/g, " ");
    const name = get("name"), no = Number(get("no").match(/^INV-0*(\d{1,7})$/i)?.[1] ?? 0);
    if (!name) continue; // Numbered rows waiting to be used.
    const read = (): SheetRow | string => {
      const warnings: string[] = [], warn = (w: string) => { warnings.push(w); };
      if (!no) return "The invoice number is missing or unclear.";
      if (seen.has(no)) return "This invoice number is used on an earlier row.";
      seen.add(no);
      const eventDate = day(get("eventDate")), issuedOn = day(get("issuedOn"));
      if (!eventDate) return "The event date is missing or unclear.";
      if (!issuedOn) return "The invoice date is missing or unclear.";
      if (issuedOn > o.today) return `The invoice date, ${date(issuedOn)}, is in the future.`;
      const p = packs.find((x) => x.name.toLowerCase() === get("pack").toLowerCase());
      if (!p) return `The package "${get("pack")}" isn't in Settings.`;
      const s = get("state").toLowerCase(), state = SHORT[s] ?? STATES.find((x) => x.toLowerCase() === s);
      if (!state) return `The state "${get("state")}" is missing or unclear.`;
      if (!get("venue")) return "The venue is missing.";

      const [priceSen, discount, transport, deposit, totalSen] = (["price", "discount", "transport", "deposit", "total"] as const).map((k) => amount(get(k)));
      if (!priceSen || discount === null || transport === null || deposit === null || totalSen === null) return "One of the amounts is missing or unclear.";
      if (priceSen + discount + transport !== totalSen) return "The amount, discount and transport don't add up to the grand total.";
      const payment = get("payment").toUpperCase(), paid = payment === "FULL PAYMENT";
      let depositSen = Math.abs(deposit);
      if (!depositSen && payment === "DEPOSIT") { depositSen = DEPOSIT_SEN; warn("Marked DEPOSIT with no amount in the sheet, so RM150 is used."); }
      if (depositSen > totalSen) return "The deposit is more than the grand total.";

      let t = hours(get("time"));
      if (!t) {
        if (!/^(tbc|tba|)$/i.test(get("time"))) return `The time "${get("time")}" is unclear.`;
        t = { start: 720, end: 720 + p.hours * 60 };
        warn(`No time yet, so it holds ${time(t.start)} to ${time(t.end)} for now.`);
      } else if (t.end <= t.start) {
        // "11.30PM till 2.30PM": only accept the swap when it gives exactly the package's hours.
        if (t.end - (t.start - 720) !== p.hours * 60) return `The time "${get("time")}" is unclear.`;
        t.start -= 720;
        warn(`Time "${get("time")}" read as ${time(t.start)} to ${time(t.end)}.`);
      }
      const over = (t.end - t.start) / 60 - p.hours, addons: Addon[] = [];
      let extraHours = 0;
      if (discount > 0 && over > 0 && discount === over * o.extraHourSen) {
        extraHours = over;
        addons.push({ key: "hours", label: `Extra ${over} hour${over > 1 ? "s" : ""}`, sen: discount });
      } else {
        if (discount > 0) { addons.push({ key: "other", label: "Extra charge", sen: discount }); warn("The discount column adds money, so it's saved as an extra charge."); }
        if (over) warn(`${p.name} is ${p.hours} hours but the time covers ${over + p.hours}.`);
      }
      if (transport < 0) warn("Transport is negative, so it's saved as part of the discount.");
      if (payment && !paid && payment !== "DEPOSIT") return `The payment "${get("payment")}" is unclear.`;
      if (!depositSen && !paid) warn("No deposit amount in the sheet, so the full amount is owed.");
      if (!paid && eventDate < o.today) warn("The event has passed but the balance isn't marked as paid.");
      const wa = waNumber(get("phone"));
      if (!wa || (wa.startsWith("60") && wa.length < 11)) warn(`The phone number "${get("phone")}" looks incomplete.`);
      return {
        no, name, phone: get("phone"), venue: get("venue"), state, issuedOn, eventDate, startMin: t.start, endMin: t.end, packageId: p.id,
        priceSen, extraHours, addons, discountSen: Math.max(0, -discount) + Math.max(0, -transport), transportSen: Math.max(0, transport),
        depositSen, totalSen, paid, warnings,
        notes: extra.map((i) => (r[i] ?? "").trim()).filter((v) => v && !/^https?:|\.(pdf|jpe?g|png)$/i.test(v)).join("\n").slice(0, 1000),
      };
    };
    const x = read();
    if (typeof x === "string") bad.push({ no, name, problem: x }); else good.push(x);
  }
  // Invoices are numbered in order, so a date far from its neighbours' is probably a typing slip.
  const days = good.map((g) => Date.parse(g.issuedOn) / 86_400_000);
  good.forEach((g, i) => {
    const near = days.filter((_, j) => j !== i && Math.abs(j - i) <= 8).sort((a, b) => a - b);
    if (near.length >= 4 && Math.abs(days[i] - near[near.length >> 1]) > 31) g.warnings.push(`Invoice date ${date(g.issuedOn)} is out of order with the invoices around it.`);
  });
  return { good, bad };
}

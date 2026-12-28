// Pure booking rules. No database or network access, so everything here is easy to test.

export const STATES = ["Melaka", "Johor", "Negeri Sembilan", "Selangor", "Kuala Lumpur", "Putrajaya", "Pahang", "Perak",
  "Kedah", "Kelantan", "Perlis", "Pulau Pinang", "Terengganu", "Sabah", "Sarawak", "Labuan"];
export const CATEGORIES = ["Wedding", "Engagement", "Birthday", "Corporate", "School / university", "Other"];
export const BACKDROPS = ["Silver", "Rose Gold", "Red", "Gold", "Chestnut", "Rosewood", "Sage", "Apricot", "Off White Drapes",
  "Dark Silver Drapes"];

/** Statuses that occupy a photobooth set. */
export const HOLDING = ["approved", "receipt_uploaded", "confirmed", "completed"] as const;

export type Addon = { key: "hours" | "backdrop" | "other"; label: string; sen: number };

// ---------- formatting ----------
export const money = (sen: number) =>
  `${sen < 0 ? "-" : ""}RM${(Math.abs(sen) / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "86", "86.50" or "RM 1,086" to sen. Null when it isn't a valid amount. */
export function parseMoney(v: string): number | null {
  const s = v.replace(/rm|,|\s/gi, "");
  if (s === "") return 0;
  return /^\d{1,6}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

export function time(min: number) {
  const m = ((min % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
  return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`;
}
export const date = (iso: string) => iso.split("-").reverse().join("/");
export const weekday = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
export const invoiceNo = (n: number) => `INV-${String(n).padStart(5, "0")}`;
export const quoteNo = (n: number) => `QUO-${String(n).padStart(5, "0")}`;

const MY = "Asia/Kuala_Lumpur";
export const today = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: MY });
export const hourNow = (now = new Date()) => Number(now.toLocaleString("en-GB", { timeZone: MY, hour: "2-digit", hour12: false }));
export function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** "2026-12" and 1 to "2027-01". */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export function isDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Local or international phone number to the digits WhatsApp links need. Null if unusable. */
export function waNumber(phone: string): string | null {
  const plus = phone.trim().startsWith("+");
  let d = phone.replace(/\D/g, "");
  if (!plus && d.startsWith("00")) d = d.slice(2);
  else if (!plus && d.startsWith("0")) d = "6" + d;
  else if (!plus && d.startsWith("1") && d.length <= 10) d = "60" + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

// ---------- money ----------
/** Every booking takes the same deposit. Older bookings from the sheet keep the amount that was really paid. */
export const DEPOSIT_SEN = 15000;
type Priced = { priceSen: number; addons: Addon[]; discountSen: number; transportSen: number; depositSen: number };
export function totals(b: Priced) {
  const subtotal = b.priceSen + b.addons.reduce((n, a) => n + a.sen, 0) - b.discountSen + b.transportSen;
  return { subtotal, due: subtotal - b.depositSen };
}
export const suggestTransport = (state: string, km: number | null, ratePerKmSen: number) =>
  state === "Melaka" ? 0 : km ? Math.round(km * ratePerKmSen) : 0;

// ---------- availability ----------
export type Job = { setId: number; startMin: number; endMin: number };
export type Rules = { gapMin: number; maxJobs: number };

/** A set is free when it has a job left that day and enough time between events to pack, travel and set up. */
export function isSetFree(setId: number, jobs: Job[], start: number, end: number, r: Rules) {
  const mine = jobs.filter((j) => j.setId === setId);
  return mine.length < r.maxJobs && mine.every((j) => start >= j.endMin + r.gapMin || end + r.gapMin <= j.startMin);
}

/** Free sets, least busy first, so a second job on the same set is only used when needed. */
export function freeSets(sets: number[], jobs: Job[], start: number, end: number, r: Rules) {
  const load = (id: number) => jobs.filter((j) => j.setId === id).length;
  return sets.filter((id) => isSetFree(id, jobs, start, end, r)).sort((a, b) => load(a) - load(b));
}

/**
 * What it takes to give a job to another set: the jobs there that clash have to come back the other way.
 * An empty list means it can simply move. Null means it doesn't work even with a swap.
 */
export function planMove<J extends Job>(job: Job, to: number, others: J[], r: Rules): J[] | null {
  const swap = others.filter((o) => o.setId === to && !isSetFree(to, [o], job.startMin, job.endMin, { ...r, maxJobs: 99 }));
  const after: Job[] = others.filter((o) => !swap.includes(o));
  if (!isSetFree(to, after, job.startMin, job.endMin, r)) return null;
  for (const o of swap) {
    if (!isSetFree(job.setId, after, o.startMin, o.endMin, r)) return null;
    after.push({ ...o, setId: job.setId });
  }
  return swap;
}

export const MAX_HOURS = 12, FIRST_START = 8 * 60, LAST_END = 23 * 60; // T&C: service ends at 11pm.

type Window = { start: number; end: number };
/** The shifts clients can book online. An event has to start and end inside one of them. */
export const SHIFTS = [{ key: "am", name: "AM", start: 10 * 60, end: 18 * 60 }, { key: "pm", name: "PM", start: 19 * 60, end: LAST_END }] as const;
/** Any time the service runs, for bookings the owner arranges by chat. */
const ALL_DAY: readonly Window[] = [{ start: FIRST_START, end: LAST_END }];

/** Every start with room for at least this many hours, and the latest end a set is free for, in whole hours. */
export function openSlots(sets: number[], jobs: Job[], hours: number, r: Rules, windows: readonly Window[] = ALL_DAY) {
  const out: { start: number; latest: number }[] = [];
  for (const w of windows) {
    const free = (s: number, e: number) => e <= w.end && freeSets(sets, jobs, s, e, r).length > 0;
    for (let start = w.start; start + hours * 60 <= w.end; start += 30) {
      let latest = start + hours * 60;
      if (!free(start, latest)) continue;
      while (latest - start < MAX_HOURS * 60 && free(start, latest + 60)) latest += 60;
      out.push({ start, latest });
    }
  }
  return out;
}
export const openStarts = (sets: number[], jobs: Job[], hours: number, r: Rules) => openSlots(sets, jobs, hours, r).map((x) => x.start);

/** How many months ahead clients can look in the calendar. */
export const MONTHS_AHEAD = 24;
/** Per-day availability info sent to the client calendar. Only included when the day has at least one booking. */
export type DayStatus = { amSetIds: number[]; pmSetIds: number[]; am: boolean; pm: boolean };
/** How busy a day is for clients. Returns null when the day has no bookings (fully open). */
export function dayStatus(sets: number[], jobs: Job[], hours: number, r: Rules): DayStatus | null {
  if (!jobs.length) return null;
  // Jobs starting before the AM/PM midpoint (18:30) are considered AM, everything after is PM.
  const mid = (SHIFTS[0].end + SHIFTS[1].start) / 2;
  const ids = (js: Job[]) => [...new Set(js.map((j) => j.setId).filter((id): id is number => id !== null))];
  const amSetIds = ids(jobs.filter((j) => j.startMin < mid));
  const pmSetIds = ids(jobs.filter((j) => j.startMin >= mid));
  const amOpen = openSlots(sets, jobs, hours, r, [SHIFTS[0]]).length > 0;
  const pmOpen = openSlots(sets, jobs, hours, r, [SHIFTS[1]]).length > 0;
  return { amSetIds, pmSetIds, am: amOpen, pm: pmOpen };
}

/** The longest package that fits the hours wanted, plus extra hours for the rest. Undefined when it's shorter than every package. */
export function planFor<P extends { hours: number }>(packs: P[], hours: number) {
  const pack = packs.filter((p) => p.hours <= hours).sort((a, b) => b.hours - a.hours)[0];
  return pack && { pack, extraHours: hours - pack.hours };
}

/** Rough check that a set can drive between two venues. Assumes a trip through Cheng at 70 km/h plus 2 hours to pack and set up. */
export function travelWarning(a: { startMin: number; endMin: number; km: number }, b: { startMin: number; endMin: number; km: number; name: string }) {
  const gap = Math.max(b.startMin - a.endMin, a.startMin - b.endMin);
  const need = Math.round(((a.km + b.km) / 70) * 60) + 120;
  return gap < need
    ? `Tight: ${Math.max(0, gap / 60).toFixed(1)} hours between this and ${b.name}, and it may need about ${(need / 60).toFixed(1)}.`
    : null;
}

// ---------- WhatsApp text ----------
type ListItem = { eventDate: string; name: string; venue: string; startMin: number; endMin: number | null; guestbookOrdered: boolean };
export const groupList = (items: ListItem[]) =>
  items.map((b) => [
    `🔵${date(b.eventDate)} - ${b.name}, ${b.venue}`,
    `-${time(b.startMin)}${b.endMin ? "-" + time(b.endMin) : ""}`,
    ...(b.guestbookOrdered ? ["-guestbook ordered"] : []),
  ].join("\n")).join("\n\n");

/** Free WhatsApp link. Without a phone number, WhatsApp asks which chat or group to send to. */
export function waLink(text: string, phone?: string) {
  const n = phone ? waNumber(phone) : "";
  return n === null ? null : `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
export const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);

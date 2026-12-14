import { readFile } from "node:fs/promises";
import { SignJWT, importPKCS8 } from "jose";
import { invoiceNo, money, time, date, totals } from "./domain";
import type { Booking, Invoice } from "./db/schema";

// Small direct client for the two Google APIs we need, using a service account.

export const calendarOn = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_FILE && process.env.GOOGLE_CALENDAR_ID);
export const sheetOn = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_FILE && process.env.GOOGLE_SHEET_ID);
const sheetTab = () => process.env.GOOGLE_SHEET_TAB || "Bookings App";

let cached: { token: string; until: number } | null = null;
async function accessToken() {
  if (cached && cached.until > Date.now()) return cached.token;
  const sa = JSON.parse(await readFile(process.env.GOOGLE_SERVICE_ACCOUNT_FILE!, "utf8"));
  const aud = "https://oauth2.googleapis.com/token";
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/spreadsheets" })
    .setProtectedHeader({ alg: "RS256" }).setIssuer(sa.client_email).setAudience(aud).setIssuedAt().setExpirationTime("1h")
    .sign(await importPKCS8(sa.private_key, "RS256"));
  const res = await fetch(aud, {
    method: "POST", signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
  const j = await res.json();
  cached = { token: j.access_token, until: Date.now() + 50 * 60_000 };
  return cached.token;
}
async function call(url: string, method: string, body?: unknown) {
  return fetch(url, {
    method, signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function must(res: Response, what: string) {
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

const eventsUrl = () => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(process.env.GOOGLE_CALENDAR_ID!)}/events`;
const iso = (day: string, min: number) => `${day}T${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;

export function eventText(b: Booking) {
  return {
    summary: `${b.name}, ${b.venue}`,
    location: `${b.venue}, ${b.state}`,
    description: [`Phone: ${b.phone}`, [b.category, b.setting].filter(Boolean).join(", "), b.backdrop && `Backdrop: ${b.backdrop}`,
      `Balance: ${money(totals(b).due)}`, b.notes && `Notes: ${b.notes}`,
      `${process.env.APP_URL}/admin/bookings/${b.id}`].filter(Boolean).join("\n"),
  };
}

/** The event id comes from the booking id, so running this twice updates one event instead of creating two. */
export async function upsertEvent(b: Booking) {
  const id = b.id.replaceAll("-", "");
  const body = {
    id, status: "confirmed", ...eventText(b),
    start: { dateTime: iso(b.eventDate, b.startMin), timeZone: "Asia/Kuala_Lumpur" },
    end: { dateTime: iso(b.eventDate, b.endMin!), timeZone: "Asia/Kuala_Lumpur" },
  };
  let res = await call(eventsUrl(), "POST", body);
  if (res.status === 409) res = await call(`${eventsUrl()}/${id}`, "PUT", body);
  await must(res, "Google Calendar");
}
export async function deleteEvent(b: Booking) {
  const res = await call(`${eventsUrl()}/${b.id.replaceAll("-", "")}`, "DELETE");
  if (res.status !== 404 && res.status !== 410) await must(res, "Google Calendar");
}

/** One-tap "add to calendar" page, used while the Calendar API isn't set up. */
export function calendarLink(b: Booking) {
  const t = eventText(b), f = (m: number) => iso(b.eventDate, m).replace(/[-:]/g, "");
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: t.summary, location: t.location, details: t.description,
    dates: `${f(b.startMin)}/${f(b.endMin!)}`, ctz: "Asia/Kuala_Lumpur",
  });
}

/** Every cell of the hand-kept Sales tab, as shown on screen. */
export async function readSalesTab(): Promise<string[][]> {
  const res = await call(`https://sheets.googleapis.com/v4/spreadsheets/${process.env.GOOGLE_SHEET_ID}/values/${encodeURIComponent("'Sales'!A:U")}`, "GET");
  await must(res, "Google Sheets");
  return (await res.json()).values ?? [];
}

export async function appendRow(b: Booking, inv: Invoice) {
  const t = totals(b);
  const row = [invoiceNo(inv.number), date(inv.issuedOn), b.name, b.phone, b.venue, b.state, date(b.eventDate),
    `${time(b.startMin)}-${time(b.endMin!)}`, inv.snapshot.packageName, b.priceSen / 100,
    b.addons.reduce((n, a) => n + a.sen, 0) / 100, b.discountSen / 100, b.transportSen / 100, t.subtotal / 100, b.depositSen / 100, t.due / 100];
  const range = encodeURIComponent(`'${sheetTab()}'!A:P`);
  // RAW keeps client-typed text as text, so nothing can run as a formula.
  await must(await call(`https://sheets.googleapis.com/v4/spreadsheets/${process.env.GOOGLE_SHEET_ID}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    "POST", { values: [row] }), "Google Sheets");
}

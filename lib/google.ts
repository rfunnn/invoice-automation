import { readFile } from "node:fs/promises";
import { SignJWT, importPKCS8 } from "jose";
import { money, totals } from "./domain";
import type { Booking, Invoice } from "./db/schema";
import { fillSalesRow } from "./sheet";

// Small direct client for the two Google APIs we need, using a service account.

export const calendarOn = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_FILE && process.env.GOOGLE_CALENDAR_ID);
export const sheetOn = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_FILE && process.env.GOOGLE_SHEET_ID);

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
  if (res.status === 404) {
    // Google answers 404, not 403, when the calendar isn't shared with the service account.
    const { client_email } = JSON.parse(await readFile(process.env.GOOGLE_SERVICE_ACCOUNT_FILE!, "utf8"));
    throw new Error(`Google Calendar can't find the calendar. In Google Calendar, open the calendar's settings, share it with ${client_email} `
      + `with "Make changes to events", and check that GOOGLE_CALENDAR_ID matches its Calendar ID (under "Integrate calendar").`);
  }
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

const valuesUrl = () => `https://sheets.googleapis.com/v4/spreadsheets/${process.env.GOOGLE_SHEET_ID}/values`;
const salesRange = (cells: string) => `'Sales'!${cells}`;

/** Every cell of the hand-kept Sales tab, as shown on screen. */
export async function readSalesTab(): Promise<string[][]> {
  const res = await call(`${valuesUrl()}/${encodeURIComponent(salesRange("A:U"))}`, "GET");
  await must(res, "Google Sheets");
  return (await res.json()).values ?? [];
}

/** Fills in the invoice's numbered row on the Sales tab. Safe to repeat: a row that already holds this booking isn't written again. */
export async function writeSalesRow(b: Booking, inv: Invoice) {
  const { cells, totalCell } = fillSalesRow(await readSalesTab(), b, inv);
  // RAW keeps client-typed text as text, so nothing can run as a formula.
  if (cells.length) await must(await call(`${valuesUrl()}:batchUpdate`, "POST",
    { valueInputOption: "RAW", data: cells.map((c) => ({ range: salesRange(c.cell), values: [[c.value]] })) }), "Google Sheets");
  // The sheet looks up the package price itself, so make sure it reached the same total as the invoice.
  const res = await call(`${valuesUrl()}/${encodeURIComponent(salesRange(totalCell))}?valueRenderOption=UNFORMATTED_VALUE`, "GET");
  await must(res, "Google Sheets");
  const shown = (await res.json()).values?.[0]?.[0], total = totals(b).subtotal;
  if (typeof shown !== "number" || Math.round(shown * 100) !== total)
    throw new Error(`The Sales tab shows ${typeof shown === "number" ? money(Math.round(shown * 100)) : shown || "nothing"} as the grand total in ${totalCell}, but the invoice is ${money(total)}. Check the row and the Packages Pricelist tab.`);
}

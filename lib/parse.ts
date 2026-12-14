import { LAST_END, STATES, isDate } from "./domain";

const pad = (n: number | string) => String(n).padStart(2, "0");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MALAY: Record<string, string> = { mac: "mar", mei: "may", ogo: "aug", ogos: "aug", okt: "oct", dis: "dec" };

function parseDate(s: string) {
  let y, m, d;
  const a = s.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b/);
  const b = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,})\.?,?\s+(\d{4})/i);
  if (a) [, d, m, y] = a;
  else if (b) {
    const w = b[2].toLowerCase(), key = MALAY[w] ?? MALAY[w.slice(0, 3)] ?? w.slice(0, 3);
    d = b[1]; m = MONTHS.indexOf(key) + 1; y = b[3];
  } else return undefined;
  const iso = `${String(y).length === 2 ? "20" + y : y}-${pad(m)}-${pad(d)}`;
  return isDate(iso) ? iso : undefined;
}

function parseStart(s: string) {
  const all = [...s.toLowerCase().matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|pagi|tengah ?hari|petang|malam)?/g)];
  if (!all.length) return undefined;
  const [, h, m, own] = all[0];
  let hour = Number(h);
  const mark = own ?? all[1]?.[3]; // "7-11pm" means both are pm
  if (hour > 23 || Number(m ?? 0) > 59) return undefined;
  if (mark) {
    const pm = !["am", "pagi"].includes(mark);
    if (hour <= 12) hour = (hour % 12) + (pm ? 12 : 0);
    // "11-3pm" starts in the morning
    if (!own && all[1] && hour > (Number(all[1][1]) % 12) + 12) hour -= 12;
  } else if (hour < 8) hour += 12;
  return hour * 60 + Number(m ?? 0);
}

/** The end of "12pm-3pm". Only read when the text clearly gives a range of whole hours. */
function parseEnd(s: string, start: number | undefined) {
  const m = s.toLowerCase().match(/^\D*\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|pagi|tengah ?hari|petang|malam)?\s*(?:-|–|to|till?|until|hingga|sampai)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|pagi|tengah ?hari|petang|malam)?/);
  if (!m || start === undefined) return undefined;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  const options = m[3] ? [(h % 12) + (["am", "pagi"].includes(m[3]) ? 0 : 12)] : [h, h + 12];
  const end = options.map((x) => x * 60 + min).find((x) => x > start);
  return end && end <= LAST_END && (end - start) % 60 === 0 ? end : undefined;
}

/** Reads the form clients fill in inside the WhatsApp chat. Anything unclear is left blank for the owner. */
export function parseWhatsAppForm(text: string) {
  const get = (label: string) =>
    text.match(new RegExp(`^[ \\t*_]*${label}[ \\t*_]*:[ \\t*_]*(.*?)[ \\t*_]*$`, "im"))?.[1]?.trim() || undefined;
  const venue = get("event venue") ?? get("venue");
  const setting = get("indoor\\s*/\\s*outdoor");
  const low = venue?.toLowerCase() ?? "";
  const state = STATES.find((s) => low.includes(s.toLowerCase())) ?? (/\b(kl|kuala lumpur)\b/.test(low) ? "Kuala Lumpur" : undefined);
  const when = get("time") ?? "", startMin = parseStart(when);
  return {
    name: get("name"), phone: get("phone(?: no\\.?| number)?"), categoryText: get("event category"), venue, state,
    eventDate: parseDate(get("date") ?? ""), startMin, endMin: parseEnd(when, startMin),
    setting: setting && /outdoor/i.test(setting) ? "Outdoor" : setting && /indoor/i.test(setting) ? "Indoor" : undefined,
  };
}

import { z } from "zod";
import { packages, type Package } from "./db/schema";
import { db } from "./db";
import { CATEGORIES, LAST_END, MAX_HOURS, STATES, isDate, parseMoney, waNumber } from "./domain";
import { UserError } from "./errors";
import type { Details, Quote } from "./bookings";

export type Result = { error?: string; ok?: string } | void;

/** Turns expected problems into a message for the form. Redirects and real faults still propagate. */
export async function attempt(fn: () => Promise<Result>): Promise<Result> {
  try { return await fn(); } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}
export function parse<T>(schema: z.ZodType<T>, fd: FormData): T {
  const r = schema.safeParse(Object.fromEntries(fd));
  if (!r.success) throw new UserError(r.error.issues[0].message);
  return r.data;
}
const text = (label: string, max: number) =>
  z.string({ error: `Please enter ${label}.` }).trim().min(1, `Please enter ${label}.`).max(max, `Please shorten ${label}.`);
const pick = (list: string[], label: string) => z.string().refine((v) => list.includes(v), `Please choose ${label}.`);
const id = z.string().optional().transform((v) => (v && /^\d+$/.test(v) ? Number(v) : null));
const money = (label: string) => z.string().default("").transform((v, c) => {
  const n = parseMoney(v);
  if (n === null) c.addIssue({ code: "custom", message: `${label} must be an amount like 86 or 86.50.` });
  return n ?? 0;
});

export const detailsSchema: z.ZodType<Details> = z.object({
  name: text("the name", 80),
  phone: z.string().trim().refine((v) => waNumber(v) !== null, "Please enter a valid WhatsApp number, for example 0123456789."),
  category: pick(CATEGORIES, "an event category"),
  venue: text("the venue", 160),
  state: pick(STATES, "a state"),
  eventDate: z.string().refine(isDate, "Please choose the event date."),
  startMin: z.string({ error: "Please choose a start time." }).regex(/^\d+$/, "Please choose a start time.").transform(Number).refine((n) => n < 1440, "Please choose a start time."),
  endMin: id,
  setting: pick(["Indoor", "Outdoor"], "indoor or outdoor"),
  packageId: id,
  notes: z.string().trim().max(1000, "Please shorten the notes.").default(""),
}).superRefine((v, c) => {
  if (v.endMin === null) return;
  const hours = (v.endMin - v.startMin) / 60, stop = (message: string) => c.addIssue({ code: "custom", message });
  if (hours <= 0) stop("The end time must be after the start time.");
  else if (v.endMin > LAST_END) stop("Service ends at 11pm. Please choose an earlier end time.");
  else if (!Number.isInteger(hours) || hours > MAX_HOURS) stop(`Please choose a whole number of hours, up to ${MAX_HOURS}.`);
}) as unknown as z.ZodType<Details>;

export const quoteSchema: z.ZodType<Quote> = z.object({
  packageId: id, setId: id, extraHours: z.coerce.number().int().min(0).max(8).default(0),
  newBackdrop: z.string().optional(), otherLabel: z.string().trim().max(60).default(""), otherAmount: money("Other add-on"),
  discount: money("Discount"), discountNote: z.string().trim().max(60).default(""), transport: money("Transport"),
  distanceKm: z.string().default("").refine((v) => /^\d{0,4}$/.test(v), "Distance must be a whole number of km.").transform((v) => (v ? Number(v) : null)),
}).transform((v, c): Quote => {
  if (!v.packageId) { c.addIssue({ code: "custom", message: "Choose a package." }); return z.NEVER; }
  if (v.otherAmount && !v.otherLabel) { c.addIssue({ code: "custom", message: "Give the other add-on a name." }); return z.NEVER; }
  return {
    packageId: v.packageId, setId: v.setId, extraHours: v.extraHours, newBackdrop: !!v.newBackdrop,
    otherAddon: v.otherAmount ? { key: "other", label: v.otherLabel, sen: v.otherAmount } : null,
    discountSen: v.discount, discountNote: v.discountNote, transportSen: v.transport, distanceKm: v.distanceKm,
  };
}) as unknown as z.ZodType<Quote>;

export const listPackages = (): Promise<Package[]> => db().select().from(packages).orderBy(packages.hours, packages.id);

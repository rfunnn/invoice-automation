import { monthStatus } from "@/lib/bookings";
import { MAX_HOURS, addMonths, today, MONTHS_AHEAD } from "@/lib/domain";
import { allow, clientIp } from "@/lib/ratelimit";

/** Which days of a month are partly or fully booked. Days left out are free. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, month = q.get("month") ?? "", hours = Number(q.get("hours")), now = today().slice(0, 7);
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month < now || month > addMonths(now, MONTHS_AHEAD) || !Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS)
    return Response.json({ error: "Invalid month" }, { status: 400 });
  if (!allow(`month:${await clientIp()}`, 60, 60_000)) return Response.json({ error: "Too many requests" }, { status: 429 });
  return Response.json({ days: await monthStatus(month, hours) }, { headers: { "cache-control": "no-store" } });
}

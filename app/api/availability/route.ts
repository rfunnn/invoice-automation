import { availableStarts } from "@/lib/bookings";
import { isDate, today } from "@/lib/domain";
import { allow, clientIp } from "@/lib/ratelimit";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, day = q.get("date") ?? "", hours = Number(q.get("hours"));
  if (!isDate(day) || day < today() || !Number.isInteger(hours) || hours < 1 || hours > 12) return Response.json({ error: "Invalid date" }, { status: 400 });
  if (!allow(`avail:${await clientIp()}`, 60, 60_000)) return Response.json({ error: "Too many requests" }, { status: 429 });
  return Response.json({ starts: await availableStarts(day, hours) }, { headers: { "cache-control": "no-store" } });
}

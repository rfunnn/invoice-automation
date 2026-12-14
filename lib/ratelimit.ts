import { headers } from "next/headers";

const hits = new Map<string, number[]>();
/** In-memory limiter: enough for one app instance. Returns false when over the limit. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()) {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.at(-1)! < now - 3_600_000) hits.delete(k);
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= max) return false;
  hits.set(key, [...recent, now]);
  return true;
}
/** Last entry is the one our own reverse proxy added; earlier ones can be faked by the visitor. */
export async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}

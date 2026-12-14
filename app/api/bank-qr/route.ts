import { readFile } from "node:fs/promises";
import { isAdmin } from "@/lib/auth";
import { findByToken } from "@/lib/bookings";
import { mimeOf, receiptPath } from "@/lib/receipts";
import { getSettings } from "@/lib/settings";

/** The bank QR, for the owner and for clients whose booking is waiting for its deposit. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("booking"), missing = () => new Response("Not found.", { status: 404 });
  const allowed = token ? (await findByToken(token))?.status === "approved" : await isAdmin();
  const { bankQr } = await getSettings();
  if (!allowed || !bankQr) return missing();
  try { return new Response(new Uint8Array(await readFile(receiptPath(bankQr))), { headers: { "content-type": mimeOf(bankQr), "cache-control": "private, no-store" } }); }
  catch { return missing(); }
}

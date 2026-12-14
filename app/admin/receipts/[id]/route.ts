import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { payments } from "@/lib/db/schema";
import { receiptPath } from "@/lib/receipts";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Please sign in.", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found.", { status: 404 });
  const [p] = await db().select().from(payments).where(eq(payments.id, id));
  if (!p?.receiptFile) return new Response("Not found.", { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(receiptPath(p.receiptFile))), { headers: { "content-type": p.receiptMime!, "cache-control": "private, no-store" } });
  } catch { return new Response("The receipt file is missing.", { status: 404 }); }
}

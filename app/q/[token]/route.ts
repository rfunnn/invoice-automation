import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { quotations } from "@/lib/db/schema";
import { quoteNo } from "@/lib/domain";
import { invoiceFilename } from "@/lib/invoice";
import { renderQuotation } from "@/lib/invoice-pdf";
import { allow, clientIp } from "@/lib/ratelimit";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!allow(`pdf:${await clientIp()}`, 30, 60_000)) return new Response("Please try again in a minute.", { status: 429 });
  const [qt] = await db().select().from(quotations).where(eq(quotations.token, (await params).token));
  if (!qt) return new Response("Quotation not found.", { status: 404 });
  return new Response(new Uint8Array(await renderQuotation(qt.number, qt.issuedOn, qt.validUntil, qt.snapshot)), {
    headers: { "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `inline; filename="${invoiceFilename(qt.number, qt.snapshot, quoteNo)}"` },
  });
}

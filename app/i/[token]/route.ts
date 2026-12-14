import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoices } from "@/lib/db/schema";
import { invoiceFilename } from "@/lib/invoice";
import { renderInvoice } from "@/lib/invoice-pdf";
import { allow, clientIp } from "@/lib/ratelimit";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!allow(`pdf:${await clientIp()}`, 30, 60_000)) return new Response("Please try again in a minute.", { status: 429 });
  const [inv] = await db().select().from(invoices).where(eq(invoices.token, (await params).token));
  if (!inv) return new Response("Invoice not found.", { status: 404 });
  return new Response(new Uint8Array(await renderInvoice(inv.number, inv.issuedOn, inv.snapshot)), {
    headers: { "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `inline; filename="${invoiceFilename(inv.number, inv.snapshot)}"` },
  });
}

import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoices } from "@/lib/db/schema";
import { invoiceFilename } from "@/lib/invoice";
import { renderInvoice, type Bank } from "@/lib/invoice-pdf";
import { receiptPath } from "@/lib/receipts";
import { getSettings } from "@/lib/settings";
import { allow, clientIp } from "@/lib/ratelimit";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!allow(`pdf:${await clientIp()}`, 30, 60_000)) return new Response("Please try again in a minute.", { status: 429 });
  const [inv] = await db().select().from(invoices).where(eq(invoices.token, (await params).token));
  if (!inv) return new Response("Invoice not found.", { status: 404 });
  const st = await getSettings(), format = st.bankQr.match(/\.(jpg|png)$/)?.[1] as "jpg" | "png" | undefined;
  // A missing QR file or a WebP one, which the PDF can't show, leaves just the account details.
  const qr = format ? await readFile(receiptPath(st.bankQr)).then((data) => ({ data, format }), () => undefined) : undefined;
  const bank: Bank = { name: st.bankName, accountName: st.bankAccountName, accountNo: st.bankAccountNo, qr };
  return new Response(new Uint8Array(await renderInvoice(inv.number, inv.issuedOn, inv.snapshot, bank)), {
    headers: { "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `inline; filename="${invoiceFilename(inv.number, inv.snapshot)}"` },
  });
}

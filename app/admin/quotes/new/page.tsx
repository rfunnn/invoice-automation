import { randomUUID } from "node:crypto";
import { BookingForm } from "@/components/BookingForm";
import { requireAdmin } from "@/lib/auth";
import { DEPOSIT_SEN, quoteNo, today } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { getSettings } from "@/lib/settings";
import { createQuotation } from "../../actions";

export default async function NewQuotation() {
  await requireAdmin();
  const [pk, s] = await Promise.all([listPackages(), getSettings()]);
  return <>
    <div><h1>New quotation</h1><p className="hint">A price for the client to consider. It doesn&apos;t hold the date. The next quotation is {quoteNo(s.nextQuoteNo)}, valid for {s.quoteValidDays} days.</p></div>
    <div className="narrow stack"><BookingForm mode="quote" action={createQuotation} today={today()}
      packages={pk.filter((p) => p.active).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))}
      invoice={{ formId: randomUUID(), sets: [], holdHours: s.holdHours, rates: { perKm: s.ratePerKmSen, hour: s.extraHourSen, backdrop: s.backdropSen, deposit: DEPOSIT_SEN } }} /></div>
  </>;
}

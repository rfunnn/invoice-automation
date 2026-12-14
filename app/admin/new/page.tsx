import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { BookingForm } from "@/components/BookingForm";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { boothSets } from "@/lib/db/schema";
import { DEPOSIT_SEN, invoiceNo, today } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { getSettings } from "@/lib/settings";
import { createInvoice } from "../actions";
export default async function New() {
  await requireAdmin();
  const [pk, s, sets] = await Promise.all([listPackages(), getSettings(),
    db().select({ id: boothSets.id, name: boothSets.name }).from(boothSets).where(eq(boothSets.active, true)).orderBy(asc(boothSets.id))]);
  return <>
    <div><h1>Create invoice</h1><p className="hint">For bookings you arranged by chat. The next invoice is {invoiceNo(s.nextInvoiceNo)}.</p></div>
    <div className="narrow stack"><BookingForm mode="new" action={createInvoice} today={today()}
      packages={pk.filter((p) => p.active).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))}
      invoice={{ formId: randomUUID(), sets, holdHours: s.holdHours, rates: { perKm: s.ratePerKmSen, hour: s.extraHourSen, backdrop: s.backdropSen, deposit: DEPOSIT_SEN } }} /></div>
  </>;
}

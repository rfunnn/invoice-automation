import { BookingForm } from "@/components/BookingForm";
import { requireAdmin } from "@/lib/auth";
import { today } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { addBooking } from "../actions";
export default async function New() {
  await requireAdmin();
  return <><h1>Add booking</h1><BookingForm mode="new" action={addBooking} today={today()}
    packages={(await listPackages()).filter((p) => p.active).map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))} /></>;
}

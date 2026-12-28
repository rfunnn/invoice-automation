import { BookingForm } from "@/components/BookingForm";
import { db } from "@/lib/db";
import { boothSets } from "@/lib/db/schema";
import { today, waLink } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { getSettings } from "@/lib/settings";

export default async function Home() {
  const [pk, s, sets] = await Promise.all([listPackages(), getSettings(), db().select({ id: boothSets.id, name: boothSets.name }).from(boothSets)]);
  const active = pk.filter((p) => p.active);
  const wa = waLink("Hi Istiadat Photobooth!", s.businessPhone);
  return (
    <main className="client">
      <img className="brand" src="/brand.png" alt="Istiadat" width={800} height={626} />
      <header><h1>Check your date</h1>
        <p className="intro">Tell us about your event. Your details are sent to us on WhatsApp, and we&apos;ll confirm the date and price there before you pay anything.</p></header>
      <BookingForm mode="client" waPhone={s.businessPhone} included={active[0]?.inclusions.filter((x) => !/transport/i.test(x))} today={today()} hourSen={s.extraHourSen}
        packages={active.map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))} clientSets={sets} />
      <footer>{wa && <a href={wa}>Ask us on WhatsApp</a>}</footer>
    </main>
  );
}

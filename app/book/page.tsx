import { BookingForm } from "@/components/BookingForm";
import { submitEnquiry } from "@/app/actions";
import { today, waLink } from "@/lib/domain";
import { listPackages } from "@/lib/forms";
import { getSettings } from "@/lib/settings";

export default async function Home() {
  const [pk, s] = await Promise.all([listPackages(), getSettings()]);
  const active = pk.filter((p) => p.active);
  const wa = waLink("Hi Istiadat Photobooth!", s.businessPhone);
  return (
    <main className="client">
      <img className="brand" src="/brand.png" alt="Istiadat" width={800} height={626} />
      <header><h1>Check your date</h1>
        <p className="intro">Tell us about your event. We&apos;ll confirm the price with you on WhatsApp before you pay anything.</p></header>
      <BookingForm mode="client" action={submitEnquiry} today={today()} hourSen={s.extraHourSen}
        packages={active.map(({ id, name, hours, priceSen }) => ({ id, name, hours, priceSen }))} />
      {active[0] && <section><h2>In every package</h2><ul>{active[0].inclusions.filter((x) => !/transport/i.test(x)).map((x) => <li key={x}>{x}</li>)}</ul></section>}
      <footer>{wa && <a href={wa}>Ask us on WhatsApp</a>}</footer>
    </main>
  );
}

import type { Booking } from "@/lib/db/schema";
import { money, totals } from "@/lib/domain";
export function PriceTable({ b, packageName }: { b: Booking; packageName: string }) {
  const t = totals(b);
  return (
    <table className="price"><tbody>
      <tr><th scope="row">Package {packageName}</th><td>{money(b.priceSen)}</td></tr>
      {b.addons.map((a, i) => <tr key={i}><th scope="row">{a.label}</th><td>{money(a.sen)}</td></tr>)}
      {b.discountSen > 0 && <tr><th scope="row">{b.discountNote || "Discount"}</th><td>{money(-b.discountSen)}</td></tr>}
      <tr><th scope="row">Transport, {b.state}</th><td>{b.transportSen ? money(b.transportSen) : "Free"}</td></tr>
      <tr className="sum"><th scope="row">Total</th><td>{money(t.subtotal)}</td></tr>
      <tr><th scope="row">Deposit</th><td>{money(-b.depositSen)}</td></tr>
      <tr className="sum"><th scope="row">Balance</th><td>{money(t.due)}</td></tr>
    </tbody></table>
  );
}

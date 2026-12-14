import { asc, inArray } from "drizzle-orm";
import { BookingRows } from "@/components/BookingRows";
import { requireAdmin } from "@/lib/auth";
import { paidIds, releaseExpired, upcoming } from "@/lib/bookings";
import { db } from "@/lib/db";
import { bookings, boothSets } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";

export default async function Todo() {
  await requireAdmin();
  await releaseExpired();
  const open = await db().select().from(bookings).where(inArray(bookings.status, ["enquiry", "receipt_uploaded", "approved"])).orderBy(asc(bookings.createdAt));
  const next = await upcoming(), s = await getSettings();
  const paid = await paidIds(next.map((b) => b.id)), sets = new Map((await db().select().from(boothSets)).map((x) => [x.id, x.name]));
  const by = (st: string) => open.filter((b) => b.status === st);
  const props = { paid, sets, showStatus: false };
  return <>
    <div className="head"><h1>To do</h1><a className="btn" href="/admin/new">Add booking</a></div>
    {!s.bankAccountNo && <p className="msg warn">Clients can&apos;t see where to pay yet. <a href="/admin/settings">Add your bank details</a>.</p>}
    <section><h2>Receipts to check</h2><BookingRows rows={by("receipt_uploaded")} empty="No receipts waiting." {...props} /></section>
    <section><h2>New enquiries</h2><BookingRows rows={by("enquiry")} empty="No new enquiries." {...props} /></section>
    <section><h2>Waiting for deposit</h2><BookingRows rows={by("approved")} empty="No dates on hold." {...props} /></section>
    <section><h2>Coming up</h2><BookingRows rows={next.slice(0, 20)} empty="No confirmed events yet." {...props} />
      {next.length > 20 && <p style={{ marginTop: 12 }}><a href="/admin/bookings?status=confirmed">See all {next.length}</a></p>}</section>
  </>;
}

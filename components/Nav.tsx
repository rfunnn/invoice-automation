"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
const LINKS = [["/admin", "Dashboard"], ["/admin/new", "Create invoice"], ["/admin/quotes", "Quotations"], ["/admin/bookings", "Bookings"], ["/admin/customers", "Customers"], ["/admin/list", "Group list"], ["/admin/settings", "Settings"]];
export function Nav({ signOut }: { signOut: () => Promise<void> }) {
  const at = usePathname();
  return <header className="top"><nav aria-label="Main">
    {LINKS.map(([h, t]) => <Link key={h} href={h} aria-current={(h === "/admin" ? at === h : at.startsWith(h)) ? "page" : undefined}>{t}</Link>)}
    <form action={signOut}><button>Sign out</button></form>
  </nav></header>;
}

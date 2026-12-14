import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Nav } from "@/components/Nav";
import { requireAdmin, signOut } from "@/lib/auth";
export const metadata: Metadata = { title: "Istiadat bookings", robots: { index: false, follow: false } };
async function leave() { "use server"; await signOut(); redirect("/login"); }
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return <><Nav signOut={leave} /><main className="admin">{children}</main></>;
}

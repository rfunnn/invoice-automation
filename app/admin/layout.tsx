import type { Metadata } from "next";
import { AdminShell } from "@/components/AdminShell";
import { Login } from "@/components/Login";
import { isAdmin } from "@/lib/auth";
export const metadata: Metadata = { title: "Istiadat bookings", robots: { index: false, follow: false } };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await isAdmin())) return <Login />;
  return <AdminShell>{children}</AdminShell>;
}

import { redirect } from "next/navigation";
import { requireAdmin, signOut } from "@/lib/auth";
import { Nav } from "./Nav";
async function leave() { "use server"; await signOut(); redirect("/login"); }
export async function AdminShell({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return <><Nav signOut={leave} /><main className="admin">{children}</main></>;
}

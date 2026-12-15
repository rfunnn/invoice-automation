import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { passwordOk, signIn } from "@/lib/auth";
import { allow, clientIp } from "@/lib/ratelimit";

async function login(fd: FormData) {
  "use server";
  if (!allow(`login:${await clientIp()}`, 8, 15 * 60_000) || !allow("login:all", 60, 15 * 60_000)) return { error: "Too many attempts. Try again in 15 minutes." };
  if (!passwordOk(String(fd.get("password") ?? ""))) return { error: "That password isn't right." };
  await signIn();
  redirect("/admin");
}

/** Shown on every /admin page until the owner signs in. */
export function Login() {
  return (
    <main className="login">
      <img src="/brand.png" alt="Istiadat" width={800} height={626} />
      <ActionForm className="form" action={login} submit="Sign in" busy="Signing in…">
        <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
      </ActionForm>
      <p className="hint">Booking your event? <a href="/">Check your date</a>.</p>
    </main>
  );
}

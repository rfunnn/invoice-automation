import { createHash, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE = "istiadat_session";
const sha = (s: string) => createHash("sha256").update(s).digest();

function secrets() {
  const { ADMIN_PASSWORD: pw, SESSION_SECRET: secret } = process.env;
  if (!pw || pw.length < 10) throw new Error("ADMIN_PASSWORD must be set and at least 10 characters");
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set and at least 32 characters");
  // The password is part of the key, so changing it signs every device out.
  return { pw, key: sha(`${secret}:${pw}`) };
}

export const passwordOk = (given: string) => timingSafeEqual(sha(given), sha(secrets().pw));

export async function signIn() {
  const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("admin").setIssuedAt().setExpirationTime("30d").sign(secrets().key);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: !!process.env.APP_URL?.startsWith("https://"), path: "/", maxAge: 30 * 86400,
  });
}
export async function signOut() { (await cookies()).delete(COOKIE); }

export async function isAdmin() {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return false;
  const { key } = secrets();
  return jwtVerify(t, key, { algorithms: ["HS256"], subject: "admin" }).then(() => true, () => false);
}
/** Call at the top of every admin page, action and route. */
export async function requireAdmin() { if (!(await isAdmin())) redirect("/login"); }

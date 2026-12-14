"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createEnquiry, findByToken, submitReceipt } from "@/lib/bookings";
import { UserError } from "@/lib/errors";
import { attempt, detailsSchema, parse } from "@/lib/forms";
import { allow, clientIp } from "@/lib/ratelimit";
import { saveReceipt } from "@/lib/receipts";

export async function submitEnquiry(fd: FormData) {
  return attempt(async () => {
    if (fd.get("website")) return { ok: "Thank you. We'll be in touch." }; // Hidden field: only bots fill it in.
    const d = parse(detailsSchema, fd);
    if (!allow(`enquiry:${await clientIp()}`, 5, 3_600_000)) throw new UserError("You've sent several requests already. Please message us on WhatsApp.");
    const b = await createEnquiry(d, true);
    redirect(`/b/${b.token}`);
  });
}

export async function uploadReceipt(token: string, fd: FormData) {
  return attempt(async () => {
    if (fd.get("agree") !== "on") throw new UserError("Please read and agree to the terms and conditions.");
    if (!allow(`receipt:${await clientIp()}`, 15, 3_600_000)) throw new UserError("Too many uploads. Please try again later or message us on WhatsApp.");
    const b = await findByToken(String(token));
    if (b?.status !== "approved") throw new UserError("This page has changed. Please refresh it.");
    await submitReceipt(b.token, await saveReceipt(fd.get("receipt")));
    revalidatePath(`/b/${b.token}`);
  });
}

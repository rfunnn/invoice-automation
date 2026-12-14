import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { UserError } from "./errors";

export const receiptPath = (file: string) => path.join(process.env.DATA_DIR || "./data", "receipts", path.basename(file));

function sniff(b: Buffer): [string, string] | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return ["jpg", "image/jpeg"];
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ["png", "image/png"];
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return ["webp", "image/webp"];
  if (b.toString("latin1", 0, 5) === "%PDF-") return ["pdf", "application/pdf"];
  return null;
}

export const mimeOf = (file: string) => (file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg");
export const saveReceipt = (file: unknown) => save(file, "Please choose your receipt.", true);
/** The owner's payment QR. It's kept beside the receipts, so it's private and included in the backups. */
export const saveQr = async (file: unknown) => (await save(file, "Please choose the QR image.", false)).file;
export const removeUpload = (file: string) => rm(receiptPath(file), { force: true });

/** Saves an upload after checking its real contents, not the name or type the browser claims. */
async function save(file: unknown, missing: string, pdf: boolean) {
  if (!(file instanceof File) || !file.size) throw new UserError(missing);
  if (file.size > 8 * 1024 * 1024) throw new UserError("That file is over 8 MB. Please upload a smaller one.");
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind || (kind[0] === "pdf" && !pdf)) throw new UserError(`Please upload a JPG, PNG${pdf ? ", WebP or PDF" : " or WebP"} file.`);
  const name = `${randomUUID()}.${kind[0]}`;
  await mkdir(path.dirname(receiptPath(name)), { recursive: true });
  await writeFile(receiptPath(name), buf, { flag: "wx" });
  return { file: name, mime: kind[1] };
}

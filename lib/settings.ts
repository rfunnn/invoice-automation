import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, type Db, type Tx } from "./db";
import { appSettings } from "./db/schema";

const BOOKING_TNC = `## Tempahan
Deposit **RM150** diperlukan untuk pengesahan tempahan.
Tempahan tertakluk kepada kekosongan tarikh.
Sebarang perubahan tarikh, masa atau lokasi perlu dimaklumkan lebih awal dan mendapat persetujuan pihak kami.
## Pembayaran
Baki bayaran hendaklah dijelaskan **SEBELUM** atau **PADA** tarikh majlis.
Bukti pembayaran perlu diberikan untuk tujuan pengesahan.
## Lokasi & peralatan
Pelanggan perlu menyediakan ruang setup yang sesuai, selamat dan mencukupi.
Bagi setup indoor atau outdoor, **WAJIB** berada di kawasan **berbumbung dan terlindung** daripada cahaya matahari secara langsung bagi melindungi peralatan photobooth.
Pihak kami berhak menangguhkan atau menghentikan operasi sekiranya keadaan lokasi tidak selamat untuk peralatan.
Sebarang kerosakan akibat kecuaian, penyalahgunaan atau tindakan tetamu yang menyebabkan kerosakan pada peralatan akan menjadi tanggungjawab pelanggan.
## Masa coverage
Tempoh perkhidmatan adalah berdasarkan pakej yang telah dipilih.
Sebarang permintaan untuk **tambahan masa** akan dikenakan caj tambahan.
## Softcopy
Softcopy akan diberikan melalui pautan Dropbox selepas majlis.
Pautan dan fail gambar hanya disimpan selama **1 BULAN** dari tarikh majlis.
Selepas tempoh tersebut, pihak kami berhak memadamkan semua fail tanpa sebarang notis atau peringatan.
Pelanggan bertanggungjawab memuat turun dan menyimpan salinan gambar masing-masing dalam tempoh yang diberikan.
## Persetujuan
Dengan mengesahkan tempahan, pelanggan dianggap telah **membaca, memahami dan bersetuju** dengan semua terma dan syarat yang ditetapkan oleh Istiadat Photobooth.`;

const INVOICE_TNC = `Tempahan disahkan selepas bayaran deposit **RM150** diterima.
Deposit tidak dipulangkan **(non-refundable)** sekiranya pembatalan dibuat oleh pelanggan.
Baki bayaran hendaklah dijelaskan **SEBELUM** atau **PADA** hari majlis berlangsung.
Perkhidmatan photobooth adalah berdasarkan tempoh masa pakej yang dipersetujui.
Caj tambahan akan dikenakan bagi sebarang permintaan tambahan masa.
Pelanggan bertanggungjawab memastikan keselamatan peralatan photobooth sepanjang majlis berlangsung. Sebarang kerosakan akibat kecuaian akan dikenakan caj ganti rugi.
Sebarang perubahan tarikh atau masa tertakluk pada kekosongan.
Pihak Istiadat Photobooth tidak bertanggungjawab atas gangguan yang berpunca daripada faktor luar jangka seperti gangguan elektrik, cuaca atau keadaan lokasi.
Had masa perkhidmatan adalah sehingga jam 11.00 malam sahaja.
Sebarang kemusykilan, masalah, aduan atau pertikaian hendaklah diselesaikan secara peribadi`;

const str = (d: string) => z.string().trim().default(d);
const int = (d: number, min: number, max: number) => z.coerce.number().int().min(min).max(max).default(d);

export const settingsSchema = z.object({
  businessName: str("ISTIADAT PHOTOBOOTH (JM1039642-M)"),
  businessPhone: str("011-72998660"),
  businessEmail: str("ar.worldwide.biz@gmail.com"),
  bankName: str(""),
  bankAccountName: str(""),
  bankAccountNo: str(""),
  /** File name of the payment QR. It has its own form, so saving the other settings never changes it. */
  bankQr: str(""),
  ratePerKmSen: int(70, 0, 10_000),
  extraHourSen: int(20000, 0, 1_000_000),
  backdropSen: int(15000, 0, 1_000_000),
  holdHours: int(48, 1, 720),
  /** Days a quotation stays valid. */
  quoteValidDays: int(14, 1, 365),
  gapMin: int(120, 0, 720),
  maxJobs: int(2, 1, 5),
  bookingTnc: str(BOOKING_TNC),
  invoiceTnc: str(INVOICE_TNC),
  msgApproved: str("Hi {name}! Good news, {date} ({time}) is available 🎉\n\nPackage: {package}\nTotal: {total}\n\nTo lock your date, please read our T&C, pay the {deposit} deposit and upload your receipt here:\n{link}\n\nWe'll hold this date until {hold}. Thank you!\nIstiadat Photobooth"),
  msgInvoice: str("Hi {name}! We've received your deposit and your date is locked 🎉\n\n{date}, {time}\n{venue}\n\nInvoice {invoice}: {invoiceLink}\nBalance due on or before your event: {balance}\n\nThank you!\nIstiadat Photobooth"),
  msgQuote: str("Hi {name}! Here is your quotation {quote} 😊\n\n{date}, {time}\n{venue}\nPackage: {package}\nTotal: {total}\n\nView it here: {quoteLink}\n\nThis price is valid until {validUntil}. Your date is locked once the {deposit} deposit is paid, subject to availability.\n\nThank you!\nIstiadat Photobooth"),
  msgReminder: str("Hi {name}! Your event is coming up soon 😊\n\n{date}, {time}\n{venue}\nBalance: {balance}\n\nPlease let us know if anything has changed. See you there!\nIstiadat Photobooth"),
  msgUnavailable: str("Hi {name}, thank you for your interest! Sorry, we're fully booked on {date} at {time}. Would another date or time work for you?\nIstiadat Photobooth"),
});
export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(x: Db | Tx = db()): Promise<Settings & { nextInvoiceNo: number; nextQuoteNo: number }> {
  const [row] = await x.select().from(appSettings).where(eq(appSettings.id, 1));
  if (!row) throw new Error("Settings row is missing. Has the database migration run?");
  return { ...settingsSchema.parse(row.data), nextInvoiceNo: row.nextInvoiceNo, nextQuoteNo: row.nextQuoteNo };
}

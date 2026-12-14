import { ImportForm } from "@/components/ImportForm";
import { requireAdmin } from "@/lib/auth";
import { sheetOn } from "@/lib/google";
export default async function Import() {
  await requireAdmin();
  return <>
    <div><h1>Import from Google Sheet</h1><p className="hint">Copies your Sales tab into the app. Rows are matched by invoice number, so importing again won&apos;t make duplicates.</p></div>
    <ImportForm live={sheetOn()} />
  </>;
}

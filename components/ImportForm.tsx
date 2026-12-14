"use client";
import { useRef, useState, useTransition } from "react";
import { importSheet } from "@/app/admin/actions";
import { money } from "@/lib/domain";
import type { ImportLine, ImportReport } from "@/lib/import";

const n = (x: number, one: string) => `${x} ${one}${x === 1 ? "" : "s"}`;
function Lines({ title, hint, rows }: { title: string; hint: string; rows: ImportLine[] }) {
  if (!rows.length) return null;
  return <section><h2>{title}</h2><p className="hint">{hint}</p>
    <ul className="rows plain">{rows.map((r, i) => <li key={i}><strong>{r.invoice}, {r.name}</strong>{r.notes.map((t) => <small key={t}>{t}</small>)}</li>)}</ul></section>;
}

/** Checks the sheet first and shows what would happen. Nothing is saved until Import is tapped. */
export function ImportForm({ live }: { live: boolean }) {
  const [pending, start] = useTransition();
  const [report, setReport] = useState<ImportReport>();
  const [error, setError] = useState("");
  const source = useRef<File | null>(null);
  const run = (file: File | null, save: boolean) => {
    source.current = file;
    setError(""); if (!save) setReport(undefined);
    start(async () => {
      const fd = new FormData();
      if (file) fd.set("file", file);
      if (save) fd.set("save", "yes");
      try { const r = await importSheet(fd); if (r.report) setReport(r.report); else setError(r.error ?? ""); }
      catch { setError("Something went wrong. Check your connection and try again."); }
    });
  };
  const todo = report && !report.saved && report.added + report.updated.length > 0;
  return <>
    <section className="card stack">
      {live && <div><button className="btn" disabled={pending} onClick={() => run(null, false)}>Read my Google Sheet</button></div>}
      <label>{live ? "Or choose a CSV file" : "CSV file of the Sales tab"}
        <input type="file" accept=".csv,text/csv" disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(f, false); }} /></label>
      <p className="hint">In Google Sheets, open the Sales tab, then choose File, Download, Comma-separated values (.csv). You&apos;ll see a preview before anything is saved.</p>
      {pending && <p role="status">Working…</p>}
      {error && <p className="msg bad" role="alert">{error}</p>}
    </section>
    {report && <>
      <section className="stack" aria-live="polite">
        {report.saved ? <p className="msg good">Imported {n(report.added, "booking")} worth {money(report.addedSen)}{report.updated.length ? ` and updated ${report.updated.length}` : ""}. <a href="/admin/customers">See customers</a></p>
          : <><h2>Preview</h2><p>{n(report.added, "new booking")} worth {money(report.addedSen)}, {n(report.updated.length, "update")}, {report.same} already up to date, {report.skipped.length} can&apos;t be imported.</p></>}
        {todo && <div><button className="btn" disabled={pending} onClick={() => run(source.current, true)}>Import</button></div>}
      </section>
      <Lines title="Not imported" hint="Fix these in the sheet, then import again." rows={report.skipped} />
      <Lines title="Worth checking" hint={report.saved ? "These were imported as described." : "These will be imported as described. If something is wrong, fix the sheet before you import."} rows={report.check} />
      <Lines title="Updates" hint="Already in the app." rows={report.updated} />
    </>}
  </>;
}

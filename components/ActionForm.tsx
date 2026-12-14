"use client";
import { useState, useTransition, type ReactNode } from "react";
import type { Result } from "@/lib/forms";

/** Submits to a server action, keeps what was typed if there's an error, and blocks double submits. */
export function ActionForm({ action, children, submit, busy = "Saving…", className, kind = "primary", confirm }: {
  action: (fd: FormData) => Promise<Result>; children?: ReactNode; submit: string; busy?: string;
  className?: string; kind?: "primary" | "secondary" | "danger"; confirm?: string | ((fd: FormData) => string | undefined);
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result>();
  return (
    <form className={className} onSubmit={(e) => {
      e.preventDefault();
      if (pending) return;
      const fd = new FormData(e.currentTarget), ask = typeof confirm === "function" ? confirm(fd) : confirm;
      if (ask && !window.confirm(ask)) return;
      setResult(undefined);
      start(async () => {
        try { setResult(await action(fd)); }
        catch (err) {
          if ((err as { digest?: string }).digest?.startsWith("NEXT_")) throw err;
          setResult({ error: "Something went wrong. Check your connection and try again." });
        }
      });
    }}>
      {children}
      {result?.error && <p className="msg bad" role="alert">{result.error}</p>}
      {result?.ok && <p className="msg good" role="status">{result.ok}</p>}
      <button className={`btn ${kind}`} disabled={pending}>{pending ? busy : submit}</button>
    </form>
  );
}

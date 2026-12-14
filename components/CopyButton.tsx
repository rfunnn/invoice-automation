"use client";
import { useState } from "react";
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [state, set] = useState("");
  return (
    <button type="button" className="btn secondary" onClick={async () => {
      try { await navigator.clipboard.writeText(text); set("Copied"); } catch { set("Couldn't copy"); }
      setTimeout(() => set(""), 2000);
    }}><span aria-live="polite">{state || label}</span></button>
  );
}

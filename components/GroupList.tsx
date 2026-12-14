"use client";
import { useState } from "react";
import { waLink } from "@/lib/domain";
import { CopyButton } from "./CopyButton";

/** The list can be changed before it's sent. Changes only affect the message, never the bookings. */
export function GroupList({ text }: { text: string }) {
  const [v, setV] = useState(text);
  return <>
    <div className="actions">
      <a className="btn wa" href={waLink(v)!} target="_blank" rel="noreferrer">Share on WhatsApp</a><CopyButton text={v} label="Copy list" />
      {v !== text && <button type="button" className="link" onClick={() => setV(text)}>Undo my changes</button>}
    </div>
    <p className="hint">WhatsApp will ask which group to send to. If the list is long or the blue dots look wrong, copy and paste it instead.</p>
    <label>Message<textarea className="message" rows={Math.min(30, Math.max(8, v.split("\n").length + 1))} value={v} onChange={(e) => setV(e.target.value)} /></label>
    <p className="hint">Edit anything before you share. Changes here are only for this message and aren&apos;t saved to the bookings.</p>
  </>;
}

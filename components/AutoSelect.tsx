"use client";
import type { SelectHTMLAttributes } from "react";
/** A filter that applies as soon as an option is chosen. */
export function AutoSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

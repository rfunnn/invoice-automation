"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="client"><header><h1>This page didn&apos;t load</h1><p className="intro">Nothing you saved has been lost. Please try again.</p></header><button className="btn" onClick={reset}>Try again</button></main>;
}

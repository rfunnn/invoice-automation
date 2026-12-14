const Rich = ({ t }: { t: string }) => <>{t.split("**").map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x))}</>;
/** Plain text with "## heading" lines and **bold**. Every other line is a bullet. */
export function Tnc({ text }: { text: string }) {
  const groups: { title?: string; lines: string[] }[] = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (l.startsWith("## ")) groups.push({ title: l.slice(3), lines: [] });
    else { if (!groups.length) groups.push({ lines: [] }); groups.at(-1)!.lines.push(l); }
  }
  return <>{groups.map((g, i) => (
    <div key={i}>{g.title && <h3>{g.title}</h3>}<ul>{g.lines.map((l, j) => <li key={j}><Rich t={l} /></li>)}</ul></div>
  ))}</>;
}

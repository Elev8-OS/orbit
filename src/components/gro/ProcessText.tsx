import type { ReactNode } from "react";

// Erkennt Verweise wie P-1.3, P1.3, P 1.3 oder N-2 und verlinkt sie, wenn der Prozess beim Mandanten existiert.
const REF = /\b([PN])[-\s]?(\d+(?:\.\d+)?)\b/g;

export function ProcessText({ text, keys, self }: { text: string; keys: ReadonlySet<string>; self?: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(REF)) {
    const key = `${m[1]}-${m[2]}`;
    if (!keys.has(key) || key === self) continue;
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<a key={n++} className="gr-ref" href={`/gro/prozesse/${key}`}>{m[0]}</a>);
    last = at + m[0].length;
  }
  if (last === 0) return text;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

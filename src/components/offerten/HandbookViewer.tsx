"use client";

import { Fragment, useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import type { Handbook, HbBlock, HbLang, HbSection } from "@/lib/offerten/handbook-content";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function blockText(b: HbBlock): string {
  switch (b.t) {
    case "p":
    case "tip":
    case "warn":
      return b.text;
    case "ul":
    case "ol":
      return b.items.join(" ");
    case "table":
      return [...b.head, ...b.rows.flat()].join(" ");
  }
}
const sectionText = (s: HbSection) => norm([s.title, s.summary, ...s.blocks.map(blockText)].join(" "));

/** Hebt Suchbegriffe im Text hervor (Gross-/Kleinschreibung und Akzente egal). */
function Hl({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const n = norm(text);
  if (n.length !== text.length) return <>{text}</>;
  const ranges: [number, number][] = [];
  for (const t of terms) {
    let i = n.indexOf(t);
    while (i !== -1) {
      ranges.push([i, i + t.length]);
      i = n.indexOf(t, i + t.length);
    }
  }
  if (!ranges.length) return <>{text}</>;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const out: React.ReactNode[] = [];
  let pos = 0;
  merged.forEach(([a, b], k) => {
    if (a > pos) out.push(<Fragment key={`t${k}`}>{text.slice(pos, a)}</Fragment>);
    out.push(<mark key={`m${k}`}>{text.slice(a, b)}</mark>);
    pos = b;
  });
  if (pos < text.length) out.push(<Fragment key="e">{text.slice(pos)}</Fragment>);
  return <>{out}</>;
}

function Block({ b, terms }: { b: HbBlock; terms: string[] }) {
  switch (b.t) {
    case "p":
      return <p><Hl text={b.text} terms={terms} /></p>;
    case "tip":
      return <p className="hb-note hb-tip"><strong>Tipp · Tip</strong><Hl text={b.text} terms={terms} /></p>;
    case "warn":
      return <p className="hb-note hb-warn"><strong>Wichtig · Important</strong><Hl text={b.text} terms={terms} /></p>;
    case "ul":
      return <ul>{b.items.map((x, i) => <li key={i}><Hl text={x} terms={terms} /></li>)}</ul>;
    case "ol":
      return <ol>{b.items.map((x, i) => <li key={i}><Hl text={x} terms={terms} /></li>)}</ol>;
    case "table":
      return (
        <div className="hb-table-wrap">
          <table>
            <thead><tr>{b.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><Hl text={c} terms={terms} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      );
  }
}

export function HandbookViewer({ data, initialLang }: { data: Record<HbLang, Handbook>; initialLang: HbLang }) {
  const [lang, setLang] = useState<HbLang>(initialLang);
  const [q, setQ] = useState("");
  const hb = data[lang];
  const terms = useMemo(() => norm(q).split(/\s+/).filter((t) => t.length > 1), [q]);
  const sections = useMemo(
    () => (terms.length ? hb.sections.filter((s) => { const t = sectionText(s); return terms.every((x) => t.includes(x)); }) : hb.sections),
    [hb, terms]
  );

  return (
    <div className="hb">
      <header className="hb-head">
        <div>
          <h1>{hb.title}</h1>
          <p className="hb-sub">{hb.subtitle} · {hb.version}</p>
        </div>
        <div className="hb-tools">
          <div className="hb-lang" role="group" aria-label="Language">
            {(["de", "en"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
            ))}
          </div>
          <a className="button-secondary hb-pdf" href={`/api/offerten/handbook/pdf?lang=${lang}`} target="_blank" rel="noreferrer">
            <Download size={14} aria-hidden="true" /> {hb.downloadPdf}
          </a>
        </div>
      </header>

      <label className="hb-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={hb.searchPlaceholder} aria-label={hb.searchPlaceholder} />
      </label>

      <div className="hb-body">
        <nav className="hb-toc" aria-label={hb.tocTitle}>
          <div className="hb-toc-title">{hb.tocTitle}</div>
          <ol>
            {sections.map((s) => (
              <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>
            ))}
          </ol>
        </nav>
        <main className="hb-main">
          {!terms.length && <p className="hb-intro">{hb.intro}</p>}
          {sections.length === 0 && <p className="hb-empty">{hb.noResults}</p>}
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="hb-section">
              <h2><Hl text={s.title} terms={terms} /></h2>
              {s.blocks.map((b, i) => <Block key={i} b={b} terms={terms} />)}
            </section>
          ))}
        </main>
      </div>
    </div>
  );
}

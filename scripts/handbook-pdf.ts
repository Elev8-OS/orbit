/**
 * Erzeugt die Handbuch-PDFs (DE und EN) im Elev8-Design aus src/lib/offerten/handbook-content.ts.
 * Aufruf: npm run handbook:pdf   (braucht Python mit weasyprint und die Schrift Inter)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HANDBOOK, type HbBlock, type HbLang } from "../src/lib/offerten/handbook-content";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const logo = readFileSync(path.join(__dirname, "../renderer/assets/elev8-logo-white.svg"), "utf8");
const logoUri = "data:image/svg+xml;base64," + Buffer.from(logo).toString("base64");

const LABEL: Record<HbLang, { tip: string; warn: string; file: string }> = {
  de: { tip: "Tipp", warn: "Wichtig", file: "Elev8-Sales-Handbuch-DE.pdf" },
  en: { tip: "Tip", warn: "Important", file: "Elev8-Sales-Handbook-EN.pdf" }
};

function block(b: HbBlock, l: HbLang): string {
  switch (b.t) {
    case "p": return `<p>${esc(b.text)}</p>`;
    case "tip": return `<div class="note tip"><b>${LABEL[l].tip}</b>${esc(b.text)}</div>`;
    case "warn": return `<div class="note warn"><b>${LABEL[l].warn}</b>${esc(b.text)}</div>`;
    case "ul": return `<ul>${b.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    case "ol": return `<ol>${b.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
    case "table":
      return `<table><thead><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`;
  }
}

const CSS = `
@page { size: A4; margin: 22mm 18mm 20mm 18mm;
  @bottom-left { content: string(doctitle); font: 8pt Inter; color: #5f5f5f; }
  @bottom-right { content: counter(page); font: 8pt Inter; color: #5f5f5f; } }
@page :first { margin: 0; @bottom-left { content: none } @bottom-right { content: none } }
@page toc { @bottom-left { content: string(doctitle); font: 8pt Inter; color: #5f5f5f; } }
html { font-family: Inter, sans-serif; font-size: 9.6pt; line-height: 1.55; color: #000; }
.doctitle { string-set: doctitle content(); height: 0; overflow: hidden; font-size: 0; margin: 0; }
.cover { page: first; background: #000; color: #fff; height: 297mm; width: 210mm; position: relative; page-break-after: always; }
.cover .bar { position: absolute; left: 0; top: 0; bottom: 0; width: 14mm; background: #f6bb12; }
.cover img { position: absolute; left: 30mm; top: 32mm; height: 16mm; }
.cover h1 { position: absolute; left: 30mm; right: 24mm; top: 112mm; font-size: 44pt; line-height: 1.05; letter-spacing: -0.02em; margin: 0; }
.cover h1 span { color: #f6bb12; }
.cover p.sub { position: absolute; left: 30mm; right: 30mm; top: 160mm; font-size: 15pt; color: #d4d4d4; margin: 0; }
.cover p.ver { position: absolute; left: 30mm; bottom: 28mm; font-size: 10pt; color: #a3a3a3; margin: 0; }
.toc { page: toc; page-break-after: always; }
.toc h2 { font-size: 22pt; margin: 0 0 8mm; letter-spacing: -0.02em; }
.toc ol { list-style: none; margin: 0; padding: 0; }
.toc li { border-bottom: 0.3pt solid #cfcfcf; padding: 2.2mm 0; font-size: 10.5pt; }
.toc li a { color: #000; text-decoration: none; display: block; }
.toc li a::after { content: target-counter(attr(href), page); float: right; color: #5f5f5f; }
.toc .n { display: inline-block; width: 9mm; color: #b8860b; font-weight: 700; }
.intro { font-size: 11pt; color: #262626; margin: 0 0 6mm; }
h2.s { font-size: 17pt; letter-spacing: -0.01em; margin: 9mm 0 3mm; padding-left: 4mm; border-left: 1.6mm solid #f6bb12; break-after: avoid; }
h2.s .n { color: #b8860b; margin-right: 2mm; }
p { margin: 0 0 3mm; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 3mm; padding-left: 6mm; }
li { margin-bottom: 1.2mm; }
table { width: 100%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 8.8pt; }
th { background: #000; color: #fff; text-align: left; padding: 2mm 2.4mm; font-weight: 600; }
td { padding: 2mm 2.4mm; border-bottom: 0.3pt solid #cfcfcf; vertical-align: top; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
.note { border-radius: 2mm; padding: 3mm 4mm; margin: 3mm 0 4mm; break-inside: avoid; }
.note b { display: block; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 0.6mm; }
.tip { background: #fef4d4; color: #6b4e00; border-left: 1.2mm solid #f6bb12; }
.warn { background: #fdecea; color: #7a1a12; border-left: 1.2mm solid #b42318; }
`;

function html(l: HbLang): string {
  const h = HANDBOOK[l];
  const [a, ...rest] = h.title.split(" ");
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><title>${esc(h.title)}</title><style>${CSS}</style></head><body>
<div class="doctitle">Elev8 · ${esc(h.title)} · ${esc(h.version)}</div>
<section class="cover"><div class="bar"></div><img src="${logoUri}" alt="Elev8"><h1>${esc(a)}<br><span>${esc(rest.join(" "))}</span></h1><p class="sub">${esc(h.subtitle)}</p><p class="ver">${esc(h.version)}</p></section>
<section class="toc"><h2>${esc(h.tocTitle)}</h2><ol>${h.sections
    .map((s, i) => `<li><a href="#${s.id}"><span class="n">${i + 1}</span>${esc(s.title)}</a></li>`)
    .join("")}</ol></section>
<p class="intro">${esc(h.intro)}</p>
${h.sections.map((s, i) => `<h2 class="s" id="${s.id}"><span class="n">${i + 1}</span>${esc(s.title)}</h2>${s.blocks.map((b) => block(b, l)).join("")}`).join("\n")}
</body></html>`;
}

const out = path.join(__dirname, "../public/handbook");
mkdirSync(out, { recursive: true });
for (const l of ["de", "en"] as const) {
  const tmp = path.join("/tmp", `handbook-${l}.html`);
  writeFileSync(tmp, html(l));
  execFileSync("python3", ["-m", "weasyprint", tmp, path.join(out, LABEL[l].file)], { stdio: "inherit" });
  console.log("ok", LABEL[l].file);
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ExternalLink, FileText, Loader2, X } from "lucide-react";
import type { DuplicateHit, ScanContact, ScanContext, SendResult } from "@/lib/scan/types";

/**
 * PDF-Import: mehrere PDFs von einer Messe wählen, Claude liest pro PDF alle Adressen aus,
 * die Person prüft sie in einer Tabelle, danach gehen die ausgewählten Kontakte einzeln über /api/scan/send
 * nach GHL (Dublettenprüfung, Quelle und Tags der Messe wie beim Scanner).
 */

type RowStatus = "ready" | "sending" | "done" | "duplicate" | "error";

type Row = {
  id: string;
  file: string;
  contact: ScanContact;
  selected: boolean;
  status: RowStatus;
  message: string | null;
  url: string | null;
  dup: DuplicateHit["contact"] | null;
};

type FileState = { name: string; state: "wartet" | "liest" | "fertig" | "fehler"; count: number; error: string | null };

const MAX_BYTES = 18 * 1024 * 1024;

const COLS: { key: keyof ScanContact; label: string; width?: string }[] = [
  { key: "firstName", label: "Vorname" },
  { key: "lastName", label: "Nachname" },
  { key: "company", label: "Firma" },
  { key: "email", label: "E-Mail", width: "14rem" },
  { key: "phone", label: "Telefon" },
  { key: "city", label: "Ort" },
  { key: "country", label: "Land" }
];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; duplicate?: DuplicateHit };
  if (res.status === 401) {
    window.location.href = "/signin";
    throw new Error("Nicht angemeldet");
  }
  if (!res.ok) {
    const err = new Error(json.message || json.error || `HTTP ${res.status}`) as Error & { status: number; duplicate?: DuplicateHit };
    err.status = res.status;
    err.duplicate = json.duplicate;
    throw err;
  }
  return json;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

const fullName = (c: ScanContact) => [c.firstName, c.lastName].filter(Boolean).join(" ") || c.company || c.email || "Ohne Namen";

export function PdfImport() {
  const [ctx, setCtx] = useState<ScanContext | null>(null);
  const [ctxError, setCtxError] = useState<string | null>(null);
  const [eventId, setEventId] = useState("");
  const [extraTags, setExtraTags] = useState("");
  const [files, setFiles] = useState<FileState[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<ScanContext>("/api/scan/context")
      .then((c) => {
        setCtx(c);
        const saved = localStorage.getItem("orbit-scan-event") ?? "";
        if (c.events.some((e) => e.id === saved)) setEventId(saved);
      })
      .catch((err) => setCtxError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (ctx) localStorage.setItem("orbit-scan-event", eventId);
  }, [eventId, ctx]);

  const event = ctx?.events.find((e) => e.id === eventId) ?? null;
  const tags = useMemo(
    () => [...new Set(["pdf-import", ...extraTags.split(",").map((t) => t.trim().slice(0, 60)).filter(Boolean)])],
    [extraTags]
  );

  const patchFile = (name: string, patch: Partial<FileState>) =>
    setFiles((fs) => fs.map((f) => (f.name === name ? { ...f, ...patch } : f)));
  const patchRow = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const setField = (id: string, key: keyof ScanContact, value: string) =>
    setRows((rs) =>
      rs.map((r) =>
        r.id === id
          ? {
              ...r,
              contact: { ...r.contact, [key]: value.trim() ? value : null },
              // Geänderte Zeile nach Fehler oder Dublette wieder sendebereit
              status: r.status === "error" ? "ready" : r.status,
              message: r.status === "error" ? null : r.message
            }
          : r
      )
    );

  async function readFiles(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    const picked = [...list].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (!picked.length) {
      setError("Bitte PDF-Dateien wählen.");
      return;
    }
    setReading(true);
    setFiles(picked.map((f) => ({ name: f.name, state: "wartet", count: 0, error: null })));
    const knownEmails = new Set(rows.map((r) => r.contact.email).filter(Boolean) as string[]);
    for (const f of picked) {
      patchFile(f.name, { state: "liest" });
      try {
        if (f.size > MAX_BYTES) throw new Error("Datei ist zu gross (max. 18 MB) – bitte teilen");
        const pdf = await readAsDataUrl(f);
        const r = await api<{ contacts: ScanContact[] }>("/api/scan/extract-pdf", { method: "POST", body: JSON.stringify({ pdf }) });
        const fresh: Row[] = [];
        r.contacts.forEach((c, i) => {
          // Gleiche E-Mail in mehreren PDFs: nur einmal vorbelegen, die Zeile bleibt sichtbar aber abgewählt
          const dupInBatch = Boolean(c.email && knownEmails.has(c.email));
          if (c.email) knownEmails.add(c.email);
          fresh.push({
            id: `${f.name}-${i}-${Math.random().toString(36).slice(2, 7)}`,
            file: f.name,
            contact: { ...c, notes: [c.notes, `Quelle: PDF ${f.name}`].filter(Boolean).join("\n") },
            selected: !dupInBatch,
            status: "ready",
            message: dupInBatch ? "Gleiche E-Mail schon in der Liste – abgewählt" : null,
            url: null,
            dup: null
          });
        });
        setRows((rs) => [...rs, ...fresh]);
        patchFile(f.name, { state: "fertig", count: fresh.length });
      } catch (err) {
        patchFile(f.name, { state: "fehler", error: err instanceof Error ? err.message : String(err) });
      }
    }
    setReading(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function sendRow(row: Row, confirmUpdate: boolean) {
    patchRow(row.id, { status: "sending", message: null });
    try {
      const r = await api<SendResult>("/api/scan/send", {
        method: "POST",
        body: JSON.stringify({ contact: row.contact, tags, eventId: eventId || null, photos: {}, confirmUpdate })
      });
      patchRow(row.id, {
        status: "done",
        selected: false,
        url: r.contactUrl,
        message: [r.isNew ? "Neu angelegt" : "Aktualisiert", ...r.warnings].join(" · ")
      });
    } catch (err) {
      const e = err as Error & { status?: number; duplicate?: DuplicateHit };
      if (e.status === 409 && e.duplicate?.contact) {
        patchRow(row.id, {
          status: "duplicate",
          dup: e.duplicate.contact,
          url: e.duplicate.contact.url,
          message: `Gibt es schon in GHL: ${e.duplicate.contact.name || e.duplicate.contact.email}`
        });
      } else {
        patchRow(row.id, { status: "error", message: e.message });
      }
    }
  }

  async function sendSelected(confirmUpdate: boolean) {
    setSending(true);
    setError(null);
    // Nacheinander senden: schont das GHL-Limit und hält die Reihenfolge nachvollziehbar
    const todo = rows.filter((r) => r.selected && (confirmUpdate ? r.status === "duplicate" : r.status === "ready" || r.status === "error"));
    for (const r of todo) await sendRow(r, confirmUpdate);
    setSending(false);
  }

  const count = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  const readyCount = rows.filter((r) => r.selected && (r.status === "ready" || r.status === "error")).length;
  const dupCount = rows.filter((r) => r.selected && r.status === "duplicate").length;
  const busy = reading || sending;

  if (ctxError) return <div className="sc-page"><p className="sc-msg sc-msg-error">{ctxError}</p></div>;

  return (
    <div className="sc-page">
      <header className="sc-head">
        <div>
          <h1>PDF-Import</h1>
          <p className="sc-sub">PDFs von der Messe wählen, Claude liest alle Adressen aus, du prüfst sie und sendest sie gesammelt nach GHL.</p>
        </div>
      </header>

      {ctx && !ctx.ghlConfigured && <p className="sc-msg sc-msg-error">GHL ist in Orbit nicht konfiguriert (GHL_API_TOKEN, GHL_LOCATION_ID).</p>}
      {ctx && !ctx.claudeConfigured && <p className="sc-msg sc-msg-error">ANTHROPIC_API_KEY fehlt – PDFs können nicht ausgelesen werden.</p>}
      {ctx && ctx.ghlConfigured && !ctx.user.ghlUserId && (
        <p className="sc-msg sc-msg-warn">Zu deiner E-Mail ({ctx.user.email}) gibt es keinen GHL-User. Kontakte werden ohne Zuweisung angelegt.</p>
      )}
      {error && <p className="sc-msg sc-msg-error">{error}</p>}

      <section className="sc-card">
        <div className="sc-fields">
          <label className="sc-field">
            <span>Messe</span>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} disabled={busy}>
              <option value="">Keine – nur Quelle „Visitenkarte“</option>
              {(ctx?.events ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            <small>Mit Messe bekommt jeder Kontakt Quelle „Messe: …“ und die Tags der Messe aus /messen.</small>
          </label>
          <label className="sc-field">
            <span>Weitere Tags (kommagetrennt)</span>
            <input value={extraTags} onChange={(e) => setExtraTags(e.target.value)} placeholder="z. B. vrm26, nachfassen" disabled={busy} />
            <small>
              Immer dabei: {tags.join(", ")}
              {event ? `, messe-lead, messe-${event.slug}` : ""}
            </small>
          </label>
        </div>
        <div className="sc-actions" style={{ marginTop: "1rem" }}>
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => void readFiles(e.target.files)} />
          <button className="sc-btn sc-btn-primary" onClick={() => fileRef.current?.click()} disabled={busy || !ctx?.claudeConfigured}>
            {reading ? <Loader2 size={16} className="sc-spin" aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />} PDFs wählen und auslesen
          </button>
          {rows.length > 0 && (
            <button className="sc-btn sc-btn-link" onClick={() => { setRows([]); setFiles([]); }} disabled={busy}>
              Liste leeren
            </button>
          )}
        </div>
        {files.length > 0 && (
          <ul className="sc-list" style={{ marginTop: "1rem" }}>
            {files.map((f) => (
              <li key={f.name}>
                <b>{f.name}</b>
                <span className={`sc-muted${f.state === "fehler" ? " sc-err" : ""}`}>
                  {f.state === "wartet" && "wartet …"}
                  {f.state === "liest" && "Claude liest …"}
                  {f.state === "fertig" && `${f.count} Kontakt${f.count === 1 ? "" : "e"} gefunden`}
                  {f.state === "fehler" && `Fehler: ${f.error}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {rows.length > 0 && (
        <section className="sc-card">
          <div className="sc-card-head">
            <h2>{rows.length} Kontakte</h2>
            <span className="sc-muted">
              {count("done")} gesendet · {count("duplicate")} Dubletten · {count("error")} Fehler
            </span>
          </div>
          <div className="sc-table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Alle auswählen"
                      checked={rows.filter((r) => r.status !== "done").every((r) => r.selected)}
                      onChange={(e) => setRows((rs) => rs.map((r) => (r.status === "done" ? r : { ...r, selected: e.target.checked })))}
                      disabled={busy}
                    />
                  </th>
                  {COLS.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  <th>PDF</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${fullName(r.contact)} auswählen`}
                        checked={r.selected}
                        onChange={(e) => patchRow(r.id, { selected: e.target.checked })}
                        disabled={busy || r.status === "done"}
                      />
                    </td>
                    {COLS.map((c) => {
                      const flagged = (r.contact.uncertain ?? []).includes(c.key as string);
                      return (
                        <td key={c.key} className={flagged ? "sc-uncertain" : undefined}>
                          <input
                            className="sc-cell"
                            style={c.width ? { minWidth: c.width } : undefined}
                            value={(r.contact[c.key] as string | null) ?? ""}
                            onChange={(e) => setField(r.id, c.key, e.target.value)}
                            disabled={busy || r.status === "done"}
                            aria-label={`${c.label} von ${fullName(r.contact)}`}
                          />
                        </td>
                      );
                    })}
                    <td className="sc-muted">{r.file}</td>
                    <td>
                      {r.status === "sending" && <Loader2 size={14} className="sc-spin" aria-label="wird gesendet" />}
                      {r.status === "done" && <Check size={14} aria-label="gesendet" />}
                      {r.status === "error" && <X size={14} className="sc-err" aria-label="Fehler" />}
                      {r.message && <span className={`sc-muted${r.status === "error" ? " sc-err" : ""}`}> {r.message}</span>}
                      {r.url && (
                        <>
                          {" "}
                          <a href={r.url} target="_blank" rel="noreferrer" title="In GHL öffnen">
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sc-actions" style={{ marginTop: "1rem", justifyContent: "flex-end" }}>
            {dupCount > 0 && (
              <button className="sc-btn sc-btn-secondary" onClick={() => void sendSelected(true)} disabled={busy}>
                {dupCount} bestehende Kontakte aktualisieren
              </button>
            )}
            <button className="sc-btn sc-btn-primary" onClick={() => void sendSelected(false)} disabled={busy || readyCount === 0 || !ctx?.ghlConfigured}>
              {sending ? <Loader2 size={16} className="sc-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} {readyCount} an GHL senden
            </button>
          </div>
          <p className="sc-hint">Gelb markierte Felder hat Claude unsicher gelesen (Handschrift, kleine Schrift). Bitte im PDF gegenprüfen. Dubletten werden nur auf Wunsch aktualisiert.</p>
        </section>
      )}
    </div>
  );
}

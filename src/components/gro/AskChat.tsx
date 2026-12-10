"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";

import { ProcessText } from "./ProcessText";

type Msg = { role: "user" | "assistant"; content: string; tools?: string[]; processes?: { key: string; title: string }[]; error?: boolean };

const EXAMPLES = ["Wer reist heute an und ist noch nicht verifiziert?", "Welche Gäste checken morgen in Villa … ein?", "Was ist der Ablauf bei einer Zusatzperson?", "Wie sind die Check-in-Zeiten und Hausregeln bei …?"];

/** Chat für GRO: Fragen an Claude mit lesendem Zugriff auf Elev8 (Server prüft Zugriff und Mandant). */
export function AskChat({ tenant }: { tenant: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // Mandantenwechsel beginnt ein neues Gespräch
  useEffect(() => {
    setMsgs([]);
  }, [tenant]);
  // Geschweifte Klammern sind Pflicht: React behandelt einen Rückgabewert als Aufräumfunktion und stürzt sonst ab
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy]);

  async function send(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: question }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/gro/fragen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.filter((m) => !m.error).slice(-20).map(({ role, content }) => ({ role, content })) })
      });
      const j = (await res.json().catch(() => ({}))) as { answer?: string; tools?: { name: string; ok: boolean }[]; processes?: { key: string; title: string }[]; error?: string; message?: string };
      if (!res.ok || !j.answer) {
        const msg = res.status === 429 ? "Zu viele Fragen in kurzer Zeit. Bitte etwas warten." : j.message || "Die Anfrage ist fehlgeschlagen.";
        setMsgs([...next, { role: "assistant", content: msg, error: true }]);
      } else {
        setMsgs([...next, { role: "assistant", content: j.answer, tools: [...new Set((j.tools ?? []).filter((t) => t.ok).map((t) => t.name))], processes: j.processes ?? [] }]);
      }
    } catch {
      setMsgs([...next, { role: "assistant", content: "Keine Verbindung. Bitte erneut versuchen.", error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gr-card gr-ask">
      <div className="gr-ask-log" aria-live="polite">
        {!msgs.length && (
          <div className="gr-ask-empty">
            <p className="gr-muted">Beispiele:</p>
            <div className="gr-ask-examples">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" className="gr-btn gr-btn-secondary" onClick={() => setText(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`gr-ask-msg gr-ask-${m.role}${m.error ? " gr-ask-error" : ""}`}>
            <div className="gr-ask-text">{m.processes?.length ? <ProcessText text={m.content} keys={new Set(m.processes.map((x) => x.key))} /> : m.content}</div>
            {!!m.processes?.length && (
              <div className="gr-ask-src">Prozess: {m.processes.map((x, k) => (<span key={x.key}>{k > 0 && ", "}<a className="gr-ref" href={`/gro/prozesse/${x.key}`}>{x.key} {x.title}</a></span>))}</div>
            )}
            {!!m.tools?.length && <div className="gr-muted gr-ask-src">Quelle: Elev8 ({m.tools.join(", ")})</div>}
          </div>
        ))}
        {busy && <div className="gr-ask-msg gr-ask-assistant gr-muted">Schaut in Elev8 nach…</div>}
        <div ref={end} />
      </div>
      <form
        className="gr-ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(text);
            }
          }}
          rows={2}
          maxLength={6000}
          placeholder="Frage stellen, z. B. wer morgen anreist"
          aria-label="Frage"
        />
        <button type="submit" className="gr-btn gr-btn-primary" disabled={busy || !text.trim()}>
          <Send size={14} aria-hidden="true" />
          Fragen
        </button>
      </form>
      <p className="gr-muted gr-ask-note">Nur lesend. Antworten bitte bei wichtigen Entscheiden in Elev8 gegenprüfen. Fragen werden protokolliert.</p>
    </section>
  );
}

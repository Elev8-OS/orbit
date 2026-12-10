"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Trash2 } from "lucide-react";

export type StepFileView = { id: string; name: string; caption: string; image: boolean };

export function StepFiles({ processKey, step, files, admin }: { processKey: string; step: number; files: StepFileView[]; admin: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true);
    setErr("");
    try {
      const body = new FormData();
      body.set("key", processKey);
      body.set("step", String(step));
      Array.from(list).forEach((f) => body.append("file", f));
      const res = await fetch("/api/gro/dateien", { method: "POST", body });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setErr(j.error ?? "Hochladen fehlgeschlagen");
      else router.refresh();
    } catch {
      setErr("Hochladen fehlgeschlagen");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(f: StepFileView) {
    if (!window.confirm(`„${f.caption || f.name}“ löschen?`)) return;
    const res = await fetch(`/api/gro/dateien/${f.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else setErr("Löschen fehlgeschlagen");
  }

  const images = files.filter((f) => f.image);
  const others = files.filter((f) => !f.image);
  if (!admin && files.length === 0) return null;

  return (
    <div className="gr-files">
      {images.length > 0 && (
        <div className="gr-files-imgs">
          {images.map((f) => (
            <figure key={f.id}>
              <a href={`/api/gro/dateien/${f.id}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/gro/dateien/${f.id}`} alt={f.caption || f.name} loading="lazy" />
              </a>
              {(f.caption || admin) && (
                <figcaption>
                  <span>{f.caption}</span>
                  {admin && <button type="button" className="gr-files-del" onClick={() => remove(f)} aria-label="Löschen"><Trash2 size={14} /></button>}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="gr-files-list">
          {others.map((f) => (
            <li key={f.id}>
              <Paperclip size={14} />
              <a href={`/api/gro/dateien/${f.id}`} target="_blank" rel="noreferrer">{f.caption || f.name}</a>
              {admin && <button type="button" className="gr-files-del" onClick={() => remove(f)} aria-label="Löschen"><Trash2 size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <div className="gr-files-add">
          <input ref={input} type="file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv,.docx,.xlsx,.pptx" onChange={(e) => upload(e.target.files)} />
          <button type="button" className="gr-btn gr-btn-secondary gr-btn-small" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Lädt hoch…" : "Bild oder Datei hochladen"}
          </button>
          {err && <span className="gr-files-err">{err}</span>}
        </div>
      )}
    </div>
  );
}

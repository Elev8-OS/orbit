"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileText, Plus, Trash2, X } from "lucide-react";

type Pos = { text: string; amount: string; unitPrice: string };
type Draft = { currency: string; country: string; swiss: boolean; reverse: boolean; missingVatId: boolean; positions: { text: string; amount: number; unitPrice: number }[] };

const num = (v: string) => Number(v.replace(",", "."));
const money = (n: number, currency: string) => `${currency} ${n.toLocaleString("de-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Positionen der Rechnung vor dem Erstellen in bexio prüfen und anpassen (Rabatt, Zusatzkosten). */
export function InvoiceCreateDialog({
  open,
  onClose,
  onboardingId,
  onCreated
}: {
  open: boolean;
  onClose: () => void;
  onboardingId: string;
  onCreated: (invoice: { number: string; url: string }) => void;
}) {
  const t = useTranslations("offerten.invoiceDialog");
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rows, setRows] = useState<Pos[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      setDraft(null);
      dialog.showModal();
      fetch(`/api/offerten/onboarding/${onboardingId}/invoice`)
        .then((r) => r.json())
        .then((d: Draft & { error?: string }) => {
          if (d.error) throw new Error(d.error);
          setDraft(d);
          setRows(d.positions.map((p) => ({ text: p.text, amount: String(p.amount), unitPrice: String(p.unitPrice) })));
        })
        .catch((e) => setError(e instanceof Error ? e.message : t("failed")));
    }
    if (!open && dialog.open) dialog.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (i: number, patch: Partial<Pos>) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const valid = rows.length > 0 && rows.every((r) => r.text.trim() && num(r.amount) > 0 && Number.isFinite(num(r.unitPrice)));
  const total = rows.reduce((sum, r) => sum + (num(r.amount) || 0) * (num(r.unitPrice) || 0), 0);
  const currency = draft?.currency ?? "";

  const create = async () => {
    if (!valid) return setError(t("invalid"));
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/offerten/onboarding/${onboardingId}/invoice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ positions: rows.map((r) => ({ text: r.text.trim(), amount: num(r.amount), unitPrice: num(r.unitPrice) })) })
    }).catch(() => null);
    setBusy(false);
    const data = (await res?.json().catch(() => null)) as { number?: string; url?: string; error?: string } | null;
    if (res?.ok && data?.number) {
      onCreated({ number: data.number, url: data.url ?? "" });
      return;
    }
    setError(data?.error ?? t("failed"));
  };

  return (
    <dialog ref={ref} className="dialog of-send-dialog" onClose={onClose} aria-labelledby="of-inv-create-title" style={{ maxWidth: 760, width: "92vw" }}>
      <div className="dialog-head">
        <h2 id="of-inv-create-title">{t("title")}</h2>
        <button type="button" className="icon-button" onClick={() => ref.current?.close()} aria-label={t("close")}>
          <X size={18} />
        </button>
      </div>
      <div className="dialog-body">
        {!draft && !error && <p className="of-muted">{t("loading")}</p>}
        {draft && (
          <>
            <p className="of-muted of-small">{t("hint")}</p>
            <div style={{ display: "grid", gap: 10 }}>
              {rows.map((r, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 70px 110px 110px 32px", gap: 8, alignItems: "start" }}>
                  <textarea rows={2} value={r.text} onChange={(e) => set(i, { text: e.target.value })} aria-label={t("text")} placeholder={t("text")} />
                  <input className="of-input" inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} aria-label={t("amount")} placeholder={t("amount")} />
                  <input className="of-input" inputMode="decimal" value={r.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} aria-label={t("unitPrice")} placeholder={t("unitPrice")} />
                  <span style={{ alignSelf: "center", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{money((num(r.amount) || 0) * (num(r.unitPrice) || 0), currency)}</span>
                  <button type="button" className="icon-button" onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))} aria-label={t("remove")}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
              <button type="button" className="button-ghost" onClick={() => setRows((cur) => [...cur, { text: "", amount: "1", unitPrice: "0" }])}>
                <Plus size={16} aria-hidden="true" /> {t("add")}
              </button>
              <strong>
                {t("total")}: {money(total, currency)}
              </strong>
            </div>
            {draft.reverse && draft.missingVatId && <p className="form-error">{t("vatIdMissing")}</p>}
            <p className="of-muted of-small">{draft.swiss ? t("vatSwiss") : draft.reverse ? t("vatReverse") : t("vatNone")}</p>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button-secondary" onClick={() => ref.current?.close()}>
            {t("cancel")}
          </button>
          <button type="button" className="button-yellow" onClick={create} disabled={!draft || busy || !valid}>
            <FileText size={16} aria-hidden="true" />
            {busy ? t("creating") : t("create")}
          </button>
        </div>
      </div>
    </dialog>
  );
}

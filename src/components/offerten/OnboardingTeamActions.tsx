"use client";

import { useState } from "react";
import { InvoiceCreateDialog } from "./InvoiceCreateDialog";
import { InvoiceSendDialog } from "./InvoiceSendDialog";
import { Copy, ExternalLink, FileText, Mail, Rocket, RotateCcw, Send, Sparkles } from "lucide-react";

/** Aktionen des Teams auf der Onboarding-Seite: Link für den Kunden kopieren, live markieren, wieder öffnen. */
export function OnboardingTeamActions({
  id,
  customerPath,
  status: initial,
  step,
  legacy,
  invoice,
  user,
  provider,
  labels
}: {
  id: string;
  customerPath: string;
  status: "open" | "live";
  /** Offener Schritt: Phase, ob er der letzte ist, ob die Checkliste schon an den Kunden ging; null bei älteren Onboardings */
  step: { phase: string; isLast: boolean; sent: boolean; first: boolean; final: boolean } | null;
  /** Onboarding aus der Zeit vor den drei Schritten */
  legacy: boolean;
  /** bexio-Rechnung über die Onboarding Fee: ob möglich, und was schon besteht */
  invoice: { enabled: boolean; number: string | null; url: string | null; error: string | null; sentTo: string | null; recipient: string; paidLabel: string | null; openedLabel: string | null };
  user: { email: string };
  provider: "graph" | "resend" | null;
  labels: { invoiceCreate: string; invoiceOpen: string; invoiceReset: string; invoiceResetConfirm: string; invoiceSend: string; invoiceSentTo: string; convert: string; convertHint: string; advance: string; advanceLast: string; advanceHint: string; notes: string; send: string; sendFinal: string; sent: string; generated: string; copyLink: string; copied: string; customerView: string; markLive: string; reopen: string; failed: string };
}) {
  const [status, setStatus] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [notes, setNotes] = useState("");
  const [info, setInfo] = useState("");
  const [sentFlag, setSentFlag] = useState(step?.sent ?? false);

  const advance = async () => {
    setBusy(true);
    setError(false);
    setInfo("");
    const res = await fetch(`/api/offerten/onboarding/${id}/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: notes.trim() || undefined })
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setInfo(labels.generated);
      window.location.reload();
    } else setError(true);
  };

  const [bill, setBill] = useState(invoice);
  const resetInvoice = async () => {
    if (!window.confirm(labels.invoiceResetConfirm)) return;
    setBusy(true);
    const res = await fetch(`/api/offerten/onboarding/${id}/invoice`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (res?.ok) setBill({ ...bill, number: null, url: null, error: null, sentTo: null, paidLabel: null, openedLabel: null });
    else setBill({ ...bill, error: ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? labels.failed });
  };

  const [sendOpen, setSendOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const convert = async () => {
    setBusy(true);
    setError(false);
    const res = await fetch(`/api/offerten/onboarding/${id}/convert`, { method: "POST" }).catch(() => null);
    setBusy(false);
    if (res?.ok) window.location.reload();
    else setError(true);
  };

  const send = async () => {
    setBusy(true);
    setError(false);
    const res = await fetch(`/api/offerten/onboarding/${id}/send`, { method: "POST" }).catch(() => null);
    setBusy(false);
    if (res?.ok) setSentFlag(true);
    else setError(true);
  };

  const setLive = async (next: "open" | "live") => {
    setBusy(true);
    setError(false);
    const res = await fetch(`/api/offerten/onboarding/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next })
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) setStatus(next);
    else setError(true);
  };

  return (
    <div className="of-editor-actions" style={{ flexWrap: "wrap" }}>
      <button
        type="button"
        className="button-secondary"
        onClick={async () => {
          await navigator.clipboard?.writeText(`${window.location.origin}${customerPath}`).catch(() => null);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Copy size={16} aria-hidden="true" /> {copied ? labels.copied : labels.copyLink}
      </button>
      <a className="button-secondary" href={customerPath} target="_blank" rel="noreferrer">
        <ExternalLink size={16} aria-hidden="true" /> {labels.customerView}
      </a>
      {status === "open" ? (
        <button type="button" className="button-yellow" disabled={busy} onClick={() => setLive("live")}>
          <Rocket size={16} aria-hidden="true" /> {labels.markLive}
        </button>
      ) : (
        <button type="button" className="button-ghost" disabled={busy} onClick={() => setLive("open")}>
          <RotateCcw size={16} aria-hidden="true" /> {labels.reopen}
        </button>
      )}
      {bill.url ? (
        <a className="button-secondary" href={`/api/offerten/onboarding/${id}/invoice/pdf`} target="_blank" rel="noreferrer">
          <ExternalLink size={16} aria-hidden="true" /> {labels.invoiceOpen} {bill.number}
        </a>
      ) : (
        bill.enabled && (
          <button type="button" className="button-secondary" disabled={busy} onClick={() => setCreateOpen(true)}>
            <FileText size={16} aria-hidden="true" /> {labels.invoiceCreate}
          </button>
        )
      )}
      {bill.url && (
        <>
          {!bill.sentTo && (
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setSendOpen(true)}>
              <Send size={16} aria-hidden="true" /> {labels.invoiceSend}
            </button>
          )}
          <button type="button" className="button-ghost" disabled={busy} onClick={resetInvoice}>
            <RotateCcw size={16} aria-hidden="true" /> {labels.invoiceReset}
          </button>
        </>
      )}
      {bill.sentTo && (
        <span className="muted" style={{ alignSelf: "center", fontSize: 14 }}>
          {labels.invoiceSentTo.replace("{to}", bill.sentTo)}
          {bill.openedLabel ? ` · ${bill.openedLabel}` : ""}
          {bill.paidLabel ? ` · ${bill.paidLabel}` : ""}
        </span>
      )}
      {bill.error && <p className="form-error" style={{ flexBasis: "100%" }}>{bill.error}</p>}
      {legacy && (
        <div style={{ flexBasis: "100%" }}>
          <button type="button" className="button-yellow" disabled={busy} onClick={convert}>
            <Sparkles size={16} aria-hidden="true" /> {labels.convert}
          </button>
          <p className="of-hint">{labels.convertHint}</p>
        </div>
      )}
      {step && ((!step.isLast && !step.first) || step.final) && !sentFlag && (
        <button type="button" className="button-yellow" disabled={busy} onClick={send}>
          <Mail size={16} aria-hidden="true" /> {step.final ? labels.sendFinal : labels.send}
        </button>
      )}
      {step && !step.first && sentFlag && <span className="of-muted of-small">{labels.sent}</span>}
      {step && !step.final && (
        <div style={{ flexBasis: "100%" }}>
          <label className="of-field">
            <span className="field-label">{labels.notes}</span>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <span className="of-hint">{labels.advanceHint}</span>
          </label>
          <button type="button" className="button-secondary" disabled={busy} onClick={advance}>
            <Sparkles size={16} aria-hidden="true" /> {step.isLast ? labels.advanceLast : labels.advance}
          </button>
        </div>
      )}
      {info && <p className="of-muted of-small">{info}</p>}
      {error && <p className="form-error">{labels.failed}</p>}
      <InvoiceCreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onboardingId={id}
        onCreated={(inv) => {
          setCreateOpen(false);
          setBill({ ...bill, enabled: true, number: inv.number, url: inv.url, error: null, sentTo: null, paidLabel: null, openedLabel: null });
        }}
      />
      <InvoiceSendDialog
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        onboardingId={id}
        number={bill.number ?? ""}
        user={user}
        provider={provider}
        onSent={(to) => {
          setSendOpen(false);
          setBill({ ...bill, error: null, sentTo: to, paidLabel: null, openedLabel: null });
        }}
      />
    </div>
  );
}

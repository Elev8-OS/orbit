"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Paperclip, Send, X } from "lucide-react";

const splitEmails = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(Boolean);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

/** Rechnung senden: Empfänger, Kopie, Blindkopie, Betreff und Text vor dem Versand anpassen, wie bei der Offerte. */
export function InvoiceSendDialog({
  open,
  onClose,
  onboardingId,
  number,
  user,
  provider,
  onSent
}: {
  open: boolean;
  onClose: () => void;
  onboardingId: string;
  number: string;
  user: { email: string };
  provider: "graph" | "resend" | null;
  onSent: (to: string) => void;
}) {
  const t = useTranslations("offerten.sendDialog");
  const ref = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [state, setState] = useState<"loading" | "idle" | "sending" | "sent">("loading");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      setState("loading");
      dialog.showModal();
      fetch(`/api/offerten/onboarding/${onboardingId}/invoice/send`)
        .then((r) => r.json())
        .then((d: { to?: string; subject?: string; body?: string; error?: string }) => {
          if (d.error) throw new Error(d.error);
          setTo(d.to ?? "");
          setCc("");
          setBcc("");
          setSubject(d.subject ?? "");
          setBody(d.body ?? "");
          setState("idle");
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : t("errors.default"));
          setState("idle");
        });
    }
    if (!open && dialog.open) dialog.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const send = async () => {
    const toList = splitEmails(to);
    const ccList = splitEmails(cc);
    const bccList = splitEmails(bcc);
    if (!toList.length || ![...toList, ...ccList, ...bccList].every(isEmail) || !subject.trim() || !body.trim()) {
      setError(t("errors.invalidInvoice"));
      return;
    }
    setState("sending");
    setError(null);
    const res = await fetch(`/api/offerten/onboarding/${onboardingId}/invoice/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: toList, cc: ccList, bcc: bccList, subject, body })
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { error?: string; to?: string } | null;
    if (res?.ok) {
      setSentTo(data?.to ?? toList.join(", "));
      setState("sent");
      return;
    }
    setState("idle");
    setError(data?.error ?? t("errors.default"));
  };

  return (
    <dialog ref={ref} className="dialog of-send-dialog" onClose={() => (state === "sent" ? onSent(sentTo) : onClose())} aria-labelledby="of-invoice-title">
      <div className="dialog-head">
        <h2 id="of-invoice-title">{state === "sent" ? t("invoiceSuccess") : t("invoiceTitle", { number })}</h2>
        <button type="button" className="icon-button" onClick={() => ref.current?.close()} aria-label={t("close")}>
          <X size={18} />
        </button>
      </div>
      {state === "sent" ? (
        <div className="dialog-body">
          <p className="dialog-success">
            <CheckCircle2 size={22} aria-hidden="true" className="of-ok-icon" />
            <span>{t("invoiceSuccessHint", { to: sentTo })}</span>
          </p>
          <div className="dialog-actions">
            <button type="button" className="button-dark" onClick={() => ref.current?.close()}>
              {t("close")}
            </button>
          </div>
        </div>
      ) : (
        <div className="dialog-body">
          {!provider && <p className="form-error">{t("notConfigured")}</p>}
          <p className="of-muted of-small">
            {t("from", { email: user.email })} {provider === "graph" ? t("viaGraph") : provider === "resend" ? t("viaResend") : ""}
          </p>
          <label className="field">
            <span className="field-label">{t("to")}</span>
            <input className="of-input" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} disabled={state === "loading"} />
          </label>
          <label className="field">
            <span className="field-label">{t("cc")}</span>
            <input className="of-input" inputMode="email" value={cc} onChange={(e) => setCc(e.target.value)} placeholder={t("ccHint")} />
          </label>
          <label className="field">
            <span className="field-label">{t("bcc")}</span>
            <input className="of-input" inputMode="email" value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder={t("ccHint")} />
          </label>
          <label className="field">
            <span className="field-label">{t("subject")}</span>
            <input className="of-input" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={state === "loading"} />
          </label>
          <label className="field">
            <span className="field-label">{t("body")}</span>
            <textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} disabled={state === "loading"} />
          </label>
          <p className="of-muted of-small">
            <Paperclip size={14} aria-hidden="true" /> {t("invoiceAttachment")}
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" className="button-secondary" onClick={() => ref.current?.close()}>
              {t("cancel")}
            </button>
            <button type="button" className="button-yellow" onClick={send} disabled={state !== "idle" || !provider}>
              <Send size={16} aria-hidden="true" />
              {state === "sending" ? t("sending") : t("send")}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

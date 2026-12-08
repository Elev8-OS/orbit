import { sql } from "@/lib/db";
import * as bexio from "./bexio";
import * as ghl from "./ghl";
import { getOnboarding, type Onboarding } from "./onboarding";
import { getQuote, logEvent, type Quote } from "./store";
import { getSettings } from "./settings";
import { isReverseCharge } from "./settings-shared";
import { DOC_LABELS } from "./quote";
import { sendQuoteMail } from "./mailer";
import { reportProblem } from "@/lib/platform/alerts";

/** Onboarding-Position(en) der Offerte: Betrag netto und Text. */
export function onboardingFee(quote: Quote): { net: number; text: string } | null {
  const lines = quote.lines.filter((l) => l.id.startsWith("onboarding-"));
  const net = lines.reduce((sum, l) => sum + l.qty * l.unitPrice * (1 - (l.discountPercent || 0) / 100), 0);
  if (net <= 0) return null;
  const text = lines.map((l) => [l.title, l.detail].filter(Boolean).join(": ")).join("\n");
  return { net: Math.round(net * 100) / 100, text };
}

/** Sprache der Rechnung und der Mail: DE/AT/CH/LI deutsch, sonst englisch. */
export const invoiceLang = (country: string): "de" | "en" => (["DE", "AT", "CH", "LI"].includes(country.toUpperCase()) ? "de" : "en");

/** Zahlungsfrist der Onboarding-Rechnung in Tagen */
export const DUE_DAYS = 10;

export type InvoicePosition = { text: string; amount: number; unitPrice: number };

/** Vorschlag für die Positionen: eine pro Onboarding-Zeile der Offerte, Preis netto nach Rabatt. */
export function defaultPositions(quote: Quote): InvoicePosition[] {
  return quote.lines
    .filter((l) => l.id.startsWith("onboarding-"))
    .map((l) => ({
      text: [l.title, l.detail].filter(Boolean).join(": "),
      amount: l.qty,
      unitPrice: Math.round(l.unitPrice * (1 - (l.discountPercent || 0) / 100) * 100) / 100
    }))
    .filter((p) => p.amount > 0);
}

export async function invoiceDraft(onboardingId: string): Promise<{ ok: true; currency: string; country: string; swiss: boolean; reverse: boolean; missingVatId: boolean; positions: InvoicePosition[] } | { ok: false; error: string }> {
  const o = await getOnboarding(onboardingId);
  if (!o) return { ok: false, error: "Onboarding nicht gefunden" };
  const quote = await getQuote(o.quoteId);
  if (!quote) return { ok: false, error: "Offerte nicht gefunden" };
  const country = (quote.acceptance?.country || quote.recipient.country || "").toUpperCase();
  return { ok: true, currency: quote.currency, country, swiss: country === "CH", reverse: isReverseCharge(country, await getSettings()), missingVatId: !(quote.acceptance?.vatId || quote.recipient.vatId), positions: defaultPositions(quote) };
}

export type InvoiceResult = { ok: true; number: string; url: string } | { ok: false; error: string };

/**
 * Rechnung über die Onboarding Fee in bexio (Entwurf) mit Kontakt, danach Nummer und Link in GHL.
 * Läuft einmal pro Onboarding. Versand bleibt manuell in bexio.
 */
export async function invoiceOnboardingFee(onboardingId: string, actor: string, custom?: InvoicePosition[]): Promise<InvoiceResult> {
  if (!(await bexio.bexioConfigured())) return { ok: false, error: "bexio nicht konfiguriert" };
  const onboarding = await getOnboarding(onboardingId);
  if (!onboarding) return { ok: false, error: "Onboarding nicht gefunden" };
  if (onboarding.invoice) return { ok: true, number: onboarding.invoice.number, url: onboarding.invoice.url };
  const quote = await getQuote(onboarding.quoteId);
  if (!quote) return { ok: false, error: "Offerte nicht gefunden" };
  const fee = onboardingFee(quote);
  const positions = custom?.length ? custom : defaultPositions(quote);
  if (!positions.length || (!custom?.length && !fee)) return { ok: false, error: "Keine Onboarding Fee in der Offerte" };
  const net = Math.round(positions.reduce((sum, p) => sum + p.amount * p.unitPrice, 0) * 100) / 100;

  // Atomar reservieren, damit zwei Auslöser nicht zwei Rechnungen anlegen
  const claimed = await sql`UPDATE onboardings SET bexio_error = 'in Arbeit', updated_at = now() WHERE id = ${onboarding.id} AND bexio_invoice_id IS NULL AND (bexio_error IS DISTINCT FROM 'in Arbeit' OR updated_at < now() - interval '10 minutes') RETURNING id`;
  if (!claimed.length) return { ok: false, error: "Rechnung wird schon erstellt" };
  try {
    const acc = quote.acceptance;
    const country = (acc?.country || quote.recipient.country || "").toUpperCase();
    const contact = await bexio.findOrCreateContact({
      company: acc?.company || quote.recipient.company || "",
      name: acc?.name || quote.recipient.name || onboarding.contactName,
      email: acc?.email || quote.recipient.email || onboarding.contactEmail,
      addressLines: acc?.addressLines?.length ? acc.addressLines : quote.recipient.addressLines,
      country
    });
    // Fusstext in der Sprache des Landes (DE/AT/CH/LI deutsch, sonst englisch): Ansprechpartner, bei Reverse Charge der Hinweis mit USt-IdNr.
    const lang = invoiceLang(country);
    const labels = DOC_LABELS[lang];
    const vatId = acc?.vatId || quote.recipient.vatId || "";
    const owner = quote.ownerName || onboarding.ownerName;
    const taxNote = [
      lang === "de" ? `Zahlbar innert ${DUE_DAYS} Tagen.` : `Payable within ${DUE_DAYS} days.`,
      owner ? `${lang === "de" ? "Ihr Ansprechpartner" : "Your contact"}: ${owner}` : "",
      isReverseCharge(country, await getSettings()) ? (country === "DE" ? labels.reverseCharge : labels.reverseChargeEu) : "",
      isReverseCharge(country, await getSettings()) && vatId ? `${lang === "de" ? "USt-IdNr. des Leistungsempfängers" : "Customer VAT ID"}: ${vatId}` : ""
    ]
      .filter(Boolean)
      .join("\n");
    const invoice = await bexio.createInvoice({
      contactId: contact.id,
      currency: quote.currency,
      title: "Onboarding Elev8 Suite",
      positions,
      swiss: country === "CH",
      note: taxNote,
      language: lang,
      dueDays: DUE_DAYS,
      reference: `orbit:${quote.number}`
    });
    const url = bexio.invoiceUrl(invoice.id);
    await sql`UPDATE onboardings SET bexio_invoice_id = ${String(invoice.id)}, bexio_invoice_nr = ${invoice.number}, bexio_invoice_url = ${url},
      bexio_invoiced_at = now(), bexio_error = NULL WHERE id = ${onboarding.id}`;
    await logEvent(quote.id, actor, "bexio_invoice", { number: invoice.number, contactCreated: contact.created, net, currency: quote.currency });
    await toGhl(onboarding, invoice.number, url);
    return { ok: true, number: invoice.number, url };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : String(err);
    console.error(`bexio-Rechnung ${onboarding.id}:`, err);
    await sql`UPDATE onboardings SET bexio_error = ${message} WHERE id = ${onboarding.id}`.catch(() => {});
    await logEvent(quote.id, actor, "bexio_invoice_failed", { error: message }).catch(() => {});
    await reportProblem("bexio", `Rechnung für ${onboarding.company || onboarding.contactName} konnte nicht erstellt werden`, { detail: message, key: `invoice-${onboarding.id}`, path: `/offerten/onboarding/${onboarding.id}` });
    return { ok: false, error: message };
  }
}

/** Nummer und Link im GHL-Kontakt: als Notiz und, wenn GHL_BEXIO_FIELD_KEY gesetzt ist, in einem Textfeld. */
async function toGhl(onboarding: Onboarding, number: string, url: string) {
  if (!onboarding.ghlContactId || !ghl.ghlConfigured()) return;
  await ghl.addNote(onboarding.ghlContactId, `bexio-Rechnung Onboarding Fee (Entwurf): ${number}\n${url}`).catch((e) => console.error("GHL-Notiz bexio:", e));
  const key = process.env.GHL_BEXIO_FIELD_KEY?.trim();
  if (key) await ghl.setContactFields(onboarding.ghlContactId, { [key]: `${number} ${url}` }, { overwrite: true }).catch((e) => console.error("GHL-Feld bexio:", e));
}

const base = () => (process.env.AUTH_URL || "").replace(/\/+$/, "");
export const invoicePdfUrl = (token: string) => `${base()}/api/offerten/public/onboarding/${token}/invoice-pdf`;

/** Entwurf in bexio löschen (nur solange er Entwurf ist und nicht versendet wurde) und die Verknüpfung lösen. */
export async function resetOnboardingInvoice(onboardingId: string, actor: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const o = await getOnboarding(onboardingId);
  if (!o) return { ok: false, error: "Onboarding nicht gefunden" };
  if (o.invoice) {
    try {
      const status = await bexio.invoiceStatus(o.invoice.id);
      // Versendete Rechnungen lassen sich in bexio nicht löschen: dort stornieren, dann hier lösen
      if (status !== null && bexio.paymentState(status) !== "canceled") {
        if (o.invoice.sentAt) return { ok: false, error: "Die Rechnung wurde schon versendet. Bitte zuerst in bexio stornieren, dann lässt sie sich hier zurücksetzen." };
        if (!bexio.isDraft(status)) return { ok: false, error: "Die Rechnung ist in bexio nicht mehr im Entwurf. Bitte dort stornieren oder löschen." };
        await bexio.deleteInvoice(o.invoice.id);
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message.slice(0, 300) : String(err) };
    }
  }
  await sql`UPDATE onboardings SET bexio_invoice_id = NULL, bexio_invoice_nr = NULL, bexio_invoice_url = NULL, bexio_invoiced_at = NULL, bexio_error = NULL, bexio_sent_at = NULL, bexio_sent_to = NULL, bexio_status = NULL, bexio_paid_at = NULL, bexio_opened_at = NULL, bexio_open_count = 0, updated_at = now() WHERE id = ${o.id}`;
  const quote = await getQuote(o.quoteId);
  if (quote && o.invoice) await logEvent(quote.id, actor, "bexio_invoice_reset", { number: o.invoice.number }).catch(() => {});
  return { ok: true };
}

type MailDefaults = { to: string; subject: string; text: string; lang: "de" | "en" };

/** Vorschlag für die Rechnungsmail: Empfänger, Betreff und Text in der Sprache des Landes. */
function mailDefaults(o: Onboarding, quote: Quote, userName: string): MailDefaults {
  const country = (quote.acceptance?.country || quote.recipient.country || "").toUpperCase();
  const lang = invoiceLang(country);
  const name = (quote.acceptance?.name || quote.recipient.name || o.contactName).trim();
  const first = name.split(/\s+/)[0] || name;
  const link = invoicePdfUrl(o.token);
  const nr = o.invoice?.number ?? "";
  const du = lang === "de" && o.addressForm === "du";
  const text =
    lang === "en"
      ? `Hello ${first},\n\nplease find attached invoice ${nr} for your Elev8 Suite onboarding.\n\n[Download invoice here](${link})\n\nIf you have any questions, just reply to this email.\n\nBest regards\n${userName}`
      : du
        ? `Hallo ${first}\n\nanbei findest du die Rechnung ${nr} für dein Onboarding von Elev8 Suite als PDF.\n\n[Rechnung hier herunterladen](${link})\n\nBei Fragen antworte einfach auf diese Mail.\n\nFreundliche Grüsse\n${userName}`
        : `Guten Tag ${name}\n\nanbei erhalten Sie die Rechnung ${nr} für Ihr Onboarding von Elev8 Suite als PDF.\n\n[Rechnung hier herunterladen](${link})\n\nBei Fragen antworten Sie einfach auf diese Mail.\n\nFreundliche Grüsse\n${userName}`;
  return {
    to: (quote.acceptance?.email || o.contactEmail || "").trim().toLowerCase(),
    subject: lang === "en" ? `Invoice ${nr} – Elev8 Suite onboarding` : `Rechnung ${nr} – Onboarding Elev8 Suite`,
    text,
    lang
  };
}

export async function invoiceMailPreview(onboardingId: string, userName: string): Promise<{ ok: true; to: string; subject: string; body: string } | { ok: false; error: string }> {
  const o = await getOnboarding(onboardingId);
  if (!o?.invoice) return { ok: false, error: "Es gibt noch keine Rechnung" };
  const quote = await getQuote(o.quoteId);
  if (!quote) return { ok: false, error: "Offerte nicht gefunden" };
  const d = mailDefaults(o, quote, userName);
  return { ok: true, to: d.to, subject: d.subject, body: d.text };
}

export type InvoiceMailInput = { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string };

/**
 * Rechnung an den Kunden senden: in bexio freigeben, PDF holen, Mail aus dem Postfach der Person mit PDF im Anhang und Download-Link,
 * danach in bexio als versendet markieren. Scheitert die Mail, geht die Rechnung zurück in den Entwurf.
 */
export async function sendOnboardingInvoice(onboardingId: string, user: { name: string; email: string }, input: InvoiceMailInput): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const o = await getOnboarding(onboardingId);
  if (!o?.invoice) return { ok: false, error: "Es gibt noch keine Rechnung" };
  if (o.invoice.sentAt) return { ok: false, error: "Die Rechnung wurde schon versendet" };
  const quote = await getQuote(o.quoteId);
  if (!quote) return { ok: false, error: "Offerte nicht gefunden" };
  const to = input.to.join(", ");
  const claimed = await sql`UPDATE onboardings SET bexio_sent_at = now(), bexio_sent_to = ${to} WHERE id = ${o.id} AND bexio_sent_at IS NULL RETURNING id`;
  if (!claimed.length) return { ok: false, error: "Die Rechnung wird gerade versendet" };
  const id = o.invoice.id;
  let issued = false;
  try {
    const status = await bexio.invoiceStatus(id);
    if (status === null) throw new Error("Die Rechnung gibt es in bexio nicht mehr. Bitte zurücksetzen und neu erstellen.");
    if (bexio.isDraft(status)) {
      // Rechnungsdatum und Fälligkeit zählen ab dem Versand. Gelingt das nicht, bleibt das Datum vom Erstellen.
      await bexio.setInvoiceDates(id, DUE_DAYS).catch((e) => reportProblem("bexio", `Datum und Fälligkeit von ${o.invoice?.number ?? ""} nicht gesetzt (Rechnung wurde trotzdem versendet)`, { level: "warning", detail: e instanceof Error ? e.message : String(e), key: "set-dates" }));
      await bexio.issueInvoice(id);
      issued = true;
    }
    const pdf = await bexio.invoicePdf(id);
    const link = invoicePdfUrl(o.token);
    // Der Download-Link bleibt immer in der Mail, auch wenn der Text angepasst wurde
    const text = input.body.includes(link) ? input.body : `${input.body.trimEnd()}\n\n[${mailDefaults(o, quote, user.name).lang === "en" ? "Download invoice here" : "Rechnung hier herunterladen"}](${link})`;
    const sent = await sendQuoteMail({
      senderEmail: user.email,
      senderName: user.name,
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject: input.subject,
      text,
      attachments: [{ filename: pdf.filename, contentType: "application/pdf", data: pdf.data }]
    });
    if (!sent.ok) throw new Error(sent.error === "mail_not_configured" ? "Mailversand ist nicht eingerichtet" : `Mail: ${sent.error}`);
    await bexio.markAsSent(id).catch((e) => reportProblem("bexio", `Rechnung ${o.invoice?.number ?? ""} ist versendet, aber in bexio nicht als versendet markiert`, { level: "warning", detail: e instanceof Error ? e.message : String(e), key: "mark-sent", path: `/offerten/onboarding/${o.id}` }));
    await logEvent(quote.id, user.name, "bexio_invoice_sent", { number: o.invoice.number, to: input.to, cc: input.cc, bcc: input.bcc.length });
    if (o.ghlContactId && ghl.ghlConfigured()) await ghl.addNote(o.ghlContactId, `Rechnung ${o.invoice.number} per Mail an ${to} versendet (${user.name})`).catch(() => {});
    return { ok: true, to };
  } catch (err) {
    if (issued) await bexio.revertIssue(id).catch((e) => console.error("bexio revert_issue:", e));
    await sql`UPDATE onboardings SET bexio_sent_at = NULL, bexio_sent_to = NULL WHERE id = ${o.id}`.catch(() => {});
    const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
    await logEvent(quote.id, user.name, "bexio_invoice_send_failed", { error: message }).catch(() => {});
    await reportProblem("bexio", `Rechnung ${o.invoice?.number ?? ""} konnte nicht versendet werden`, { detail: message, key: `send-${o.id}`, path: `/offerten/onboarding/${o.id}` });
    return { ok: false, error: message };
  }
}

/** Fragt bei bexio den Zahlstand aller versendeten, noch nicht bezahlten Rechnungen ab (Hintergrundjob). */
export async function checkInvoicePayments(): Promise<void> {
  if (!(await bexio.bexioConfigured())) return;
  const rows = await sql<{ id: string; quote_id: string; bexio_invoice_id: string; bexio_invoice_nr: string; ghl_contact_id: string | null; bexio_status: string | null }[]>`
    SELECT id, quote_id, bexio_invoice_id, bexio_invoice_nr, ghl_contact_id, bexio_status FROM onboardings
    WHERE bexio_invoice_id IS NOT NULL AND bexio_sent_at IS NOT NULL AND bexio_paid_at IS NULL AND bexio_status IS DISTINCT FROM 'canceled'
    LIMIT 100`;
  for (const r of rows) {
    try {
      const status = await bexio.invoiceStatus(r.bexio_invoice_id);
      if (status === null) continue;
      const state = bexio.paymentState(status);
      if (state === "draft" || state === (r.bexio_status ?? "open")) continue;
      await sql`UPDATE onboardings SET bexio_status = ${state}, bexio_paid_at = ${state === "paid" ? sql`now()` : null} WHERE id = ${r.id}`;
      if (state === "paid") {
        await logEvent(r.quote_id, "bexio", "bexio_invoice_paid", { number: r.bexio_invoice_nr }).catch(() => {});
        if (r.ghl_contact_id && ghl.ghlConfigured()) await ghl.addNote(r.ghl_contact_id, `Rechnung ${r.bexio_invoice_nr} ist in bexio bezahlt`).catch(() => {});
        // Onboarding Fee gehört der Verkaufsperson: Auszahlungsrechnung an Finanzen
        await (await import("./payout")).sendPayoutInvoice(r.id).catch((e) => console.error("Auszahlungsrechnung:", e));
      }
    } catch (err) {
      await reportProblem("bexio", `Zahlstand von ${r.bexio_invoice_nr} nicht abrufbar`, { detail: err instanceof Error ? err.message : String(err), key: "payment-check" });
    }
  }
  await (await import("./payout")).retryPayoutInvoices().catch((e) => console.error("Auszahlungsrechnung Wiederholung:", e));
}

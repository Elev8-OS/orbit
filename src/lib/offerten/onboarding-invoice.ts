import { sql } from "@/lib/db";
import * as bexio from "./bexio";
import * as ghl from "./ghl";
import { getOnboarding, type Onboarding } from "./onboarding";
import { getQuote, logEvent, type Quote } from "./store";
import { getSettings } from "./settings";
import { isReverseCharge } from "./settings-shared";
import { DOC_LABELS } from "./quote";

/** Onboarding-Position(en) der Offerte: Betrag netto und Text. */
export function onboardingFee(quote: Quote): { net: number; text: string } | null {
  const lines = quote.lines.filter((l) => l.id.startsWith("onboarding-"));
  const net = lines.reduce((sum, l) => sum + l.qty * l.unitPrice * (1 - (l.discountPercent || 0) / 100), 0);
  if (net <= 0) return null;
  const text = lines.map((l) => [l.title, l.detail].filter(Boolean).join(": ")).join("\n");
  return { net: Math.round(net * 100) / 100, text };
}

export type InvoiceResult = { ok: true; number: string; url: string } | { ok: false; error: string };

/**
 * Rechnung über die Onboarding Fee in bexio (Entwurf) mit Kontakt, danach Nummer und Link in GHL.
 * Läuft einmal pro Onboarding. Versand bleibt manuell in bexio.
 */
export async function invoiceOnboardingFee(onboardingId: string, actor: string): Promise<InvoiceResult> {
  if (!(await bexio.bexioConfigured())) return { ok: false, error: "bexio nicht konfiguriert" };
  const onboarding = await getOnboarding(onboardingId);
  if (!onboarding) return { ok: false, error: "Onboarding nicht gefunden" };
  if (onboarding.invoice) return { ok: true, number: onboarding.invoice.number, url: onboarding.invoice.url };
  const quote = await getQuote(onboarding.quoteId);
  if (!quote) return { ok: false, error: "Offerte nicht gefunden" };
  const fee = onboardingFee(quote);
  if (!fee) return { ok: false, error: "Keine Onboarding Fee in der Offerte" };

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
    const lang = ["DE", "AT", "CH", "LI"].includes(country) ? "de" : "en";
    const labels = DOC_LABELS[lang];
    const vatId = acc?.vatId || quote.recipient.vatId || "";
    const owner = quote.ownerName || onboarding.ownerName;
    const taxNote = [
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
      positions: [{ text: fee.text || "Onboarding", amount: 1, unitPrice: fee.net }],
      swiss: country === "CH",
      note: taxNote,
      language: lang,
      reference: `orbit:${quote.number}`
    });
    const url = bexio.invoiceUrl(invoice.id);
    await sql`UPDATE onboardings SET bexio_invoice_id = ${String(invoice.id)}, bexio_invoice_nr = ${invoice.number}, bexio_invoice_url = ${url},
      bexio_invoiced_at = now(), bexio_error = NULL WHERE id = ${onboarding.id}`;
    await logEvent(quote.id, actor, "bexio_invoice", { number: invoice.number, contactCreated: contact.created, net: fee.net, currency: quote.currency });
    await toGhl(onboarding, invoice.number, url);
    return { ok: true, number: invoice.number, url };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : String(err);
    console.error(`bexio-Rechnung ${onboarding.id}:`, err);
    await sql`UPDATE onboardings SET bexio_error = ${message} WHERE id = ${onboarding.id}`.catch(() => {});
    await logEvent(quote.id, actor, "bexio_invoice_failed", { error: message }).catch(() => {});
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

import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { sql } from "@/lib/db";
import { registerFonts } from "./pdf";
import { getOnboarding } from "./onboarding";
import { getQuote, logEvent } from "./store";
import { getSettings } from "./settings";
import { invoiceLang, onboardingFee } from "./onboarding-invoice";
import * as bexio from "./bexio";
import * as ghl from "./ghl";
import { sendQuoteMail } from "./mailer";
import { reportProblem } from "@/lib/platform/alerts";
import { renderEmail } from "@/lib/mail/layout";
import { sendMail } from "@/lib/mail/send";

/**
 * Auszahlungsrechnung: Die Onboarding Fee gehört zu 100 % der Verkaufsperson. Sobald der Kunde seine Rechnung
 * vollständig bezahlt hat, erstellt Orbit die Rechnung der Person an Elev8 Software AG und schickt sie an die Finanzabteilung.
 */

export const PAYOUT_FINANCE_EMAIL = () => (process.env.PAYOUT_FINANCE_EMAIL || "finance.ch@elevater.ch").trim();
export const PAYOUT_DUE_DAYS = 30;

export type PayoutProfile = {
  email: string;
  name: string;
  company: string;
  street: string;
  zip: string;
  city: string;
  country: string;
  iban: string;
  bank: string;
  vatRegistered: boolean;
  vatId: string;
  vatRate: number;
};

const EMPTY = (email: string): PayoutProfile => ({ email, name: "", company: "", street: "", zip: "", city: "", country: "CH", iban: "", bank: "", vatRegistered: false, vatId: "", vatRate: 8.1 });

type Row = Record<string, unknown>;
const toProfile = (r: Row): PayoutProfile => ({
  email: r.email as string,
  name: (r.name as string) ?? "",
  company: (r.company as string) ?? "",
  street: (r.street as string) ?? "",
  zip: (r.zip as string) ?? "",
  city: (r.city as string) ?? "",
  country: (r.country as string) ?? "",
  iban: (r.iban as string) ?? "",
  bank: (r.bank as string) ?? "",
  vatRegistered: Boolean(r.vat_registered),
  vatId: (r.vat_id as string) ?? "",
  vatRate: Number(r.vat_rate ?? 0)
});

export async function getPayoutProfile(email: string): Promise<PayoutProfile> {
  const e = email.trim().toLowerCase();
  const [r] = await sql`SELECT * FROM payout_profiles WHERE email = ${e}`;
  return r ? toProfile(r) : EMPTY(e);
}

export async function savePayoutProfile(p: PayoutProfile): Promise<void> {
  await sql`INSERT INTO payout_profiles (email, name, company, street, zip, city, country, iban, bank, vat_registered, vat_id, vat_rate, updated_at)
    VALUES (${p.email.toLowerCase()}, ${p.name}, ${p.company}, ${p.street}, ${p.zip}, ${p.city}, ${p.country.toUpperCase()}, ${p.iban}, ${p.bank}, ${p.vatRegistered}, ${p.vatId}, ${p.vatRate}, now())
    ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, company = EXCLUDED.company, street = EXCLUDED.street, zip = EXCLUDED.zip, city = EXCLUDED.city,
      country = EXCLUDED.country, iban = EXCLUDED.iban, bank = EXCLUDED.bank, vat_registered = EXCLUDED.vat_registered, vat_id = EXCLUDED.vat_id, vat_rate = EXCLUDED.vat_rate, updated_at = now()`;
}

/** Fehlende Pflichtangaben (Anzeigenamen), leer wenn das Profil vollständig ist. */
export function missingFields(p: PayoutProfile): string[] {
  const m: string[] = [];
  if (!(p.name || p.company).trim()) m.push("Name");
  if (!p.street.trim()) m.push("Strasse");
  if (!p.zip.trim() || !p.city.trim()) m.push("PLZ und Ort");
  if (!p.country.trim()) m.push("Land");
  if (!p.iban.trim()) m.push("IBAN");
  if (p.vatRegistered && !p.vatId.trim()) m.push("UID / USt-IdNr.");
  if (p.vatRegistered && !(p.vatRate > 0)) m.push("MWST-Satz");
  return m;
}

const fmt = (n: number, cur: string, lang: "de" | "en") => `${cur} ${n.toLocaleString(lang === "de" ? "de-CH" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const st = StyleSheet.create({
  page: { padding: 52, fontFamily: "Inter", fontSize: 10, color: "#2B2B2B", lineHeight: 1.5 },
  band: { backgroundColor: "#0E0E0E", padding: 18, marginBottom: 22, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bandTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: 700 },
  bandMeta: { color: "#F6BB12", fontSize: 10, fontWeight: 600 },
  cols: { flexDirection: "row", gap: 30, marginBottom: 20 },
  col: { flex: 1 },
  label: { fontSize: 7.5, fontWeight: 600, color: "#6B6B6B", textTransform: "uppercase", letterSpacing: 1, marginBottom: 3 },
  strong: { fontWeight: 600, color: "#000000" },
  meta: { flexDirection: "row", gap: 30, marginBottom: 18 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#000000", paddingBottom: 4, fontWeight: 600, fontSize: 8.5 },
  tr: { flexDirection: "row", paddingVertical: 8, borderBottomWidth: 0.6, borderBottomColor: "#E6E6E6" },
  cDesc: { flex: 1, paddingRight: 12 },
  cAmt: { width: 110, textAlign: "right" },
  totals: { marginTop: 10, alignSelf: "flex-end", width: 240 },
  tot: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totBold: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#000000", marginTop: 4, fontWeight: 700, fontSize: 11 },
  note: { marginTop: 22, fontSize: 9, color: "#2B2B2B" },
  pay: { marginTop: 14, padding: 12, backgroundColor: "#F6F5F1", fontSize: 9.5 }
});

export type PayoutInvoiceData = {
  number: string;
  date: Date;
  profile: PayoutProfile;
  lang: "de" | "en";
  currency: string;
  net: number;
  vatRate: number; // 0 = ohne MWST
  customer: string;
  customerInvoiceNr: string;
  issuer: { company: string; addressLines: string[] };
};

const T = {
  de: { invoice: "Rechnung", to: "Rechnungsempfänger", from: "Rechnungsstellerin / Rechnungssteller", nr: "Rechnungsnummer", date: "Datum", due: "Zahlbar bis", desc: "Beschreibung", amount: "Betrag", net: "Zwischentotal netto", vat: "MWST", total: "Total", vatId: "UID / USt-IdNr.", service: "Vermittlungs- und Onboarding-Leistung", forCustomer: "Kunde", ref: "Kundenrechnung", noVat: "Keine MWST ausgewiesen (nicht mehrwertsteuerpflichtig).", pay: "Zahlung auf", bank: "Bank" },
  en: { invoice: "Invoice", to: "Billed to", from: "Issued by", nr: "Invoice number", date: "Date", due: "Due date", desc: "Description", amount: "Amount", net: "Subtotal net", vat: "VAT", total: "Total", vatId: "VAT ID", service: "Sales and onboarding services", forCustomer: "Customer", ref: "Customer invoice", noVat: "No VAT charged (not VAT registered).", pay: "Please pay to", bank: "Bank" }
} as const;

export async function renderPayoutPdf(d: PayoutInvoiceData): Promise<Buffer> {
  registerFonts();
  const t = T[d.lang];
  const loc = d.lang === "de" ? "de-CH" : "en-GB";
  const due = new Date(d.date.getTime() + PAYOUT_DUE_DAYS * 86_400_000);
  const vat = Math.round(d.net * d.vatRate) / 100;
  const total = Math.round((d.net + vat) * 100) / 100;
  const p = d.profile;
  return renderToBuffer(
    <Document title={`${t.invoice} ${d.number}`}>
      <Page size="A4" style={st.page}>
        <View style={st.band}>
          <Text style={st.bandTitle}>{t.invoice}</Text>
          <Text style={st.bandMeta}>{d.number}</Text>
        </View>
        <View style={st.cols}>
          <View style={st.col}>
            <Text style={st.label}>{t.from}</Text>
            <Text style={st.strong}>{p.company || p.name}</Text>
            {p.company && p.name ? <Text>{p.name}</Text> : null}
            <Text>{p.street}</Text>
            <Text>{[p.zip, p.city].filter(Boolean).join(" ")}</Text>
            <Text>{p.country}</Text>
            {p.vatRegistered && p.vatId ? <Text>{t.vatId}: {p.vatId}</Text> : null}
          </View>
          <View style={st.col}>
            <Text style={st.label}>{t.to}</Text>
            <Text style={st.strong}>{d.issuer.company}</Text>
            {d.issuer.addressLines.map((l) => (
              <Text key={l}>{l}</Text>
            ))}
          </View>
        </View>
        <View style={st.meta}>
          <View><Text style={st.label}>{t.nr}</Text><Text>{d.number}</Text></View>
          <View><Text style={st.label}>{t.date}</Text><Text>{d.date.toLocaleDateString(loc)}</Text></View>
          <View><Text style={st.label}>{t.due}</Text><Text>{due.toLocaleDateString(loc)}</Text></View>
        </View>
        <View style={st.th}><Text style={st.cDesc}>{t.desc}</Text><Text style={st.cAmt}>{t.amount}</Text></View>
        <View style={st.tr}>
          <View style={st.cDesc}>
            <Text style={st.strong}>{t.service}</Text>
            <Text>{t.forCustomer}: {d.customer}</Text>
            <Text>{t.ref}: {d.customerInvoiceNr}</Text>
          </View>
          <Text style={st.cAmt}>{fmt(d.net, d.currency, d.lang)}</Text>
        </View>
        <View style={st.totals}>
          <View style={st.tot}><Text>{t.net}</Text><Text>{fmt(d.net, d.currency, d.lang)}</Text></View>
          {d.vatRate > 0 ? <View style={st.tot}><Text>{t.vat} {d.vatRate}%</Text><Text>{fmt(vat, d.currency, d.lang)}</Text></View> : null}
          <View style={st.totBold}><Text>{t.total}</Text><Text>{fmt(total, d.currency, d.lang)}</Text></View>
        </View>
        {d.vatRate === 0 ? <Text style={st.note}>{t.noVat}</Text> : null}
        <View style={st.pay}>
          <Text style={st.label}>{t.pay}</Text>
          <Text style={st.strong}>{p.iban}</Text>
          {p.bank ? <Text>{t.bank}: {p.bank}</Text> : null}
        </View>
      </Page>
    </Document>
  );
}

async function nextNumber(email: string): Promise<string> {
  const year = new Date().getFullYear();
  const [r] = await sql<{ last: number }[]>`INSERT INTO payout_counters (email, year, last) VALUES (${email}, ${year}, 1)
    ON CONFLICT (email, year) DO UPDATE SET last = payout_counters.last + 1 RETURNING last`;
  return `${year}-${String(r.last).padStart(3, "0")}`;
}

type Result = { ok: true; number: string } | { ok: false; error: string; waiting?: boolean };

/**
 * Erstellt und versendet die Auszahlungsrechnung eines Onboardings. Idempotent: pro Onboarding genau eine.
 * Fehlen Angaben der Person, wartet der Vorgang ("waiting_profile") und wird stündlich neu versucht.
 */
export async function sendPayoutInvoice(onboardingId: string): Promise<Result> {
  const o = await getOnboarding(onboardingId);
  if (!o?.invoice || o.invoice.payment !== "paid") return { ok: false, error: "Kundenrechnung ist nicht bezahlt" };
  const claimed = await sql`UPDATE onboardings SET payout_status = 'sending', updated_at = now()
    WHERE id = ${o.id} AND (payout_status IS NULL OR payout_status = 'waiting_profile' OR (payout_status = 'sending' AND updated_at < now() - interval '15 minutes')) RETURNING id`;
  if (!claimed.length) return { ok: false, error: "Schon versendet oder in Arbeit" };
  const quote = await getQuote(o.quoteId);
  const label = o.company || o.contactName;
  const setStatus = (status: string | null, error: string | null) => sql`UPDATE onboardings SET payout_status = ${status}, payout_error = ${error}, updated_at = now() WHERE id = ${o.id}`.catch(() => {});
  try {
    if (!quote) throw new Error("Offerte nicht gefunden");
    const senderEmail = (o.ownerEmail || quote.ownerEmail || "").trim().toLowerCase();
    if (!senderEmail) throw new Error("Keine Verkaufsperson am Onboarding hinterlegt");
    const profile = await getPayoutProfile(senderEmail);
    const missing = missingFields(profile);
    if (missing.length) {
      await setStatus("waiting_profile", `Angaben fehlen: ${missing.join(", ")}`);
      await notifyMissing(o.id, senderEmail, o.ownerName || senderEmail, label, missing);
      return { ok: false, error: `Angaben fehlen: ${missing.join(", ")}`, waiting: true };
    }
    const issuer = (await getSettings()).issuer;
    let net: number | null = null;
    try {
      net = await bexio.invoiceNet(o.invoice.id);
    } catch {
      net = null;
    }
    net ??= onboardingFee(quote)?.net ?? null;
    if (!net) throw new Error("Nettobetrag der Kundenrechnung nicht ermittelbar");
    const [row] = await sql<{ payout_nr: string | null }[]>`SELECT payout_nr FROM onboardings WHERE id = ${o.id}`;
    const number = row?.payout_nr || (await nextNumber(senderEmail));
    const lang = invoiceLang(profile.country);
    const vatRate = profile.vatRegistered ? profile.vatRate : 0;
    const pdf = await renderPayoutPdf({
      number,
      date: new Date(),
      profile,
      lang,
      currency: quote.currency,
      net,
      vatRate,
      customer: label,
      customerInvoiceNr: o.invoice.number,
      issuer: { company: issuer.company || "Elev8 Software AG", addressLines: issuer.addressLines }
    });
    const senderName = profile.name || profile.company;
    const cc = [senderEmail];
    const sent = await sendQuoteMail({
      senderEmail,
      senderName,
      to: [PAYOUT_FINANCE_EMAIL()],
      cc,
      subject: `Rechnung ${number} – ${senderName} – Onboarding ${label}`,
      text: `Guten Tag\n\nder Kunde ${label} hat die Onboarding-Rechnung ${o.invoice.number} vollständig bezahlt. Anbei die Rechnung ${number} von ${senderName} an Elev8 Software AG über ${fmt(net, quote.currency, "de")} netto${vatRate ? ` zuzüglich ${vatRate}% MWST` : " (ohne MWST)"}.\n\nDie Rechnung wurde automatisch von Orbit erstellt.\n\nFreundliche Grüsse\n${senderName}`,
      attachments: [{ filename: `Rechnung-${number}-${label.replace(/[^\p{L}\p{N} ._-]/gu, "")}.pdf`, contentType: "application/pdf", data: pdf }]
    });
    if (!sent.ok) throw new Error(sent.error === "mail_not_configured" ? "Mailversand ist nicht eingerichtet" : `Mail: ${sent.error}`);
    await sql`UPDATE onboardings SET payout_status = 'sent', payout_nr = ${number}, payout_net = ${net}, payout_currency = ${quote.currency}, payout_sender = ${senderEmail}, payout_sent_at = now(), payout_error = NULL, updated_at = now() WHERE id = ${o.id}`;
    await logEvent(quote.id, "orbit", "payout_invoice_sent", { number, net, currency: quote.currency, sender: senderEmail, to: PAYOUT_FINANCE_EMAIL() }).catch(() => {});
    if (o.ghlContactId && ghl.ghlConfigured()) await ghl.addNote(o.ghlContactId, `Auszahlungsrechnung ${number} (${fmt(net, quote.currency, "de")} netto) von ${senderName} an Finanzen gesendet`).catch(() => {});
    return { ok: true, number };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
    await setStatus(null, message);
    await reportProblem("payout", `Auszahlungsrechnung für ${label} konnte nicht versendet werden`, { detail: message, key: `payout-${o.id}`, path: `/offerten/onboarding/${o.id}` });
    return { ok: false, error: message };
  }
}

/** Einmalige Mail an die Verkaufsperson: Angaben fehlen, ohne sie kann die Rechnung nicht erstellt werden. */
async function notifyMissing(onboardingId: string, to: string, name: string, customer: string, missing: string[]) {
  const claimed = await sql`UPDATE onboardings SET payout_notified_at = now() WHERE id = ${onboardingId} AND payout_notified_at IS NULL RETURNING id`;
  if (!claimed.length) return;
  const base = (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");
  const { html, text } = renderEmail({
    lang: "de",
    preheader: "Bitte Rechnungsadresse in Orbit ergänzen",
    heading: "Deine Auszahlungsrechnung wartet",
    blocks: [
      { type: "paragraph", text: `Hallo ${name.split(/\s+/)[0]}` },
      { type: "paragraph", text: `${customer} hat die Onboarding-Rechnung bezahlt. Damit Orbit deine Rechnung an Elev8 Software AG erstellen kann, fehlen noch: ${missing.join(", ")}.` },
      { type: "paragraph", text: "Sobald du das unter Einstellungen ergänzt hast, geht die Rechnung automatisch an die Finanzabteilung." }
    ],
    cta: { label: "Rechnungsadresse ergänzen", url: `${base}/offerten/einstellungen` },
    footer: "Automatische Nachricht von Orbit."
  });
  await sendMail({ to, subject: "Orbit: Rechnungsadresse für deine Auszahlung ergänzen", html, text, tags: [{ name: "type", value: "payout_missing" }] });
}

/** Stündlich: bezahlte Kundenrechnungen ohne Auszahlungsrechnung (z. B. Profil inzwischen ergänzt). */
export async function retryPayoutInvoices(): Promise<void> {
  const rows = await sql<{ id: string }[]>`SELECT id FROM onboardings WHERE bexio_paid_at IS NOT NULL AND (payout_status IS NULL OR payout_status = 'waiting_profile' OR (payout_status = 'sending' AND updated_at < now() - interval '15 minutes')) LIMIT 50`;
  for (const r of rows) await sendPayoutInvoice(r.id).catch((e) => console.error("Auszahlungsrechnung:", e));
}

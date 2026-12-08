import { renderEmail } from "@/lib/mail/layout";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { analyzeCall, analysisConfigured, type CallAnalysis } from "./analysis";
import { buildDocument, type QuoteDocument } from "./document";
import { getTranscript, internalDomains, isInternalEmail, type Transcript } from "./fireflies";
import * as ghl from "./ghl";
import { acceptUrl } from "./links";
import { reportProblem } from "@/lib/platform/alerts";
import { judgeOnboardingCall, reportOnboardingCall } from "./onboarding-noshow";
import { applyAppointmentStatus } from "./appointment-status";
import { advanceOnboarding } from "./onboarding-flow";
import { findOpenOnboardingByEmails } from "./onboarding";
import { renderQuotePdf } from "./pdf";
import { personalizeConfigured, writeQuoteTexts } from "./personalize";
import {
  EMPTY_RECIPIENT,
  buildLines,
  computeTotals,
  defaultConfig,
  formatMoney,
  type ContactPerson,
  type Lang,
  type QuoteConfig,
  type QuoteLine,
  type Recipient
} from "./quote";
import { fillTemplate, getSettings, type QuoteSettings } from "./settings";
import {
  claimMeeting,
  createQuote,
  finishMeeting,
  getQuote,
  logEvent,
  openQuoteForMeeting,
  saveGhlSync,
  setGhlLink,
  updateDraft,
  type GhlSyncResult,
  type Quote
} from "./store";
import { renderQuoteXlsx } from "./xlsx";

const orbitUrl = () => process.env.AUTH_URL || "https://myorbit.elev8-suite.com";
export const quoteUrl = (id: string) => `${orbitUrl()}/offerten/${id}`;

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const nameFromEmail = (email: string) =>
  email
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(" ");

// ── Vorbefüllen aus GHL und Call ────────────────────────────

type Prefill = {
  recipient: Recipient;
  language: Lang | null;
  units: number | null;
  ghlContactId: string | null;
  ghlOpportunityId: string | null;
  ghlPipelineId: string | null;
  /** Owner des Kontakts in GHL: Ansprechperson mit Telefonnummer auf dem Angebot */
  contactPerson: ContactPerson | null;
};

const GERMAN = ["german", "swiss german", "deutsch", "schweizerdeutsch"];

export async function prefillFromGhl(contact: ghl.GhlContact): Promise<Prefill> {
  const [preferred, leadUnits, opportunities, pipelineList, owner] = await Promise.all([
    ghl.customValue(contact, "contact.preferred_language").catch(() => undefined),
    ghl.customValue(contact, "contact.lead_einheiten").catch(() => undefined),
    ghl.opportunitiesForContact(contact.id).catch(() => []),
    ghl.pipelines().catch(() => []),
    contact.assignedTo ? ghl.getUser(contact.assignedTo) : Promise.resolve(null)
  ]);
  const opp = ghl.pickOpportunity(opportunities);
  const pipelineName = pipelineList.find((p) => p.id === opp?.pipelineId)?.name ?? "";

  let language: Lang | null = null;
  if (typeof preferred === "string" && preferred) language = GERMAN.includes(preferred.toLowerCase()) ? "de" : "en";
  else if (/dach/i.test(pipelineName)) language = "de";
  else if (/bali/i.test(pipelineName)) language = "en";

  const unitsMatch = typeof leadUnits === "string" || typeof leadUnits === "number" ? String(leadUnits).match(/\d+/) : null;

  return {
    recipient: {
      name: contact.name,
      firstName: contact.firstName || contact.name.split(" ")[0] || "",
      email: contact.email,
      company: contact.company,
      addressLines: contact.addressLines,
      phone: contact.phone,
      country: contact.country,
      vatId: ""
    },
    language,
    units: unitsMatch ? Number(unitsMatch[0]) : null,
    ghlContactId: contact.id,
    ghlOpportunityId: opp?.id ?? null,
    ghlPipelineId: opp?.pipelineId ?? null,
    contactPerson: owner && (owner.name || owner.email) ? { name: owner.name, email: owner.email, phone: owner.phone } : null
  };
}

function configFromAnalysis(settings: QuoteSettings, analysis: CallAnalysis | null, units: number | null): QuoteConfig {
  const config = defaultConfig(settings);
  if (units) config.units = units;
  if (!analysis) return config;
  if (analysis.units) config.units = analysis.units;
  if (analysis.model === "per_booking") {
    config.model = "per_booking";
    const pkgs = [...settings.perBooking.packages].sort((a, b) => a.quota - b.quota);
    const yearly = analysis.bookingsPerYear ?? 0;
    config.bookingPackageId = (pkgs.filter((p) => p.quota <= yearly).pop() ?? pkgs[0]).id;
  }
  if (analysis.billing !== "unknown") config.billing = analysis.billing;
  if (analysis.channelManager !== null) config.channelManager = analysis.channelManager;
  return config;
}

/**
 * Onboarding-Gebühr als einmalige Position. Sie ist standardmässig enthalten (Einstellung onboardingFee).
 * Sie entfällt nur, wenn im Gespräch ausdrücklich ein Verzicht vereinbart wurde, und wird nur angepasst, wenn dort
 * ein anderer Betrag genannt wurde. Weicht die Währung von der Angebotswährung ab, wird der Betrag übernommen und
 * in der Beschreibung zur Prüfung markiert.
 */
function onboardingLine(analysis: CallAnalysis | null, settings: QuoteSettings, lang: Lang): { line: QuoteLine | null; change: "waived" | "adjusted" | null } {
  if (analysis?.onboardingFeeWaived) return { line: null, change: "waived" };
  const named = analysis?.onboardingFee;
  const adjusted = named !== null && named !== undefined && named >= 0;
  const fee = adjusted ? named : settings.onboardingFee;
  if (fee === undefined || fee === null || fee <= 0) return { line: null, change: adjusted ? "adjusted" : null };
  const otherCurrency =
    adjusted && analysis?.onboardingCurrency && analysis.onboardingCurrency.toUpperCase() !== settings.currency.toUpperCase();
  const note = analysis?.onboardingNote?.trim();
  const detail = [
    note || (lang === "de" ? "Einrichtung, Datenübernahme und Einführung." : "Setup, data migration and introduction."),
    otherCurrency
      ? lang === "de"
        ? `Im Gespräch genannt: ${analysis!.onboardingCurrency} ${fee}. Bitte Betrag prüfen.`
        : `Mentioned in the call: ${analysis!.onboardingCurrency} ${fee}. Please check the amount.`
      : ""
  ]
    .filter(Boolean)
    .join(" ");
  return {
    line: {
      id: `onboarding-${Date.now().toString(36)}`,
      key: null,
      title: "Onboarding",
      detail,
      qty: 1,
      unit: lang === "de" ? "Pauschal" : "flat fee",
      unitPrice: fee,
      discountPercent: 0,
      interval: "once"
    },
    change: adjusted ? "adjusted" : null
  };
}

/** Im Gespräch zugesagter Rabatt wird auf die Paket-Position übernommen. */
function applyAgreedDiscount(lines: QuoteLine[], analysis: CallAnalysis | null): QuoteLine[] {
  const pct = analysis?.agreedDiscountPercent;
  if (!pct || pct <= 0 || pct > 50) return lines;
  return lines.map((l) => (l.key === "plan" ? { ...l, discountPercent: pct } : l));
}

/**
 * Positionen aus dem Paket mit der aktuellen Preisliste neu rechnen (Rabatte und freie Positionen bleiben).
 * Wird beim Öffnen eines Entwurfs und vor dem Versand aufgerufen, damit nie veraltete Preise rausgehen.
 */
export function refreshLines(quote: Pick<Quote, "config" | "language" | "lines">, settings: QuoteSettings): QuoteLine[] {
  return buildLines(quote.config, settings, quote.language, quote.lines);
}

async function findProspect(t: Transcript, analysis: CallAnalysis | null): Promise<ghl.GhlContact | null> {
  if (!ghl.ghlConfigured()) return null;
  const candidates = [
    analysis?.contactEmail?.toLowerCase(),
    ...t.attendees.map((a) => a.email),
    ...t.participants
  ].filter((e): e is string => Boolean(e && e.includes("@") && !isInternalEmail(e)));
  for (const email of [...new Set(candidates)]) {
    const contact = await ghl.findContactByEmail(email).catch((err) => {
      console.error(`GHL-Kontaktsuche für ${email}:`, err);
      return null;
    });
    if (contact) return contact;
  }
  return null;
}

type DraftInput = {
  settings: QuoteSettings;
  transcript: Transcript | null;
  analysis: CallAnalysis | null;
  prefill: Prefill | null;
  owner: { id: string | null; name: string; email: string };
  actor: string;
};

async function createDraft({ settings, transcript, analysis, prefill, owner, actor }: DraftInput): Promise<Quote> {
  const language: Lang = analysis?.language ?? prefill?.language ?? "de";
  const config = configFromAnalysis(settings, analysis, prefill?.units ?? null);
  const external = transcript?.attendees.find((a) => a.email && !isInternalEmail(a.email));
  const recipient: Recipient = prefill?.recipient ?? {
    ...EMPTY_RECIPIENT,
    country: "",
    name: analysis?.contactName ?? external?.name ?? "",
    firstName: (analysis?.contactName ?? external?.name ?? "").split(" ")[0] ?? "",
    email: analysis?.contactEmail ?? external?.email ?? "",
    company: analysis?.company ?? ""
  };
  if (!recipient.company && analysis?.company) recipient.company = analysis.company;
  if (!recipient.country && analysis?.country) recipient.country = analysis.country;

  const onboarding = onboardingLine(analysis, settings, language);
  return createQuote(
    {
      language,
      currency: settings.currency,
      source: transcript ? "fireflies" : "manual",
      meetingId: transcript?.id ?? null,
      meetingTitle: transcript?.title ?? null,
      meetingDate: transcript?.dateString ?? null,
      analysis,
      ghlContactId: prefill?.ghlContactId ?? null,
      ghlOpportunityId: prefill?.ghlOpportunityId ?? null,
      ghlPipelineId: prefill?.ghlPipelineId ?? null,
      recipient,
      config,
      lines: [
        ...applyAgreedDiscount(buildLines(config, settings, language), analysis),
        ...(onboarding.line ? [onboarding.line] : [])
      ],
      texts: {
        salutation: analysis?.salutation?.trim() ?? "",
        intro: settings.texts.intro[language],
        closing: settings.texts.closing[language],
        notes: (analysis?.needs ?? []).map((n) => `- ${n}`).join("\n"),
        emailSubject: "",
        emailBody: "",
        addressForm: analysis?.addressForm ?? "sie"
      },
      validUntil: addDays(settings.validityDays),
      ownerId: owner.id,
      ownerName: owner.name,
      ownerEmail: owner.email,
      contactPerson: prefill?.contactPerson ?? null
    },
    settings.numberPrefix,
    actor
  )
    .then(async (quote) => {
      if (onboarding.change) {
        await logEvent(quote.id, "Noah", "onboarding_fee", {
          change: onboarding.change,
          amount: onboarding.line?.unitPrice ?? 0,
          evidence: analysis?.onboardingFeeEvidence ?? null
        });
      }
      return quote;
    })
    .then((quote) => personalizeDraft(quote, settings, owner.name || "Elev8"));
}

/**
 * Schreibt Einleitung, Gesprächspunkte, Schluss und Mail persönlich aus dem Gesprächskontext.
 * Scheitert das (z.B. Claude nicht erreichbar), bleibt der Entwurf mit den Standardtexten bestehen.
 */
export async function personalizeDraft(quote: Quote, settings: QuoteSettings, senderName: string): Promise<Quote> {
  if (!personalizeConfigured()) return quote;
  try {
    const { texts, sources } = await writeQuoteTexts(quote, settings, { name: senderName });
    const updated = await updateDraft(quote.id, { texts });
    await logEvent(quote.id, "Noah", "personalized", { sources });
    return updated ?? quote;
  } catch (err) {
    console.error(`Offerte ${quote.number}: persönliche Texte nicht erstellt:`, err);
    return quote;
  }
}

/**
 * Sorgt dafür, dass zur Offerte ein GHL-Kontakt und eine Opportunity existieren. Fehlt der Kontakt, wird er (mit Land)
 * angelegt, fehlt die Opportunity, entsteht sie in der Pipeline nach Sprache (DACH/Bali) in der ersten Stufe.
 * Vorhandenes wird nie überschrieben. Scheitert GHL, bleibt die Offerte unverändert und der Fehler steht im Verlauf.
 */
export async function ensureGhlForQuote(quote: Quote, actor: string): Promise<Quote> {
  if (!ghl.ghlConfigured()) return quote;
  if (quote.ghlContactId && quote.ghlOpportunityId) return quote;
  const created = { contact: false, opportunity: false };
  try {
    let contactId = quote.ghlContactId;
    if (!contactId) {
      const r = quote.recipient;
      if (!r.email) return quote;
      let contact = await ghl.findContactByEmail(r.email);
      if (!contact) {
        const parts = (r.name || "").trim().split(/\s+/);
        contact = await ghl.upsertContact({
          firstName: r.firstName || parts[0] || "",
          lastName: parts.length > 1 ? parts.slice(1).join(" ") : "",
          email: r.email,
          companyName: r.company,
          phone: r.phone,
          country: r.country
        });
        created.contact = true;
      }
      contactId = contact.id;
    }
    let opportunityId = quote.ghlOpportunityId;
    let pipelineId = quote.ghlPipelineId;
    if (!opportunityId) {
      const existing = ghl.pickOpportunity(await ghl.opportunitiesForContact(contactId).catch(() => []));
      if (existing) {
        opportunityId = existing.id;
        pipelineId = existing.pipelineId;
      } else {
        const target = await ghl.newOpportunityTarget(quote.language);
        if (target) {
          const who = quote.recipient.company || quote.recipient.name || quote.recipient.email;
          const opp = await ghl.createOpportunity({ contactId, name: `${who} – Elev8 Suite`, pipelineId: target.pipelineId, stageId: target.stageId });
          opportunityId = opp.id;
          pipelineId = target.pipelineId;
          created.opportunity = true;
        }
      }
    }
    await setGhlLink(quote.id, { ghlContactId: contactId, ghlOpportunityId: opportunityId, ghlPipelineId: pipelineId });
    if (created.contact || created.opportunity) await logEvent(quote.id, actor, "ghl_created", created);
    return (await getQuote(quote.id)) ?? quote;
  } catch (err) {
    console.error(`Offerte ${quote.number}: GHL-Kontakt oder Opportunity nicht angelegt:`, err);
    await logEvent(quote.id, actor, "ghl_create_failed", { error: err instanceof Error ? err.message.slice(0, 300) : String(err) }).catch(() => {});
    return quote;
  }
}

// ── Webhook: Call nach Abschluss automatisch prüfen ─────────

/**
 * Wird nach jedem Fireflies-Call aufgerufen. Erstellt einen Entwurf, wenn der Interessent eine Offerte wünscht,
 * und benachrichtigt den Organisator. Versendet nie automatisch.
 */
export async function processMeeting(meetingId: string): Promise<void> {
  if (!(await claimMeeting(meetingId))) return;
  try {
    const transcript = await getTranscript(meetingId);
    if (!transcript) {
      await finishMeeting(meetingId, { status: "error", reason: "Transkript nicht gefunden" });
      return;
    }
    const base = {
      title: transcript.title,
      meetingDate: transcript.dateString,
      organizer: transcript.organizerEmail
    };
    const everyone = [...transcript.participants, ...transcript.attendees.map((a) => a.email ?? "")].filter(Boolean);
    if (!everyone.some((e) => !isInternalEmail(e))) {
      await finishMeeting(meetingId, { ...base, status: "internal", reason: "Nur interne Teilnehmer" });
      return;
    }
    // Call mit einem Kunden im laufenden Onboarding: nächste Checkliste statt Offerte
    const customer = await findOpenOnboardingByEmails(everyone.filter((e) => !isInternalEmail(e)));
    const heldAfterAcceptance = customer && (!transcript.dateString || new Date(transcript.dateString).getTime() >= new Date(customer.createdAt).getTime() - 3_600_000);
    if (customer && heldAfterAcceptance) {
      // Nur weitermachen, wenn der Kunde wirklich da war. Sonst keine Checkliste aus einem leeren Gespräch.
      const outcome = judgeOnboardingCall(transcript);
      if (outcome !== "held") {
        const note = await reportOnboardingCall(customer, transcript, outcome);
        await finishMeeting(meetingId, { ...base, status: "onboarding_call", quoteId: customer.quoteId, reason: note });
        return;
      }
      const result = await advanceOnboarding(customer.id, { transcript, actor: "Fireflies" });
      await finishMeeting(meetingId, {
        ...base,
        status: "onboarding_call",
        quoteId: customer.quoteId,
        reason: result.ok ? (result.generated ? `Onboarding: Checkliste „${result.generated}“ erzeugt` : "Onboarding: letzter Call abgeschlossen") : `Onboarding: ${result.error}`
      });
      return;
    }
    // Terminstatus in GHL (showed/noshow) nach dem Demo-Call; bei No-Show ist hier Schluss
    const status = await applyAppointmentStatus(transcript).catch((err) => {
      console.error(`Offerten: Terminstatus für ${meetingId}:`, err);
      return { handled: false } as { handled: boolean; note?: string };
    });
    if (status.handled) {
      await finishMeeting(meetingId, { ...base, status: "no_offer", reason: status.note ?? "No-Show" });
      return;
    }
    if (!analysisConfigured()) {
      await finishMeeting(meetingId, { ...base, status: "error", reason: "ANTHROPIC_API_KEY fehlt" });
      return;
    }
    const analysis = await analyzeCall(transcript, internalDomains());
    if (!analysis.offerRequested) {
      await finishMeeting(meetingId, { ...base, status: "no_offer", reason: analysis.evidence, analysis });
      return;
    }
    if (analysis.confidence === "low") {
      await finishMeeting(meetingId, { ...base, status: "uncertain", reason: analysis.evidence, analysis });
      return;
    }
    if (await openQuoteForMeeting(meetingId)) {
      await finishMeeting(meetingId, { ...base, status: "quote_created", analysis });
      return;
    }

    const settings = await getSettings();
    const contact = await findProspect(transcript, analysis);
    const prefill = contact ? await prefillFromGhl(contact) : null;
    const ownerEmail = transcript.organizerEmail ?? "";
    const draft = await createDraft({
      settings,
      transcript,
      analysis,
      prefill,
      owner: { id: null, name: ownerEmail ? nameFromEmail(ownerEmail) : "", email: ownerEmail },
      actor: "Fireflies"
    });
    const quote = await ensureGhlForQuote(draft, "Orbit");
    // Ein Call mit Offertwunsch hat stattgefunden: Opportunity auf "Demo Completed" (nie rückwärts)
    if (quote.ghlContactId && ghl.ghlConfigured()) {
      const moved = await ghl.moveContactOpportunity(quote.ghlContactId, ghl.STAGE.demoCompleted());
      if (!moved.ok) await reportProblem("GHL", "Opportunity nach Demo-Call nicht auf «Demo Completed» gesetzt", { level: "warning", detail: moved.note, key: "stage-demo-completed" });
    }
    // Angaben aus dem Call sind genauer als die aus dem Lead-Formular: sie überschreiben die GHL-Felder
    if (quote.ghlContactId) {
      const filled = await ghl
        .setContactFields(
          quote.ghlContactId,
          {
            "contact.lead_einheiten": analysis.units ? String(analysis.units) : null,
            "contact.lead_aktuelle_tools": analysis.currentSystem,
            "contact.lead_region": analysis.country,
            "contact.lead_zeitrahmen": analysis.startDate
          },
          { overwrite: true }
        )
        .catch((err) => {
          console.error("Offerten: GHL-Felder nicht befüllt:", err);
          return [] as string[];
        });
      if (filled.length) await logEvent(quote.id, "Orbit", "ghl_fields_filled", { fields: filled });
    }
    await finishMeeting(meetingId, { ...base, status: "quote_created", reason: analysis.evidence, analysis, quoteId: quote.id });
    await notifyOwner(quote, analysis, Boolean(quote.ghlContactId));
  } catch (err) {
    console.error(`Offerten: Call ${meetingId} nicht verarbeitet:`, err);
    await reportProblem("Offerten", `Call ${meetingId} (Fireflies) nicht verarbeitet`, { detail: err instanceof Error ? err.message : String(err), key: "process-meeting" });
    await finishMeeting(meetingId, { status: "error", reason: err instanceof Error ? err.message.slice(0, 500) : "Unbekannter Fehler" }).catch(
      () => {}
    );
  }
}

async function notifyOwner(quote: Quote, analysis: CallAnalysis, ghlFound: boolean) {
  const to = quote.ownerEmail;
  if (!to || !mailConfigured() || !isInternalEmail(to)) return;
  const who = quote.recipient.company || quote.recipient.name || quote.recipient.email || "Interessent";
  const { html, text } = renderEmail({
    lang: "de",
    preheader: `Entwurf ${quote.number} für ${who} liegt in Orbit bereit.`,
    heading: `Offerte für ${who} bereit`,
    blocks: [
      { type: "paragraph", text: `Nach dem Call „${quote.meetingTitle ?? "Democall"}“ hat Orbit einen Offertwunsch erkannt und einen Entwurf angelegt. Bitte prüfen, anpassen und versenden.` },
      { type: "quote", text: analysis.evidence },
      {
        type: "details",
        rows: [
          ["Offerte", quote.number],
          ["Empfänger", [quote.recipient.name, quote.recipient.email].filter(Boolean).join(", ") || "noch offen"],
          ["GHL-Kontakt", ghlFound ? "gefunden und verknüpft" : "nicht gefunden, bitte im Entwurf zuordnen"]
        ]
      }
    ],
    cta: { label: "Entwurf öffnen", url: quoteUrl(quote.id) },
    footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
  });
  await sendMail({ to, subject: `Offerte bereit: ${who} (${quote.number})`, html, text, tags: [{ name: "type", value: "quote_draft" }] });
}

// ── Manuell starten ─────────────────────────────────────────

export type Starter = { id: string; name: string; email: string };

export async function createFromMeeting(meetingId: string, user: Starter): Promise<Quote> {
  const existing = await openQuoteForMeeting(meetingId);
  if (existing) throw Object.assign(new Error("already_exists"), { quoteId: existing });
  const transcript = await getTranscript(meetingId);
  if (!transcript) throw new Error("transcript_not_found");
  const analysis = analysisConfigured() ? await analyzeCall(transcript, internalDomains()).catch(() => null) : null;
  const settings = await getSettings();
  const contact = await findProspect(transcript, analysis);
  const prefill = contact ? await prefillFromGhl(contact) : null;
  const quote = await createDraft({ settings, transcript, analysis, prefill, owner: user, actor: user.name });
  await finishMeeting(meetingId, {
    status: "quote_created",
    title: transcript.title,
    meetingDate: transcript.dateString,
    organizer: transcript.organizerEmail,
    analysis,
    quoteId: quote.id
  });
  return quote;
}

export async function createBlank(user: Starter, ghlContactId?: string | null): Promise<Quote> {
  const settings = await getSettings();
  const contact = ghlContactId && ghl.ghlConfigured() ? await ghl.getContact(ghlContactId) : null;
  const prefill = contact ? await prefillFromGhl(contact) : null;
  return createDraft({ settings, transcript: null, analysis: null, prefill, owner: user, actor: user.name });
}

// ── Dateien ─────────────────────────────────────────────────

export type Format = "pdf" | "xlsx";

export const MIME: Record<Format, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

/**
 * Ansprechperson auf dem Dokument: der Owner des Kontakts in GHL (mit Telefonnummer).
 * Ohne Owner: bei versendeten Offerten der Absender, bei Entwürfen der angemeldete User.
 */
export function documentFor(quote: Quote, settings: QuoteSettings, viewer?: { name: string; email: string }): QuoteDocument {
  const fallback =
    quote.status === "sent" && quote.sentByEmail
      ? { name: quote.sentByName ?? "", email: quote.sentByEmail, phone: "" }
      : viewer
        ? { name: viewer.name, email: viewer.email, phone: "" }
        : { name: quote.ownerName ?? "", email: quote.ownerEmail ?? "", phone: "" };
  return buildDocument(
    {
      ...quote,
      contactPerson: quote.contactPerson ?? fallback,
      // Angenommene oder abgeschlossene Offerten brauchen keinen Knopf mehr
      acceptUrl: quote.acceptToken && !quote.acceptedAt && quote.outcome === "open" ? acceptUrl(quote.acceptToken) : null
    },
    settings
  );
}

export async function renderFile(doc: QuoteDocument, format: Format): Promise<{ filename: string; data: Buffer; type: string }> {
  const data = format === "pdf" ? await renderQuotePdf(doc) : await renderQuoteXlsx(doc);
  return { filename: `${doc.fileBase}.${format}`, data, type: MIME[format] };
}

export function defaultEmail(quote: Quote, settings: QuoteSettings, senderName: string) {
  const lang = quote.language;
  const doc = buildDocument(quote, settings);
  const values = {
    number: quote.number,
    validUntil: doc.validUntilText,
    firstName: quote.recipient.firstName || quote.recipient.name || (lang === "de" ? "zusammen" : "there"),
    company: quote.recipient.company,
    senderName
  };
  return {
    subject: quote.texts.emailSubject || fillTemplate(settings.texts.emailSubject[lang], values),
    body: quote.texts.emailBody || fillTemplate(settings.texts.emailBody[lang], values)
  };
}

// ── Ablage in GHL ───────────────────────────────────────────

// Stufe nach dem Versand: per Variable, sonst "Proposal Sent" (so heisst sie in den Pipelines), sonst "Proposal / Contract Sent"
const STAGE_NAMES = () => [process.env.GHL_PROPOSAL_STAGE_NAME, "Proposal Sent", "Proposal / Contract Sent"].filter(Boolean).map((n) => String(n).toLowerCase());

export async function syncToGhl(
  quote: Quote,
  files: { filename: string; data: Buffer; type: string }[],
  settings: QuoteSettings,
  senderName: string
): Promise<GhlSyncResult> {
  const result: GhlSyncResult = { at: new Date().toISOString() };
  if (!ghl.ghlConfigured() || !quote.ghlContactId) {
    result.note = { ok: false, error: quote.ghlContactId ? "GHL nicht konfiguriert" : "Kein GHL-Kontakt zugeordnet" };
    await saveGhlSync(quote.id, result);
    return result;
  }

  // 1. Dateien ablegen: bevorzugt im Datei-Feld des Kontakts, sonst in der Mediathek
  const urls: { name: string; url: string }[] = [];
  const fieldKey = process.env.GHL_QUOTE_FILE_FIELD_KEY;
  for (const file of files) {
    const upload = { name: file.filename, data: file.data, type: file.type };
    try {
      let url: string | null = null;
      let target: "contact_field" | "media" = "media";
      if (fieldKey) {
        url = await ghl.uploadToContactField(quote.ghlContactId, fieldKey, upload).catch((err) => {
          console.error("GHL-Datei-Feld:", err);
          return null;
        });
        if (url !== null) target = "contact_field";
      }
      if (url === null || url === "") url = await ghl.uploadToMedia(upload);
      urls.push({ name: file.filename, url });
      result.file = { ok: true, url, target };
    } catch (err) {
      result.file = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  // 2. Notiz mit Eckdaten und Links
  const totals = computeTotals(quote.lines, settings.taxPercent);
  const money = (n: number) => formatMoney(n, quote.currency, quote.language);
  const parts = [
    `Offerte ${quote.number} versendet von ${senderName} an ${(quote.sentTo ?? [quote.recipient.email]).join(", ")}.`,
    ...quote.lines.map((l) => `• ${l.title}`),
    totals.monthly ? `Pro Monat: ${money(totals.monthly)}` : "",
    totals.yearly ? `Pro Jahr: ${money(totals.yearly)}` : "",
    totals.once ? `Einmalig: ${money(totals.once)}` : "",
    `Total im ersten Jahr: ${money(totals.firstYear)}`,
    `Gültig bis: ${quote.validUntil}`,
    ...urls.map((u) => `${u.name}: ${u.url}`),
    `In Orbit: ${quoteUrl(quote.id)}`
  ].filter(Boolean);
  try {
    await ghl.addNote(quote.ghlContactId, parts.join("\n"));
    result.note = { ok: true };
  } catch (err) {
    result.note = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 3. Opportunity auf "Proposal / Contract Sent" und Wert = Total erstes Jahr
  if (!quote.ghlOpportunityId) {
    result.opportunity = { ok: false, skipped: "Keine Opportunity verknüpft" };
  } else {
    try {
      const list = await ghl.pipelines();
      const pipeline = list.find((p) => p.id === quote.ghlPipelineId);
      const stage = STAGE_NAMES().map((n) => pipeline?.stages.find((s) => s.name.toLowerCase() === n)).find(Boolean);
      const body: { pipelineStageId?: string; monetaryValue?: number } = {};
      if (stage) body.pipelineStageId = stage.id;
      if (process.env.GHL_SET_OPPORTUNITY_VALUE !== "false") body.monetaryValue = totals.firstYear;
      if (Object.keys(body).length) await ghl.updateOpportunity(quote.ghlOpportunityId, body);
      result.opportunity = stage
        ? { ok: true, stage: stage.name }
        : { ok: true, skipped: `Stufe „${process.env.GHL_PROPOSAL_STAGE_NAME || "Proposal Sent"}“ nicht in der Pipeline gefunden` };
    } catch (err) {
      result.opportunity = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  await saveGhlSync(quote.id, result);
  await logEvent(quote.id, senderName, "ghl_sync", result);
  const failed = [result.file, result.note, result.opportunity].some((r) => r && r.ok === false);
  if (failed) await reportProblem("GHL", `Ablage der Offerte ${quote.number} in GHL unvollständig`, { level: "warning", detail: result, key: "ghl-sync", path: `/offerten/${quote.id}` });
  return result;
}

import * as ghl from "./ghl";
import { invoiceOnboardingFee } from "./onboarding-invoice";
import { z } from "zod";
import { renderEmail } from "@/lib/mail/layout";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { callClaudeTool, claudeConfigured } from "./claude";
import { earlierCalls, firefliesConfigured, getTranscript, transcriptText, type Transcript } from "./fireflies";
import { onboardingUrl } from "./links";
import {
  applies,
  getOnboarding,
  knownFacts,
  PHASES,
  saveChecklist,
  toItem,
  type Onboarding,
  type OnboardingItem,
  type OnboardingOwner,
  type OnboardingPhase,
  type OnboardingProtocol
} from "./onboarding";
import { formatDate, type Lang } from "./quote";
import { getSettings } from "./settings";
import type { OnboardingTemplateItem, QuoteSettings } from "./settings-shared";
import { getQuote, logEvent, type Quote } from "./store";

/**
 * Verkettete Onboarding-Checklisten. Nach jedem Call mit dem Kunden schliesst Orbit den offenen Schritt ab und
 * erzeugt die Checkliste des nächsten aus drei Quellen: dem Protokoll des Calls, dem Stand der bisherigen Checkliste
 * und dem, was der Kunde in den Gesprächen gesagt hat (z.B. kein Smart Lock: dann kommt es nicht auf die Liste).
 * Ohne Claude oder ohne Protokoll greift die Vorlage mit ihren Bedingungen. Erfunden wird nichts.
 */

const orbitUrl = () => (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");

const planSchema = z.object({
  summary: z.string().default(""),
  decisions: z.array(z.string()).default([]),
  openPoints: z.array(z.string()).default([]),
  keep: z.array(z.string()).default([]),
  drop: z.array(z.object({ id: z.string(), reason: z.string().default("") })).default([]),
  extra: z
    .array(z.object({ title: z.string().min(1).max(120), detail: z.string().max(400).default(""), owner: z.enum(["customer", "elev8", "both"]) }))
    .max(8)
    .default([])
});
type Plan = z.infer<typeof planSchema>;

const planTool = {
  name: "plan_next_checklist",
  description: "Protokoll des Onboarding-Calls und Auswahl der Punkte für die nächste Checkliste.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      summary: { type: "string", description: "Zusammenfassung des Calls in 2 bis 4 Sätzen, nur was wirklich besprochen wurde." },
      decisions: { type: "array", items: { type: "string" }, description: "Beschlüsse und Zusagen, je ein kurzer Satz." },
      openPoints: { type: "array", items: { type: "string" }, description: "Offene Punkte und Fragen des Kunden, je ein kurzer Satz." },
      keep: { type: "array", items: { type: "string" }, description: "IDs der Vorlagenpunkte, die für diesen Kunden in die nächste Checkliste gehören." },
      drop: {
        type: "array",
        description: "Vorlagenpunkte, die der Kunde nicht braucht oder ausdrücklich abgelehnt hat, mit Grund.",
        items: { type: "object", additionalProperties: false, properties: { id: { type: "string" }, reason: { type: "string" } }, required: ["id", "reason"] }
      },
      extra: {
        type: "array",
        description: "Zusätzliche Punkte, die sich aus dem Call ergeben und nicht in der Vorlage stehen. Höchstens 8, nur wenn im Gespräch vereinbart.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string" },
            detail: { type: "string" },
            owner: { type: "string", enum: ["customer", "elev8", "both"] }
          },
          required: ["title", "detail", "owner"]
        }
      }
    },
    required: ["summary", "decisions", "openPoints", "keep", "drop", "extra"]
  }
} as const;

const PHASE_NAME: Record<OnboardingPhase, string> = {
  start: "Start (Kick-off)",
  setup: "Einrichtung (Call 2: danach sind die Einheiten auf den Kanälen live)",
  golive: "Feinschliff (Call 3, 2 bis 3 Tage nach Call 2: Feinschliff und Beantwortung der Fragen, die dazwischen aufkamen)"
};

async function plan(opts: {
  lang: Lang;
  quote: Quote | null;
  onboarding: Onboarding;
  next: OnboardingPhase;
  candidates: { item: OnboardingTemplateItem; matches: boolean }[];
  source: string;
}): Promise<Plan> {
  const prev = opts.onboarding.items.map((i) => `- [${i.done ? "x" : " "}] (${i.phase}, ${i.owner}) ${i.title}`).join("\n") || "(keine)";
  const offer = opts.quote?.lines.map((l) => `- ${l.title}`).join("\n") || "(unbekannt)";
  const needs = [opts.quote?.analysis?.summary, ...(opts.quote?.analysis?.needs ?? [])].filter(Boolean).join("\n") || "(keine Angaben)";
  const cand = opts.candidates
    .map((c) => `- id=${c.item.id} | ${c.item.title.de} | Wer: ${c.item.owner} | Bedingung: ${c.item.condition}${c.matches ? " (laut Offerte erfüllt)" : c.item.condition === "always" ? "" : " (laut Offerte nicht erkennbar)"}`)
    .join("\n");
  const system = `Du bist Noah, der Onboarding-Assistent von Elev8 (Software für Ferienunterkünfte). Nach einem Onboarding-Call schreibst du das Protokoll und wählst die Punkte der nächsten Checkliste "${PHASE_NAME[opts.next]}".
Regeln:
- Nur was im Call oder in den Unterlagen steht. Nichts erfinden, keine Zusagen und keine Termine ergänzen.
- Lehnt der Kunde etwas ab oder braucht er es nicht (z.B. keine Smart Locks), gehört der Punkt nach drop mit dem Grund, nicht nach keep.
- Punkte mit Bedingung nur behalten, wenn Offerte oder Call dafür sprechen.
- Sonst alle passenden Vorlagenpunkte behalten. Punkte der bisherigen Checkliste, die schon erledigt sind, nicht wiederholen.
- extra nur für Dinge, die im Call ausdrücklich vereinbart wurden. Titel kurz und konkret, Sprache des Kunden (${opts.lang === "en" ? "Englisch" : "Deutsch"}).
- Schreibe sachlich, ohne Floskeln, ohne Gedankenstriche als Stilmittel.`;
  const user = `Kunde: ${opts.onboarding.company || opts.onboarding.contactName}

Gekaufte Leistungen:
${offer}

Bedarf laut Verkaufsgespräch:
${needs}

Bisherige Checkliste mit Stand:
${prev}

Kandidaten für die nächste Checkliste (Vorlage):
${cand || "(keine)"}

Call-Protokoll bzw. Notizen:
${opts.source}`;
  const raw = await callClaudeTool({ system, user, tool: planTool as never, maxTokens: 3000 });
  return planSchema.parse(raw);
}

export type AdvanceResult =
  | { ok: true; onboarding: Onboarding; generated: OnboardingPhase | null; sent: boolean; usedClaude: boolean }
  | { ok: false; error: "not_found" | "no_open_step" | "legacy" };

/**
 * Schliesst den offenen Schritt ab und erzeugt die Checkliste des nächsten. transcript und notes sind optional;
 * ohne beides greift allein die Vorlage mit Stand der bisherigen Checkliste.
 */
export async function advanceOnboarding(
  id: string,
  opts: { transcript?: Transcript | null; notes?: string; actor: string }
): Promise<AdvanceResult> {
  const onboarding = await getOnboarding(id);
  if (!onboarding) return { ok: false, error: "not_found" };
  if (!onboarding.steps.length) return { ok: false, error: "legacy" };
  const idx = onboarding.steps.findIndex((s) => s.status === "open");
  if (idx < 0) return { ok: false, error: "no_open_step" };

  const [quote, settings] = await Promise.all([getQuote(onboarding.quoteId), getSettings()]);
  const lang = onboarding.language;
  const nextStep = onboarding.steps[idx + 1] ?? null;
  const next = nextStep?.phase ?? null;
  const source = [opts.transcript ? transcriptText(opts.transcript, 60_000) : "", opts.notes?.trim() ? `Notizen des Teams:\n${opts.notes.trim()}` : ""]
    .filter(Boolean)
    .join("\n\n");

  let protocol: OnboardingProtocol | null = null;
  let chosen: OnboardingItem[] = [];
  let usedClaude = false;

  if (next) {
    const candidates = (settings.onboarding?.items ?? [])
      .filter((i) => i.phase === next)
      .map((item) => ({ item, matches: quote ? applies(item, quote) : item.condition === "always" }));
    let aiPlan: Plan | null = null;
    if (source && claudeConfigured()) {
      aiPlan = await plan({ lang, quote, onboarding, next, candidates, source }).catch((err) => {
        console.error(`Onboarding ${onboarding.id}: Claude-Plan fehlgeschlagen:`, err);
        return null;
      });
    }
    const bookingUrl = settings.onboarding?.bookingUrl?.trim() || null;
    const known = new Set(candidates.map((c) => c.item.id));
    if (aiPlan) {
      usedClaude = true;
      const dropped = new Set(aiPlan.drop.map((d) => d.id));
      const keep = new Set(aiPlan.keep.filter((k) => known.has(k)));
      // Was Claude weder behält noch verwirft, bleibt, wenn die Bedingung erfüllt ist: lieber eine Zeile zu viel als ein vergessener Punkt
      chosen = candidates
        .filter((c) => !dropped.has(c.item.id) && (keep.has(c.item.id) || c.matches))
        .map((c) => toItem(c.item, lang, bookingUrl));
      aiPlan.extra.forEach((x, n) =>
        chosen.push({ id: `x-${next}-${Date.now().toString(36)}${n}`, phase: next, title: x.title, detail: x.detail, owner: x.owner as OnboardingOwner, link: null, done: false, doneAt: null, doneBy: null })
      );
      protocol = { summary: aiPlan.summary, decisions: aiPlan.decisions, openPoints: aiPlan.openPoints };
    } else {
      chosen = candidates.filter((c) => c.matches).map((c) => toItem(c.item, lang, bookingUrl));
      if (opts.notes?.trim()) protocol = { summary: opts.notes.trim().slice(0, 2000), decisions: [], openPoints: [] };
    }
    const callUrl = (next === "setup" ? settings.onboarding?.setupBookingUrl : settings.onboarding?.goliveBookingUrl)?.trim() || null;
    if (callUrl) chosen.unshift(bookingItem(next, lang, callUrl));
  } else if (source && claudeConfigured()) {
    // Letzter Schritt: nur das Protokoll
    const done = await plan({ lang, quote, onboarding, next: "golive", candidates: [], source }).catch(() => null);
    if (done) protocol = { summary: done.summary, decisions: done.decisions, openPoints: done.openPoints };
  }

  const now = new Date().toISOString();
  const steps = onboarding.steps.map((s, i) => {
    if (i === idx) return { ...s, status: "done" as const, completedAt: now, protocol, meetingId: opts.transcript?.id ?? s.meetingId };
    if (i === idx + 1) return { ...s, status: "open" as const, generatedAt: now };
    return s;
  });
  const saved = await saveChecklist(onboarding.id, [...onboarding.items, ...chosen], steps);
  if (!saved) return { ok: false, error: "not_found" };
  if (onboarding.ghlContactId && next) {
    // Stand im GHL-Kontakt: Call 1 erledigt → Datenübernahme, Call 2 erledigt → Schulung
    await ghl.setContactFields(onboarding.ghlContactId, { "contact.onboarding_status": next === "setup" ? "Data Import" : "Training" }, { overwrite: true }).catch((e) => console.error("GHL onboarding_status:", e));
  }
  if (quote) {
    await logEvent(quote.id, opts.actor, "onboarding_step", {
      completed: onboarding.steps[idx].phase,
      generated: next,
      items: chosen.length,
      claude: usedClaude,
      meeting: opts.transcript?.id ?? null
    });
  }

  let sent = false;
  if (next) {
    if (settings.onboarding?.autoSend) sent = await sendChecklist(saved.id, opts.actor);
    else await notifyOwnerForReview(saved, next, quote);
  } else if (protocol) {
    // Letzter Call: Rechnung über die Onboarding Fee in bexio (Entwurf), und nur das Protokoll geht an den Kunden
    await invoiceOnboardingFee(saved.id, opts.actor).catch((e) => console.error("bexio:", e));
    if (settings.onboarding?.autoSend) sent = await sendChecklist(saved.id, opts.actor);
    else await notifyOwnerForReview(saved, "golive", quote, true);
  }
  return { ok: true, onboarding: (await getOnboarding(saved.id)) ?? saved, generated: next, sent, usedClaude };
}

function bookingItem(phase: OnboardingPhase, lang: Lang, url: string): OnboardingItem {
  const title =
    phase === "setup"
      ? { de: "Einrichtungs-Call buchen", en: "Book the setup call" }
      : { de: "Call 3 buchen: Feinschliff und Fragen", en: "Book call 3: fine-tuning and questions" };
  const detail =
    phase === "setup"
      ? { de: "Termin für den zweiten Call wählen. Darin richten wir gemeinsam Unterkünfte und Kanäle ein, danach sind die Einheiten auf den Kanälen live.", en: "Pick a time for the second call, where we set up properties and channels together. Afterwards your units are live on the channels." }
      : { de: "Termin für den dritten Call wählen, am besten 2 bis 3 Tage nach Call 2. Darin machen wir den Feinschliff und beantworten die Fragen, die bis dahin aufkamen.", en: "Pick a time for the third call, ideally 2 to 3 days after call 2. We fine-tune and answer the questions that came up in between." };
  return { id: `book-${phase}`, phase, title: title[lang], detail: detail[lang], owner: "customer", link: url, done: false, doneAt: null, doneBy: null };
}

// ── Mails ────────────────────────────────────────────────────────────

const MAIL = {
  de: {
    sie: {
      subject: "Ihre nächste Onboarding-Checkliste", heading: (p: string) => `Weiter mit ${p}`, hi: (n: string) => `Guten Tag ${n}`,
      body: "Vielen Dank für das Gespräch. Unten finden Sie das Protokoll. Wir haben Ihre Onboarding-Checkliste für den nächsten Schritt aktualisiert. Darin sehen Sie, was Sie erledigen und was wir übernehmen. Bitte erledigen Sie Ihre Punkte bis zum nächsten Call.",
      cta: "Checkliste öffnen", book: (n: number) => `Termin für Call ${n} buchen`,
      protocol: "Das haben wir besprochen", decisions: "Vereinbart", open: "Noch offen",
      finalSubject: "Protokoll und Abschluss Ihres Onboardings", finalHeading: "Ihr Onboarding ist abgeschlossen",
      finalBody: "Vielen Dank für die gute Zusammenarbeit. Hier das Protokoll unseres letzten Calls. Bei Fragen melden Sie sich jederzeit.", finalCta: "Checkliste ansehen"
    },
    du: {
      subject: "Deine nächste Onboarding-Checkliste", heading: (p: string) => `Weiter mit ${p}`, hi: (n: string) => `Hallo ${n}`,
      body: "Vielen Dank für das Gespräch. Unten findest du das Protokoll. Wir haben deine Onboarding-Checkliste für den nächsten Schritt aktualisiert. Darin siehst du, was du erledigst und was wir übernehmen. Bitte erledige deine Punkte bis zum nächsten Call.",
      cta: "Checkliste öffnen", book: (n: number) => `Termin für Call ${n} buchen`,
      protocol: "Das haben wir besprochen", decisions: "Vereinbart", open: "Noch offen",
      finalSubject: "Protokoll und Abschluss deines Onboardings", finalHeading: "Dein Onboarding ist abgeschlossen",
      finalBody: "Vielen Dank für die gute Zusammenarbeit. Hier das Protokoll unseres letzten Calls. Bei Fragen melde dich jederzeit.", finalCta: "Checkliste ansehen"
    }
  },
  en: {
    subject: "Your next onboarding checklist", heading: (p: string) => `Next up: ${p}`, hi: (n: string) => `Dear ${n},`,
    body: "Thank you for the call. You will find the minutes below. We have updated your onboarding checklist for the next step. It shows what you do and what we take care of. Please complete your items before the next call.",
    cta: "Open checklist", book: (n: number) => `Book call ${n}`,
    protocol: "What we discussed", decisions: "Agreed", open: "Still open",
    finalSubject: "Minutes and wrap-up of your onboarding", finalHeading: "Your onboarding is complete",
    finalBody: "Thank you for the great collaboration. Here are the minutes of our last call. Get in touch any time if you have questions.", finalCta: "View checklist"
  }
} as const;
const PHASE_LABEL = { de: { start: "Start", setup: "Einrichtung", golive: "Feinschliff" }, en: { start: "Start", setup: "Setup", golive: "Fine-tuning" } } as const;

/**
 * Schickt dem Kunden nach einem Call das Protokoll, den Link zur neuen Checkliste und den Link zur Buchung des nächsten
 * Calls. Nach dem letzten Call gibt es keinen nächsten Schritt: dann geht nur das Protokoll raus.
 */
export async function sendChecklist(id: string, actor: string): Promise<boolean> {
  const onboarding = await getOnboarding(id);
  if (!onboarding || !onboarding.contactEmail || !mailConfigured()) return false;
  const openStep = onboarding.steps.find((s) => s.status === "open");
  const lastDone = [...onboarding.steps].reverse().find((s) => s.status === "done" && s.protocol);
  const final = !openStep && onboarding.steps.length > 0 && onboarding.steps[onboarding.steps.length - 1].status === "done" && !onboarding.steps[onboarding.steps.length - 1].sentAt;
  const step = openStep ?? (final ? onboarding.steps[onboarding.steps.length - 1] : null);
  if (!step) return false;
  const quote = await getQuote(onboarding.quoteId);
  const settings = await getSettings();
  const lang = onboarding.language === "en" ? "en" : "de";
  const tx = lang === "en" ? MAIL.en : MAIL.de[onboarding.addressForm === "du" ? "du" : "sie"];
  const name = onboarding.addressForm === "du" ? onboarding.contactName.split(" ")[0] || onboarding.contactName : onboarding.contactName;
  const protocol = lastDone?.protocol ?? null;
  const protocolBlocks = protocol
    ? [
        ...(protocol.summary ? [{ type: "paragraph" as const, text: tx.protocol }, { type: "quote" as const, text: protocol.summary }] : []),
        ...(protocol.decisions.length ? [{ type: "paragraph" as const, text: tx.decisions }, { type: "list" as const, items: protocol.decisions }] : []),
        ...(protocol.openPoints.length ? [{ type: "paragraph" as const, text: tx.open }, { type: "list" as const, items: protocol.openPoints }] : [])
      ]
    : [];
  const nextCall = step.phase === "setup" ? { n: 2, url: settings.onboarding?.setupBookingUrl?.trim() } : step.phase === "golive" ? { n: 3, url: settings.onboarding?.goliveBookingUrl?.trim() } : null;
  const subject = final ? tx.finalSubject : tx.subject;
  const { html, text } = renderEmail({
    lang,
    preheader: subject,
    heading: final ? tx.finalHeading : tx.heading(PHASE_LABEL[lang][step.phase]),
    blocks: [{ type: "paragraph", text: tx.hi(name || "") }, { type: "paragraph", text: final ? tx.finalBody : tx.body }, ...protocolBlocks],
    cta: { label: final ? tx.finalCta : tx.cta, url: onboardingUrl(onboarding.token) },
    ...(!final && nextCall?.url ? { cta2: { label: tx.book(nextCall.n), url: nextCall.url } } : {}),
    footer: `${settings.issuer.company} · ${formatDate(new Date(), lang)}`
  });
  const res = await sendMail({
    to: onboarding.contactEmail,
    subject,
    html,
    text,
    replyTo: onboarding.ownerEmail || undefined,
    tags: [{ name: "type", value: final ? "onboarding_final" : "onboarding_checklist" }]
  });
  if (!res.ok) {
    if (quote) await logEvent(quote.id, actor, "onboarding_send_failed", { error: res.reason });
    return false;
  }
  const steps = onboarding.steps.map((s) => (s === step ? { ...s, sentAt: new Date().toISOString() } : s));
  await saveChecklist(onboarding.id, onboarding.items, steps);
  if (quote) await logEvent(quote.id, actor, "onboarding_sent", { phase: step.phase, to: onboarding.contactEmail, final });
  return true;
}

async function notifyOwnerForReview(onboarding: Onboarding, phase: OnboardingPhase, quote: Quote | null, final = false) {
  const to = onboarding.ownerEmail;
  if (!to || !mailConfigured()) return;
  const who = onboarding.company || onboarding.contactName;
  const { html, text } = renderEmail({
    lang: "de",
    preheader: final ? `Abschluss-Protokoll für ${who} liegt zur Prüfung bereit.` : `Checkliste ${PHASE_LABEL.de[phase]} für ${who} liegt zur Prüfung bereit.`,
    heading: final ? `Abschluss-Protokoll für ${who}` : `Nächste Checkliste für ${who}`,
    blocks: [
      { type: "paragraph", text: final
        ? `Nach dem letzten Call hat Orbit das Protokoll erstellt${quote ? ` (Offerte ${quote.number})` : ""}. Bitte prüfen und dem Kunden senden.`
        : `Nach dem Call hat Orbit die Checkliste „${PHASE_LABEL.de[phase]}“ erzeugt${quote ? ` (Offerte ${quote.number})` : ""}. Bitte prüfen und dem Kunden senden. Das Protokoll geht mit der Checkliste und dem Link zum nächsten Call an den Kunden.` }
    ],
    cta: { label: final ? "Protokoll prüfen" : "Checkliste prüfen", url: `${orbitUrl()}/offerten/onboarding/${onboarding.id}` },
    footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
  });
  await sendMail({ to, subject: `Checkliste bereit: ${who}`, html, text, tags: [{ name: "type", value: "onboarding_review" }] });
}

/** Letzter Fireflies-Call mit dem Kunden seit der Annahme (Rückfall, wenn der Webhook ihn nicht zugeordnet hat). */
export async function latestCustomerTranscript(onboarding: Onboarding): Promise<Transcript | null> {
  if (!onboarding.contactEmail || !firefliesConfigured()) return null;
  const calls = await earlierCalls(onboarding.contactEmail, null, 3);
  const since = new Date(onboarding.createdAt).getTime() - 86_400_000;
  const fresh = calls.find((c) => c.dateString && new Date(c.dateString).getTime() >= since);
  if (!fresh) return null;
  return getTranscript(fresh.id).catch(() => null);
}

/**
 * Stellt ein Onboarding aus der Zeit vor den drei Schritten auf die verketteten Checklisten um: Start bleibt
 * (mit dem Wissen aus dem Demo-Call), Einrichtung und Feinschliff entstehen nach den Calls. Nur möglich,
 * solange in diesen späteren Phasen nichts erledigt ist, damit kein Fortschritt verloren geht.
 */
export async function convertToSteps(id: string, actor: string): Promise<{ ok: true; onboarding: Onboarding } | { ok: false; error: "not_found" | "already" | "has_progress" }> {
  const onboarding = await getOnboarding(id);
  if (!onboarding) return { ok: false, error: "not_found" };
  if (onboarding.steps.length) return { ok: false, error: "already" };
  if (onboarding.items.some((i) => i.phase !== "start" && i.done)) return { ok: false, error: "has_progress" };
  const quote = await getQuote(onboarding.quoteId);
  const start = onboarding.items.filter((i) => i.phase === "start");
  const have = new Set(start.map((i) => i.id));
  const facts = quote ? knownFacts(quote).filter((i) => !have.has(i.id)) : [];
  const items = [...start.slice(0, 1), ...facts, ...start.slice(1)];
  const now = new Date().toISOString();
  const steps = PHASES.map((phase, n) => ({
    phase,
    status: n === 0 ? ("open" as const) : ("locked" as const),
    protocol: null,
    meetingId: null,
    generatedAt: n === 0 ? now : null,
    sentAt: n === 0 ? now : null,
    completedAt: null
  }));
  const saved = await saveChecklist(onboarding.id, items, steps);
  if (!saved) return { ok: false, error: "not_found" };
  if (quote) await logEvent(quote.id, actor, "onboarding_converted", { items: items.length });
  return { ok: true, onboarding: saved };
}

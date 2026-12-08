import { mailConfigured, sendMail } from "@/lib/mail/send";
import { renderEmail } from "@/lib/mail/layout";
import { NO_SHOW } from "./appointment-status";
import type { Transcript } from "./fireflies";
import * as ghl from "./ghl";
import type { Onboarding } from "./onboarding";
import { logEvent } from "./store";
import { reportProblem } from "@/lib/platform/alerts";

/**
 * Hat bei einem Onboarding-Call wirklich ein Gespräch mit dem Kunden stattgefunden?
 *  - held: genug Aussagen von mindestens zwei Sprechern, kein No-Show-Hinweis → nächste Checkliste
 *  - noshow: "No-Show" im kurzen Transkript, oder fast nichts gesagt → keine Checkliste, Sales-Person wird informiert
 *  - unclear: dazwischen → nichts raten, Sales-Person prüft und kann im Onboarding von Hand weitermachen
 */
const REAL = 30;
const ALMOST_NOTHING = 10;

export type CallOutcome = "held" | "noshow" | "unclear";

export function judgeOnboardingCall(t: Pick<Transcript, "sentences">): CallOutcome {
  const sentences = t.sentences.filter((s) => s.text.trim());
  const mention = sentences.some((s) => NO_SHOW.test(s.text));
  const speakers = new Set(sentences.map((s) => s.speaker).filter(Boolean));
  if (mention && sentences.length < REAL) return "noshow";
  if (sentences.length < ALMOST_NOTHING) return "noshow";
  if (!mention && sentences.length >= REAL && speakers.size >= 2) return "held";
  return "unclear";
}

const orbitUrl = () => (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");

/** Meldet der Sales-Person, dass der Call nicht oder nicht eindeutig stattfand. Die Checkliste bleibt unverändert. */
export async function reportOnboardingCall(onboarding: Onboarding, transcript: Pick<Transcript, "title" | "dateString">, outcome: "noshow" | "unclear"): Promise<string> {
  const idx = onboarding.steps.findIndex((s) => s.status === "open");
  const call = idx === 0 ? "Kick-off" : `Call ${idx + 1}`;
  const who = onboarding.company || onboarding.contactName;
  const when = transcript.dateString ? new Date(transcript.dateString).toLocaleString("de-CH", { timeZone: "Europe/Zurich", dateStyle: "medium", timeStyle: "short" }) : "";
  const text =
    outcome === "noshow"
      ? `${call} mit ${who}${when ? ` (${when})` : ""}: Der Kunde ist offenbar nicht erschienen. Orbit hat keine Checkliste erzeugt und nichts an den Kunden gesendet. Bitte einen neuen Termin vereinbaren.`
      : `${call} mit ${who}${when ? ` (${when})` : ""}: Aus der Aufnahme geht nicht eindeutig hervor, ob der Call stattfand. Orbit hat nichts erzeugt und nichts an den Kunden gesendet. Fand er statt, kannst du im Onboarding von Hand zum nächsten Schritt gehen.`;
  if (onboarding.ghlContactId && ghl.ghlConfigured()) {
    await ghl.addNote(onboarding.ghlContactId, `${call}: ${outcome === "noshow" ? "Kunde nicht erschienen (Orbit)" : "Status unklar, bitte prüfen (Orbit)"}${when ? `, ${when}` : ""}`).catch(() => {});
    if (outcome === "noshow") await ghl.addTags(onboarding.ghlContactId, ["onboarding-no-show"]).catch(() => {});
  }
  await logEvent(onboarding.quoteId, "Fireflies", outcome === "noshow" ? "onboarding_noshow" : "onboarding_call_unclear", { call, at: transcript.dateString }).catch(() => {});
  if (outcome === "unclear") await reportProblem("Onboarding", `${call} mit ${who}: Status unklar, es wurde nichts erzeugt`, { level: "warning", key: `unclear-${onboarding.id}`, path: `/offerten/onboarding/${onboarding.id}` });
  if (onboarding.ownerEmail && mailConfigured()) {
    const { html, text: plain } = renderEmail({
      lang: "de",
      preheader: text,
      heading: outcome === "noshow" ? `${call}: Kunde nicht erschienen` : `${call}: bitte prüfen`,
      blocks: [{ type: "paragraph", text }],
      cta: { label: "Onboarding öffnen", url: `${orbitUrl()}/offerten/onboarding/${onboarding.id}` },
      footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
    });
    await sendMail({ to: onboarding.ownerEmail, subject: `${call} ${outcome === "noshow" ? "nicht erschienen" : "prüfen"}: ${who}`, html, text: plain, tags: [{ name: "type", value: "onboarding_call_review" }] });
  }
  return outcome === "noshow" ? `${call}: Kunde nicht erschienen` : `${call}: Status unklar, Prüfung angefordert`;
}

import { mailConfigured, sendMail } from "@/lib/mail/send";
import { renderEmail } from "@/lib/mail/layout";
import { isInternalEmail, type Transcript } from "./fireflies";
import * as ghl from "./ghl";

/**
 * Terminstatus in GHL nach einem Demo-Call (Playbook "GHL appointment status after every demo call").
 * Das Team sagt bei einem No-Show im Call "No-Show", so existiert immer eine Aufnahme mit diesem Inhalt.
 *  - Nur ein "No-Show" im kurzen Transkript: noshow
 *  - Echtes Gespräch mit dem Lead ohne No-Show-Hinweis: showed
 *  - Alles andere: nichts raten, Tag "[ai] - status check needed" und Meldung an den zuständigen User
 * Nur für Termine in den Demo-Kalendern (GHL_DEMO_CALENDAR_IDS) und nur mit GHL_APPOINTMENT_STATUS=true.
 * Zusätzlich führt Orbit die Stufe der Opportunity mit (Demo Completed / Demo No-Show, nie rückwärts).
 */

export const REVIEW_TAG = "[ai] - status check needed";
export const NO_SHOW = /\bno[\s-]?show\b|nicht erschienen|nicht aufgetaucht|nicht teilgenommen|hat sich nicht gemeldet|kam nicht/i;
const REAL_CONVERSATION_SENTENCES = 30;

export function appointmentStatusEnabled(): boolean {
  return process.env.GHL_APPOINTMENT_STATUS === "true" && ghl.ghlConfigured();
}
const demoCalendars = () => new Set((process.env.GHL_DEMO_CALENDAR_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));

/** Demo-Kalender: die in GHL_DEMO_CALENDAR_IDS, sonst alle, deren Name zu GHL_DEMO_CALENDAR_PATTERN passt (Standard "demo"). Onboarding-Kalender nie. */
async function isDemoCalendar(calendarId: string): Promise<boolean> {
  const ids = demoCalendars();
  if (ids.size) return ids.has(calendarId);
  const name = (await ghl.calendarNames().catch(() => new Map<string, string>())).get(calendarId) ?? "";
  return new RegExp(process.env.GHL_DEMO_CALENDAR_PATTERN || "demo", "i").test(name) && !/kick[\s-]?off|onboarding/i.test(name);
}

export type Outcome = "showed" | "noshow" | "unclear";

/** Wertet das Transkript aus. Reine Funktion, damit sie sich testen lässt. */
export function judgeTranscript(t: Pick<Transcript, "sentences">): Outcome {
  const sentences = t.sentences.filter((s) => s.text.trim());
  const mention = sentences.some((s) => NO_SHOW.test(s.text));
  const speakers = new Set(sentences.map((s) => s.speaker).filter(Boolean));
  if (mention && sentences.length < REAL_CONVERSATION_SENTENCES) return "noshow";
  if (!mention && sentences.length >= REAL_CONVERSATION_SENTENCES && speakers.size >= 2) return "showed";
  return "unclear";
}

export type StatusResult = { handled: boolean; outcome?: Outcome; note?: string };

/**
 * Setzt den Status des Demo-Termins zum Call. handled = true bei No-Show (kein Offertweg mehr nötig);
 * bei showed läuft die Offertprüfung weiter.
 */
export async function applyAppointmentStatus(transcript: Transcript): Promise<StatusResult> {
  if (!appointmentStatusEnabled()) return { handled: false };
  const externals = [...transcript.participants, ...transcript.attendees.map((a) => a.email ?? "")].filter((e) => e && !isInternalEmail(e));
  if (!externals.length) return { handled: false };
  let contact: ghl.GhlContact | null = null;
  for (const email of [...new Set(externals)]) {
    contact = await ghl.findContactByEmail(email).catch(() => null);
    if (contact) break;
  }
  if (!contact) return { handled: false };

  const held = transcript.dateString ? new Date(transcript.dateString).getTime() : NaN;
  const demoFlags = new Map<string, boolean>();
  const all = await ghl.contactAppointments(contact.id).catch(() => []);
  for (const a of all) if (!demoFlags.has(a.calendarId)) demoFlags.set(a.calendarId, await isDemoCalendar(a.calendarId));
  const candidates = all
    .filter((a) => demoFlags.get(a.calendarId) && a.status === "confirmed" && new Date(a.endTime).getTime() < Date.now())
    .filter((a) => Number.isNaN(held) || Math.abs(new Date(a.startTime).getTime() - held) < 90 * 60_000);
  if (candidates.length !== 1) return { handled: false };
  const appt = candidates[0];

  const outcome = judgeTranscript(transcript);
  const when = new Date(appt.startTime).toLocaleString("de-CH", { timeZone: "Europe/Zurich", dateStyle: "medium", timeStyle: "short" });
  if (outcome === "unclear") {
    await ghl.addTags(contact.id, [REVIEW_TAG]).catch(() => {});
    await ghl.addNote(contact.id, `Status nicht gesetzt (Orbit): Aus der Aufnahme geht nicht eindeutig hervor, ob der Call stattfand. Termin ${when}. Bitte Status prüfen.`).catch(() => {});
    await notifyAssigned(contact, appt, `Der Status des Termins vom ${when} ist unklar. Bitte in GHL prüfen und setzen.`);
    return { handled: false, outcome, note: "Status unklar, Prüfung angefordert" };
  }
  await ghl.setAppointmentStatus(appt.id, outcome);
  // Stufe der Opportunity mitführen, damit die GHL-Workflows (z.B. Nurturing nach No-Show) auslösen
  const moved = await ghl.moveContactOpportunity(contact.id, outcome === "noshow" ? ghl.STAGE.noShow() : ghl.STAGE.demoCompleted());
  if (!moved.ok) void import("@/lib/platform/alerts").then((m) => m.reportProblem("GHL", `Opportunity nach Terminstatus «${outcome}» nicht verschoben`, { level: "warning", detail: moved.note, key: "stage-appointment" }));
  const reason =
    outcome === "noshow" ? "im Call wurde „No-Show“ festgehalten, kein Gespräch mit dem Lead" : "Gespräch mit dem Lead laut Aufnahme";
  await ghl.addNote(contact.id, `Status set by AI: ${outcome}. Reason: ${reason}. Appointment ${when}.`).catch(() => {});
  return { handled: outcome === "noshow", outcome, note: `Terminstatus ${outcome} gesetzt` };
}

async function notifyAssigned(contact: ghl.GhlContact, appt: ghl.GhlAppointment, message: string) {
  const id = appt.assignedUserId || contact.assignedTo;
  const to = id ? (await ghl.getUser(id))?.email : "";
  if (!to || !mailConfigured()) return;
  const { html, text } = renderEmail({
    lang: "de",
    preheader: message,
    heading: `Terminstatus prüfen: ${contact.company || contact.name}`,
    blocks: [{ type: "paragraph", text: message }],
    cta: { label: "Kontakt in GHL öffnen", url: ghl.contactUrl(contact.id) },
    footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
  });
  await sendMail({ to, subject: `Terminstatus prüfen: ${contact.company || contact.name}`, html, text, tags: [{ name: "type", value: "appointment_status_review" }] });
}


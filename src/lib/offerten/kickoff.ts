import { sql } from "@/lib/db";
import * as ghl from "./ghl";
import { getOnboarding, setItemDone, type Onboarding } from "./onboarding";
import { logEvent } from "./store";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { renderEmail } from "@/lib/mail/layout";
import { reportProblem } from "@/lib/platform/alerts";
import type { AppointmentHook } from "./prep";

/**
 * Der Kunde hat den Kick-off-Call gebucht (GHL-Workflow "Termin gebucht" ruft den Webhook auf):
 * - Punkt "Kick-off-Call buchen" in der Checkliste abhaken
 * - Termin am Onboarding speichern
 * - Opportunity in die Stufe "Onboarding" (nie rückwärts)
 * - Termin in das Feld der Opportunity schreiben (GHL_OPP_KICKOFF_FIELD_KEY, z.B. opportunity.kickoff_call) und als Notiz am Kontakt
 */
export const KICKOFF_CALENDAR = () => new RegExp(process.env.GHL_KICKOFF_CALENDAR_PATTERN || "kick[\\s-]?off", "i");
/** Kalender der weiteren Onboarding-Calls: dafür gibt es keine Demo-Vorbereitung */
export const OTHER_ONBOARDING_CALENDAR = () => new RegExp(process.env.GHL_ONBOARDING_CALENDAR_PATTERN || "onboarding|call\\s*[23]|setup|feinschliff|training", "i");

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("de-CH", { timeZone: "Europe/Zurich", dateStyle: "full", timeStyle: "short" }) : "";

async function findOnboarding(contactId: string, email: string): Promise<Onboarding | null> {
  const [row] = await sql<{ id: string }[]>`
    SELECT id FROM onboardings
    WHERE status = 'open' AND (ghl_contact_id = ${contactId} OR (${email} <> '' AND lower(contact_email) = ${email}))
    ORDER BY created_at DESC LIMIT 1`;
  return row ? getOnboarding(row.id) : null;
}

export async function handleKickoffBooked(hook: AppointmentHook): Promise<{ ok: boolean; note: string }> {
  if (!ghl.ghlConfigured()) return { ok: false, note: "GHL nicht konfiguriert" };
  const contact = await ghl.getContact(hook.contactId);
  const onboarding = await findOnboarding(hook.contactId, (contact?.email ?? "").toLowerCase());
  if (!onboarding) return { ok: false, note: "kein offenes Onboarding zu diesem Kontakt" };
  const start = hook.startTime ? new Date(hook.startTime) : null;
  const startIso = start && !Number.isNaN(start.getTime()) ? start.toISOString() : null;

  const previous = await sql<{ kickoff_at: Date | null }[]>`SELECT kickoff_at FROM onboardings WHERE id = ${onboarding.id}`;
  const moved = Boolean(previous[0]?.kickoff_at && startIso && previous[0].kickoff_at.toISOString() !== startIso);
  await sql`UPDATE onboardings SET kickoff_at = ${startIso}, kickoff_appointment_id = ${hook.appointmentId}, updated_at = now() WHERE id = ${onboarding.id}`;
  await setItemDone(onboarding, "kickoff", true, { name: "Kunde (Buchung)", asCustomer: false }).catch((e) => console.error("Kick-off abhaken:", e));

  const [q] = await sql<{ ghl_opportunity_id: string | null }[]>`SELECT ghl_opportunity_id FROM quotes WHERE id = ${onboarding.quoteId}`;
  const oppId = q?.ghl_opportunity_id;
  const result: Record<string, string> = {};
  if (oppId) {
    const stage = process.env.GHL_ONBOARDING_STAGE_NAME || "Onboarding";
    result.stage = (await ghl.moveOpportunityToStage(oppId, hook.contactId, stage, true).catch((e) => ({ ok: false, note: String(e) }))).note;
    const key = process.env.GHL_OPP_KICKOFF_FIELD_KEY?.trim();
    if (key && startIso) result.field = (await ghl.setOpportunityField(oppId, key, when(startIso)).catch((e) => ({ ok: false, note: String(e) }))).note;
  } else result.stage = "keine Opportunity verknüpft";
  if (startIso) await ghl.addNote(hook.contactId, `Kick-off-Call ${moved ? "verschoben auf" : "gebucht:"} ${when(startIso)}`).catch(() => {});
  await logEvent(onboarding.quoteId, "GHL", moved ? "kickoff_moved" : "kickoff_booked", { at: startIso, ...result }).catch(() => {});
  return { ok: true, note: JSON.stringify(result) };
}

/** Der Kunde hat den Kick-off abgesagt: Termin und Häkchen zurücknehmen, Datum in der Opportunity löschen, Sales-Person informieren. */
export async function handleKickoffCancelled(hook: AppointmentHook): Promise<{ ok: boolean; note: string }> {
  const [row] = await sql<{ id: string }[]>`SELECT id FROM onboardings WHERE kickoff_appointment_id = ${hook.appointmentId} ORDER BY created_at DESC LIMIT 1`;
  if (!row) return { ok: false, note: "kein Onboarding mit diesem Kick-off-Termin" };
  const onboarding = await getOnboarding(row.id);
  if (!onboarding) return { ok: false, note: "Onboarding nicht gefunden" };
  await sql`UPDATE onboardings SET kickoff_at = NULL, kickoff_appointment_id = NULL, kickoff_reminded_at = NULL, kickoff_reminders = 0, updated_at = now() WHERE id = ${onboarding.id}`;
  await setItemDone(onboarding, "kickoff", false, { name: "Kunde (Absage)", asCustomer: false }).catch(() => {});
  const [q] = await sql<{ ghl_opportunity_id: string | null }[]>`SELECT ghl_opportunity_id FROM quotes WHERE id = ${onboarding.quoteId}`;
  const key = process.env.GHL_OPP_KICKOFF_FIELD_KEY?.trim();
  if (q?.ghl_opportunity_id && key) await ghl.setOpportunityField(q.ghl_opportunity_id, key, "abgesagt").catch(() => {});
  if (onboarding.ghlContactId) await ghl.addNote(onboarding.ghlContactId, "Kick-off-Call abgesagt (Orbit). Neuen Termin vereinbaren.").catch(() => {});
  await logEvent(onboarding.quoteId, "GHL", "kickoff_cancelled", {}).catch(() => {});
  const who = onboarding.company || onboarding.contactName;
  if (onboarding.ownerEmail && mailConfigured()) {
    const text = `${who} hat den Kick-off-Call abgesagt. Bitte einen neuen Termin vereinbaren oder nachfassen. Die Erinnerung läuft wieder an.`;
    const base = (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");
    const { html, text: plain } = renderEmail({
      lang: "de",
      preheader: text,
      heading: `Kick-off abgesagt: ${who}`,
      blocks: [{ type: "paragraph", text }],
      cta: { label: "Onboarding öffnen", url: `${base}/offerten/onboarding/${onboarding.id}` },
      footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
    });
    await sendMail({ to: onboarding.ownerEmail, subject: `Kick-off abgesagt: ${who}`, html, text: plain, tags: [{ name: "type", value: "kickoff_cancelled" }] });
  }
  return { ok: true, note: "zurückgenommen" };
}

export async function reportKickoffResult(r: { ok: boolean; note: string }, hook: AppointmentHook) {
  if (!r.ok) await reportProblem("Kick-off", `Kick-off-Termin ${hook.appointmentId} nicht verarbeitet`, { level: "warning", detail: r.note, key: `kickoff-${r.note}` });
}

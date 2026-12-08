import { sql } from "@/lib/db";
import * as ghl from "./ghl";
import { getOnboarding, setItemDone, type Onboarding } from "./onboarding";
import { logEvent } from "./store";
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
  if (startIso) await ghl.addNote(hook.contactId, `Kick-off-Call gebucht: ${when(startIso)}`).catch(() => {});
  await logEvent(onboarding.quoteId, "GHL", "kickoff_booked", { at: startIso, ...result }).catch(() => {});
  return { ok: true, note: JSON.stringify(result) };
}

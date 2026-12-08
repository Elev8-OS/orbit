import { sql } from "@/lib/db";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { renderEmail } from "@/lib/mail/layout";
import * as ghl from "./ghl";
import { logEvent } from "./store";

/**
 * Hat der Kunde drei Werktage nach der Annahme keinen Kick-off gebucht, erinnert Orbit die Sales-Person
 * (Mail, Notiz am GHL-Kontakt). Danach höchstens noch einmal nach weiteren drei Werktagen.
 * Gesendet wird nur werktags zwischen 8 und 18 Uhr (Zürich). Läuft stündlich im Hintergrund.
 */
const AFTER_WORKDAYS = Number(process.env.KICKOFF_REMINDER_WORKDAYS) || 3;
const MAX_REMINDERS = 2;

/** Werktage (Mo bis Fr) zwischen zwei Zeitpunkten, ohne Feiertage */
export function workdaysBetween(from: Date, to: Date): number {
  let n = 0;
  const d = new Date(from);
  d.setUTCHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setUTCHours(0, 0, 0, 0);
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}

function zurich(now: Date): { weekday: boolean; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", weekday: "short", hour: "numeric", hour12: false }).formatToParts(now);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
  return { weekday: !["Sat", "Sun"].includes(wd), hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0) };
}

const orbitUrl = () => (process.env.AUTH_URL || "https://myorbit.elev8-suite.com").replace(/\/+$/, "");

export async function runKickoffReminders(now = new Date()): Promise<void> {
  const z = zurich(now);
  if (!z.weekday || z.hour < 8 || z.hour >= 18) return;
  const rows = await sql<
    { id: string; quote_id: string; company: string; contact_name: string; owner_email: string; ghl_contact_id: string | null; created_at: Date; kickoff_reminded_at: Date | null; kickoff_reminders: number; items: { id: string; done: boolean }[] }[]
  >`SELECT id, quote_id, company, contact_name, owner_email, ghl_contact_id, created_at, kickoff_reminded_at, kickoff_reminders, items
    FROM onboardings
    WHERE status = 'open' AND kickoff_at IS NULL AND kickoff_reminders < ${MAX_REMINDERS} AND created_at < now() - interval '2 days'`;
  for (const r of rows) {
    if (r.items?.find((i) => i.id === "kickoff")?.done) continue;
    const since = r.kickoff_reminded_at ?? r.created_at;
    if (workdaysBetween(since, now) < AFTER_WORKDAYS) continue;
    const who = r.company || r.contact_name;
    const text = `${who} hat die Offerte angenommen, aber noch keinen Kick-off-Call gebucht. Bitte nachfassen oder einen Termin vorschlagen.`;
    if (r.owner_email && mailConfigured()) {
      const { html, text: plain } = renderEmail({
        lang: "de",
        preheader: text,
        heading: `Kick-off fehlt: ${who}`,
        blocks: [{ type: "paragraph", text }],
        cta: { label: "Onboarding öffnen", url: `${orbitUrl()}/offerten/onboarding/${r.id}` },
        footer: "Diese E-Mail wurde von der Offerten-App in Orbit gesendet."
      });
      await sendMail({ to: r.owner_email, subject: `Kick-off noch nicht gebucht: ${who}`, html, text: plain, tags: [{ name: "type", value: "kickoff_reminder" }] });
    }
    if (r.ghl_contact_id && ghl.ghlConfigured()) await ghl.addNote(r.ghl_contact_id, `Erinnerung (Orbit): Kick-off-Call seit ${AFTER_WORKDAYS} Werktagen nicht gebucht.`).catch(() => {});
    await sql`UPDATE onboardings SET kickoff_reminders = kickoff_reminders + 1, kickoff_reminded_at = now() WHERE id = ${r.id}`;
    await logEvent(r.quote_id, "Orbit", "kickoff_reminder", { number: r.kickoff_reminders + 1 }).catch(() => {});
  }
}

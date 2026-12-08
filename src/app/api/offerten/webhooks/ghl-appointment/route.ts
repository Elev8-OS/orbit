import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { handleKickoffBooked, KICKOFF_CALENDAR, OTHER_ONBOARDING_CALENDAR } from "@/lib/offerten/kickoff";
import { parseAppointmentHook, prepareDemoCall } from "@/lib/offerten/prep";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * GHL-Workflow "Termin gebucht" ruft hier auf (Webhook-Aktion mit Header x-orbit-secret).
 * Antwortet sofort; die Arbeit läuft im Hintergrund (Demo-Vorbereitung, oder beim Kick-off-Kalender das Onboarding). Öffentlich erreichbar, deshalb nur mit Secret (GHL_PREP_WEBHOOK_SECRET).
 */
export async function POST(request: Request) {
  const secret = process.env.GHL_PREP_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "not_configured" }, { status: 503 });
  if (!safeEqual(request.headers.get("x-orbit-secret") ?? "", secret)) return Response.json({ error: "invalid_secret" }, { status: 401 });
  const hook = parseAppointmentHook(await request.json().catch(() => null));
  if (!hook) return Response.json({ error: "invalid_body" }, { status: 400 });
  const cal = hook.calendarName ?? "";
  // Kick-off-Call: Onboarding vorantreiben. Weitere Onboarding-Calls: nichts tun. Alles andere sind Demo-Calls.
  if (KICKOFF_CALENDAR().test(cal)) after(() => handleKickoffBooked(hook).catch((e) => console.error("Kick-off gebucht:", e)));
  else if (OTHER_ONBOARDING_CALENDAR().test(cal)) return Response.json({ ok: true, skipped: "onboarding_call" });
  else after(() => prepareDemoCall(hook));
  return Response.json({ ok: true });
}

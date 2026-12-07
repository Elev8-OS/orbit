import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { parseAppointmentHook, prepareDemoCall } from "@/lib/offerten/prep";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * GHL-Workflow "Termin gebucht" ruft hier auf (Webhook-Aktion mit Header x-orbit-secret).
 * Antwortet sofort; die Vorbereitung läuft im Hintergrund. Öffentlich erreichbar, deshalb nur mit Secret (GHL_PREP_WEBHOOK_SECRET).
 */
export async function POST(request: Request) {
  const secret = process.env.GHL_PREP_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "not_configured" }, { status: 503 });
  if (!safeEqual(request.headers.get("x-orbit-secret") ?? "", secret)) return Response.json({ error: "invalid_secret" }, { status: 401 });
  const hook = parseAppointmentHook(await request.json().catch(() => null));
  if (!hook) return Response.json({ error: "invalid_body" }, { status: 400 });
  after(() => prepareDemoCall(hook));
  return Response.json({ ok: true });
}

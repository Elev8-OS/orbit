import { z } from "zod";
import { requireOffertenUser } from "@/lib/offerten/access";
import { getOnboarding } from "@/lib/offerten/onboarding";
import { advanceOnboarding, latestCustomerTranscript } from "@/lib/offerten/onboarding-flow";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({ notes: z.string().max(10_000).optional() });

/**
 * Team: Call abgeschlossen. Schliesst den offenen Schritt ab und erzeugt die nächste Checkliste aus dem Protokoll
 * (letzter Fireflies-Call mit dem Kunden und/oder Notizen) und dem Stand der bisherigen Checkliste.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const onboarding = await getOnboarding((await params).id);
  if (!onboarding) return Response.json({ error: "not_found" }, { status: 404 });
  const transcript = await latestCustomerTranscript(onboarding).catch(() => null);
  const result = await advanceOnboarding(onboarding.id, { transcript, notes: parsed.data.notes, actor: access.user.name });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.error === "not_found" ? 404 : 409 });
  return Response.json({ onboarding: result.onboarding, generated: result.generated, sent: result.sent, usedClaude: result.usedClaude });
}

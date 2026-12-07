import { requireOffertenUser } from "@/lib/offerten/access";
import { getOnboarding } from "@/lib/offerten/onboarding";
import { sendChecklist } from "@/lib/offerten/onboarding-flow";

export const dynamic = "force-dynamic";

/** Team: aktuelle Checkliste per Mail an den Kunden senden (nach der Prüfung). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const onboarding = await getOnboarding((await params).id);
  if (!onboarding) return Response.json({ error: "not_found" }, { status: 404 });
  const ok = await sendChecklist(onboarding.id, access.user.name);
  if (!ok) return Response.json({ error: "send_failed" }, { status: 502 });
  return Response.json({ ok: true });
}

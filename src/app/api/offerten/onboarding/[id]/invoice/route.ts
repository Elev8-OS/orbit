import { requireOffertenUser } from "@/lib/offerten/access";
import { invoiceOnboardingFee } from "@/lib/offerten/onboarding-invoice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Team: Rechnung über die Onboarding Fee in bexio anlegen (auch zum Wiederholen nach einem Fehler). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const result = await invoiceOnboardingFee((await params).id, access.user.name);
  if (!result.ok) return Response.json({ error: result.error }, { status: 502 });
  return Response.json({ ok: true, number: result.number, url: result.url });
}

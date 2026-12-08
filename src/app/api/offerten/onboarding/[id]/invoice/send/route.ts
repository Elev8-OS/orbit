import { requireOffertenUser } from "@/lib/offerten/access";
import { sendOnboardingInvoice } from "@/lib/offerten/onboarding-invoice";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** Team: Rechnung per Mail (PDF im Anhang, Download-Link) an den Kunden senden und in bexio als versendet markieren. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  if (!access.user.email) return Response.json({ error: "Keine Absender-Adresse" }, { status: 400 });
  const result = await sendOnboardingInvoice((await params).id, access.user);
  if (!result.ok) return Response.json({ error: result.error }, { status: 502 });
  return Response.json({ ok: true, to: result.to });
}

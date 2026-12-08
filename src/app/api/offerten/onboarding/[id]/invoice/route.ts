import { requireOffertenUser } from "@/lib/offerten/access";
import { sql } from "@/lib/db";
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

/** Team: Verknüpfung mit der bexio-Rechnung lösen, z.B. nachdem der Entwurf in bexio gelöscht wurde. Danach kann eine neue erstellt werden. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  await sql`UPDATE onboardings SET bexio_invoice_id = NULL, bexio_invoice_nr = NULL, bexio_invoice_url = NULL, bexio_invoiced_at = NULL, bexio_error = NULL, updated_at = now() WHERE id = ${(await params).id}`;
  return Response.json({ ok: true });
}

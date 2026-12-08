import { z } from "zod";
import { requireOffertenUser } from "@/lib/offerten/access";
import { invoiceDraft, invoiceOnboardingFee, resetOnboardingInvoice } from "@/lib/offerten/onboarding-invoice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({
  positions: z
    .array(z.object({ text: z.string().trim().min(1).max(1000), amount: z.number().positive().max(100000), unitPrice: z.number().min(-10_000_000).max(10_000_000) }))
    .min(1)
    .max(20)
    .optional()
});

/** Team: Positionen, die auf der Rechnung stehen würden (aus der Offerte), zum Anpassen vor dem Erstellen. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const draft = await invoiceDraft((await params).id);
  if (!draft.ok) return Response.json({ error: draft.error }, { status: 404 });
  return Response.json(draft);
}

/** Team: Rechnung in bexio anlegen, mit den angepassten Positionen (sonst die aus der Offerte). Auch zum Wiederholen nach einem Fehler. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Bitte Text, Menge und Preis der Positionen prüfen." }, { status: 400 });
  const result = await invoiceOnboardingFee((await params).id, access.user.name, parsed.data.positions);
  if (!result.ok) return Response.json({ error: result.error }, { status: 502 });
  return Response.json({ ok: true, number: result.number, url: result.url });
}

/** Team: Entwurf in bexio löschen (solange nicht versendet) und die Verknüpfung lösen. Danach kann eine neue Rechnung erstellt werden. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const result = await resetOnboardingInvoice((await params).id, access.user.name);
  if (!result.ok) return Response.json({ error: result.error }, { status: 409 });
  return Response.json({ ok: true });
}

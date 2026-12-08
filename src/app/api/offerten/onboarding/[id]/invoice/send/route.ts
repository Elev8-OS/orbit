import { z } from "zod";
import { requireOffertenUser } from "@/lib/offerten/access";
import { invoiceMailPreview, sendOnboardingInvoice } from "@/lib/offerten/onboarding-invoice";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const email = z.string().trim().toLowerCase().email().max(200);
const bodySchema = z.object({
  to: z.array(email).min(1).max(5),
  cc: z.array(email).max(5).default([]),
  bcc: z.array(email).max(5).default([]),
  subject: z.string().trim().min(1).max(250),
  body: z.string().trim().min(1).max(10_000)
});

/** Team: Vorschlag für Empfänger, Betreff und Text der Rechnungsmail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const result = await invoiceMailPreview((await params).id, access.user.name);
  if (!result.ok) return Response.json({ error: result.error }, { status: 404 });
  return Response.json(result);
}

/** Team: Rechnung per Mail (PDF im Anhang, Download-Link) senden und in bexio als versendet markieren. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  if (!access.user.email) return Response.json({ error: "Keine Absender-Adresse" }, { status: 400 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Bitte gültige E-Mail-Adressen, Betreff und Nachricht angeben." }, { status: 400 });
  const result = await sendOnboardingInvoice((await params).id, access.user, parsed.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: 502 });
  return Response.json({ ok: true, to: result.to });
}

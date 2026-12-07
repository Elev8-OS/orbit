import { requireOffertenUser } from "@/lib/offerten/access";
import { convertToSteps } from "@/lib/offerten/onboarding-flow";

export const dynamic = "force-dynamic";

/** Team: älteres Onboarding auf die drei verketteten Checklisten umstellen (nur ohne Fortschritt in späteren Phasen). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const result = await convertToSteps((await params).id, access.user.name);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.error === "not_found" ? 404 : 409 });
  return Response.json({ ok: true });
}

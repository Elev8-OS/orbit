import { requireOffertenUser } from "@/lib/offerten/access";
import { invoicePdf } from "@/lib/offerten/bexio";
import { getOnboarding } from "@/lib/offerten/onboarding";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Team: die Rechnung als PDF öffnen. Die Teammitglieder haben keinen Zugang zu bexio, Orbit holt das PDF dort ab. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const o = await getOnboarding((await params).id);
  if (!o?.invoice) return new Response("Not found", { status: 404 });
  try {
    const pdf = await invoicePdf(o.invoice.id);
    return new Response(new Uint8Array(pdf.data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${pdf.filename}"; filename*=UTF-8''${encodeURIComponent(pdf.filename)}`,
        "Cache-Control": "private, no-store"
      }
    });
  } catch (err) {
    return new Response(`PDF nicht verfügbar: ${err instanceof Error ? err.message.slice(0, 200) : ""}`, { status: 502 });
  }
}

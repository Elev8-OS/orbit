import { invoicePdf } from "@/lib/offerten/bexio";
import { getOnboardingByToken } from "@/lib/offerten/onboarding";

export const dynamic = "force-dynamic";

/** Öffentlich (ohne Login, Link aus der Rechnungsmail): die Rechnung als PDF. Nur, wenn sie versendet wurde. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const o = await getOnboardingByToken((await params).token);
  if (!o?.invoice?.sentAt) return new Response("Not found", { status: 404 });
  try {
    const pdf = await invoicePdf(o.invoice.id);
    return new Response(new Uint8Array(pdf.data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${pdf.filename}"; filename*=UTF-8''${encodeURIComponent(pdf.filename)}`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex"
      }
    });
  } catch {
    return new Response("Not available", { status: 502 });
  }
}

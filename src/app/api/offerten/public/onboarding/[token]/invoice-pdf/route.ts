import { invoicePdf } from "@/lib/offerten/bexio";
import { sql } from "@/lib/db";
import { getOnboardingByToken } from "@/lib/offerten/onboarding";
import { getQuote, logEvent } from "@/lib/offerten/store";

// Vorschau-Roboter von Mailprogrammen und Suchmaschinen zählen nicht als Öffnen
const BOT = /bot|crawl|spider|preview|scanner|slurp|facebookexternalhit|curl|wget|python|go-http|headless/i;

export const dynamic = "force-dynamic";

/** Öffentlich (ohne Login, Link aus der Rechnungsmail): die Rechnung als PDF. Nur, wenn sie versendet wurde. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const o = await getOnboardingByToken((await params).token);
  if (!o?.invoice?.sentAt) return new Response("Not found", { status: 404 });
  if (!BOT.test(request.headers.get("user-agent") ?? "")) {
    const first = !o.invoice.openedAt;
    await sql`UPDATE onboardings SET bexio_open_count = bexio_open_count + 1, bexio_opened_at = COALESCE(bexio_opened_at, now()) WHERE id = ${o.id}`.catch(() => {});
    if (first) {
      const quote = await getQuote(o.quoteId).catch(() => null);
      if (quote) await logEvent(quote.id, "Kunde", "bexio_invoice_opened", { number: o.invoice.number }).catch(() => {});
    }
  }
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

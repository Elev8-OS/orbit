import { requireScanUser } from "@/lib/scan/access";
import { extractContactsFromPdf } from "@/lib/scan/extract";
import { crmFieldDefs, ghlConfigured } from "@/lib/scan/ghl";
import type { CrmField } from "@/lib/scan/crm";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Body: { pdf: dataUrl }. Liefert alle Kontakte aus dem PDF (mehrere Adressen pro Datei). */
export async function POST(req: Request) {
  const guard = await requireScanUser();
  if ("response" in guard) return guard.response;
  let body: { pdf?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.pdf) return Response.json({ error: "pdf_missing", message: "PDF fehlt" }, { status: 400 });
  try {
    const crmFields = ghlConfigured() ? await crmFieldDefs().catch((): CrmField[] => []) : [];
    const contacts = await extractContactsFromPdf(body.pdf, crmFields);
    return Response.json({ contacts });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = /zu gross|Data-URL|zu viele/.test(message) ? 400 : 502;
    console.error(`Scan ${guard.user.email}: PDF-Extraktion fehlgeschlagen:`, message);
    return Response.json({ error: "extract_failed", message }, { status });
  }
}

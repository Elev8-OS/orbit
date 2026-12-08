import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireOffertenUser } from "@/lib/offerten/access";

export const dynamic = "force-dynamic";

/** Liefert das Handbuch-PDF (de oder en) an angemeldete Offerten-Nutzer. */
export async function GET(req: Request) {
  const access = await requireOffertenUser();
  if ("response" in access) return access.response;
  const lang = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "de";
  const name = lang === "en" ? "Elev8-Sales-Handbook-EN.pdf" : "Elev8-Sales-Handbuch-DE.pdf";
  try {
    const file = await readFile(path.join(process.cwd(), "public", "handbook", name));
    return new Response(new Uint8Array(file), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, max-age=300" }
    });
  } catch {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
}

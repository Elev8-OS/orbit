import { cookies } from "next/headers";
import { currentOffertenUser } from "@/lib/offerten/access";
import { BEXIO_COOKIE, connectBexio, readCookie } from "@/lib/offerten/bexio";

export const dynamic = "force-dynamic";

const back = (result: string) => Response.redirect(`${(process.env.AUTH_URL || "").replace(/\/+$/, "")}/offerten/einstellungen?bexio=${encodeURIComponent(result)}`, 302);

/** bexio schickt die Person hierher zurück. Die Tokens werden verschlüsselt gespeichert. */
export async function GET(req: Request) {
  const user = await currentOffertenUser();
  if (!user?.canManageSettings) return Response.json({ error: "Kein Zugriff" }, { status: 403 });
  const url = new URL(req.url);
  const jar = await cookies();
  const saved = readCookie(jar.get(BEXIO_COOKIE)?.value);
  jar.delete({ name: BEXIO_COOKIE, path: "/api/offerten/bexio/callback" });
  if (url.searchParams.get("error")) return back(url.searchParams.get("error") === "access_denied" ? "abgebrochen" : "fehler");
  if (!saved || saved.state !== url.searchParams.get("state")) return back("abgelaufen");
  try {
    await connectBexio(url.searchParams.get("code") ?? "", user.email);
    return back("ok");
  } catch (err) {
    console.error("bexio: Verbindung fehlgeschlagen:", err);
    return back("fehler");
  }
}

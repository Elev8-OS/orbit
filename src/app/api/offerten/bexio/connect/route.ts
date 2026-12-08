import { cookies } from "next/headers";
import { currentOffertenUser } from "@/lib/offerten/access";
import { BEXIO_COOKIE, bexioOauthConfigured, loginUrl } from "@/lib/offerten/bexio";

export const dynamic = "force-dynamic";

/** Startet die bexio-Anmeldung. Einmalig durch eine Person mit Zugriff auf die Einstellungen, danach erneuert sich der Zugang selbst. */
export async function GET() {
  const user = await currentOffertenUser();
  if (!user?.canManageSettings) return Response.json({ error: "Kein Zugriff" }, { status: 403 });
  if (!bexioOauthConfigured()) return Response.json({ error: "BEXIO_CLIENT_ID und BEXIO_CLIENT_SECRET fehlen" }, { status: 503 });
  const login = loginUrl();
  (await cookies()).set(BEXIO_COOKIE, login.cookie, {
    httpOnly: true,
    secure: (process.env.AUTH_URL ?? "").startsWith("https://"),
    sameSite: "lax",
    path: "/api/offerten/bexio/callback",
    maxAge: 600
  });
  return Response.redirect(login.url, 302);
}

import { currentOffertenUser } from "@/lib/offerten/access";
import { DEFAULT_SETTINGS, getSettings } from "@/lib/offerten/settings";
import { bexioConnection, bexioOauthConfigured } from "@/lib/offerten/bexio";
import { getPayoutProfile, PAYOUT_FINANCE_EMAIL } from "@/lib/offerten/payout";
import { PayoutProfileEditor } from "@/components/offerten/PayoutProfileEditor";
import { SettingsEditor } from "@/components/offerten/SettingsEditor";

export const dynamic = "force-dynamic";

const RESULT: Record<string, string> = {
  ok: "bexio ist verbunden.",
  abgebrochen: "Die Anmeldung bei bexio wurde abgebrochen.",
  abgelaufen: "Die Anmeldung ist abgelaufen. Bitte noch einmal starten.",
  fehler: "Die Verbindung mit bexio ist fehlgeschlagen. Details stehen im Log."
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ bexio?: string }> }) {
  const user = await currentOffertenUser();
  if (!user) return null;
  const result = (await searchParams).bexio;
  const conn = user.canManageSettings && bexioOauthConfigured() ? await bexioConnection() : null;
  const { email: _e, ...profile } = await getPayoutProfile(user.email);
  return (
    <>
      <PayoutProfileEditor initial={profile} email={user.email} financeEmail={PAYOUT_FINANCE_EMAIL()} />
      {user.canManageSettings && bexioOauthConfigured() && (
        <p style={{ margin: "0 0 16px", fontSize: 14 }}>
          <strong>bexio:</strong>{" "}
          {conn ? `verbunden von ${conn.connectedBy ?? "–"}, zuletzt erneuert am ${conn.refreshedAt.toLocaleDateString("de-CH")}. ` : "nicht verbunden. "}
          {conn?.lastError ? <span style={{ color: "#b42318" }}>Erneuerung fehlgeschlagen: {conn.lastError.slice(0, 160)}. </span> : null}
          <a href="/api/offerten/bexio/connect" target="_top">{conn ? "Neu verbinden" : "Jetzt verbinden"}</a>
          {result && RESULT[result] ? ` · ${RESULT[result]}` : ""}
        </p>
      )}
      <SettingsEditor initial={await getSettings()} defaults={DEFAULT_SETTINGS} canEdit={user.canManageSettings} />
    </>
  );
}

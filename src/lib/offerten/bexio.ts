import { randomBytes } from "node:crypto";
import { sql } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/platform/crypto";

/**
 * bexio (Konto der Elev8 Software AG) über die REST-API. Orbit legt Kontakte und Rechnungen als Entwurf an.
 * Versand und Freigabe bleiben in bexio.
 *
 * Anmeldung: OpenID Connect (Authorization Code mit offline_access). Das Refresh-Token liegt verschlüsselt in
 * bexio_connection, der Zugang wird bei Bedarf selbst erneuert, und ein Hintergrundjob erneuert ihn zusätzlich
 * wöchentlich (bexio schliesst die Sitzung, wenn ein Jahr lang nichts erneuert wird).
 * Variablen: BEXIO_CLIENT_ID, BEXIO_CLIENT_SECRET (Entwicklerportal, App mit Redirect-URI AUTH_URL + /api/offerten/bexio/callback).
 * BEXIO_API_TOKEN (Personal Access Token, höchstens 60 Tage gültig) gilt nur noch als Notlösung zum Testen.
 */
const BASE = "https://api.bexio.com";
const AUTH = "https://auth.bexio.com/realms/bexio/protocol/openid-connect";
const SCOPES = ["openid", "offline_access", "contact_edit", "kb_invoice_edit"];
export const BEXIO_COOKIE = "orbit_bexio_oauth";

const clientId = () => process.env.BEXIO_CLIENT_ID?.trim() ?? "";
const clientSecret = () => process.env.BEXIO_CLIENT_SECRET?.trim() ?? "";
export const bexioOauthConfigured = () => Boolean(clientId() && clientSecret());
export const bexioRedirectUri = () => `${(process.env.AUTH_URL || "").replace(/\/+$/, "")}/api/offerten/bexio/callback`;

type Connection = { refresh_token: string; access_token: string | null; access_expires_at: Date | null; connected_by: string | null; refreshed_at: Date };

export async function bexioConnection(): Promise<{ connectedBy: string | null; refreshedAt: Date; lastError: string | null } | null> {
  const [row] = await sql<(Connection & { last_error: string | null })[]>`SELECT refresh_token, access_token, access_expires_at, connected_by, refreshed_at, last_error FROM bexio_connection WHERE id = 1`.catch(() => []);
  return row ? { connectedBy: row.connected_by, refreshedAt: row.refreshed_at, lastError: row.last_error } : null;
}

/** Ist bexio verbunden (per Anmeldung oder, zum Testen, per Token)? */
export async function bexioConfigured(): Promise<boolean> {
  if (process.env.BEXIO_API_TOKEN?.trim()) return true;
  return bexioOauthConfigured() && Boolean(await bexioConnection());
}

export function loginUrl(): { url: string; cookie: string } {
  const state = randomBytes(18).toString("base64url");
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: bexioRedirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    state
  });
  return { url: `${AUTH}/auth?${q}`, cookie: encrypt(JSON.stringify({ state, at: Date.now() })) };
}

export function readCookie(raw: string | undefined): { state: string } | null {
  try {
    const v = JSON.parse(decrypt(raw ?? ""));
    return Date.now() - v.at < 600_000 ? v : null;
  } catch {
    return null;
  }
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${AUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Error(`bexio-Anmeldung ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as TokenResponse;
}

/** Tauscht den Code aus der Anmeldung gegen Tokens und speichert sie. */
export async function connectBexio(code: string, by: string): Promise<void> {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: bexioRedirectUri() });
  if (!t.refresh_token) throw new Error("bexio hat kein Refresh-Token geliefert (Scope offline_access in der App aktiv?)");
  const expires = new Date(Date.now() + (t.expires_in ?? 300) * 1000);
  await sql`INSERT INTO bexio_connection (id, refresh_token, access_token, access_expires_at, scope, connected_by, connected_at, refreshed_at, last_error)
    VALUES (1, ${encrypt(t.refresh_token)}, ${encrypt(t.access_token)}, ${expires}, ${t.scope ?? null}, ${by}, now(), now(), NULL)
    ON CONFLICT (id) DO UPDATE SET refresh_token = EXCLUDED.refresh_token, access_token = EXCLUDED.access_token, access_expires_at = EXCLUDED.access_expires_at,
      scope = EXCLUDED.scope, connected_by = EXCLUDED.connected_by, connected_at = now(), refreshed_at = now(), last_error = NULL`;
}

/**
 * Gültiger Zugang. Das Refresh-Token wechselt bei jeder Erneuerung, darum läuft sie unter einer Zeilensperre,
 * damit zwei gleichzeitige Aufrufe nicht dasselbe Token verbrauchen.
 */
async function accessToken(force = false): Promise<string> {
  const pat = process.env.BEXIO_API_TOKEN?.trim();
  if (!bexioOauthConfigured()) {
    if (pat) return pat;
    throw new Error("bexio nicht verbunden (BEXIO_CLIENT_ID und BEXIO_CLIENT_SECRET fehlen)");
  }
  return sql.begin(async (tx) => {
    const [row] = await tx<Connection[]>`SELECT refresh_token, access_token, access_expires_at, connected_by, refreshed_at FROM bexio_connection WHERE id = 1 FOR UPDATE`;
    if (!row) {
      if (pat) return pat;
      throw new Error("bexio nicht verbunden: in Orbit unter /api/offerten/bexio/connect anmelden");
    }
    if (!force && row.access_token && row.access_expires_at && row.access_expires_at.getTime() - Date.now() > 60_000) return decrypt(row.access_token);
    try {
      const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(row.refresh_token) });
      const expires = new Date(Date.now() + (t.expires_in ?? 300) * 1000);
      await tx`UPDATE bexio_connection SET access_token = ${encrypt(t.access_token)}, access_expires_at = ${expires},
        refresh_token = ${t.refresh_token ? encrypt(t.refresh_token) : row.refresh_token}, refreshed_at = now(), last_error = NULL WHERE id = 1`;
      return t.access_token;
    } catch (err) {
      await sql`UPDATE bexio_connection SET last_error = ${err instanceof Error ? err.message : String(err)} WHERE id = 1`.catch(() => {});
      throw err;
    }
  });
}

/** Hintergrundjob: erneuert den Zugang, damit die Sitzung bei bexio nie ausläuft. */
export async function keepBexioAlive(): Promise<void> {
  if (!bexioOauthConfigured()) return;
  const c = await bexioConnection();
  if (!c || Date.now() - c.refreshedAt.getTime() < 6 * 86_400_000) return;
  try {
    await accessToken(true);
  } catch (err) {
    if (!c.lastError) {
      const { reportProblem } = await import("@/lib/platform/alerts");
      await reportProblem("bexio", "Orbit kann sich nicht mehr bei bexio anmelden. Bitte in Orbit unter Offerten, Einstellungen neu verbinden. Bis dahin entstehen keine Rechnungen.", { detail: err instanceof Error ? err.message : String(err), key: "bexio-down", path: "/offerten/einstellungen" });
    }
    throw err;
  }
}

async function bexio<T>(path: string, init: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {}): Promise<T> {
  const call = async (token: string) =>
    fetch(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000)
    });
  let res = await call(await accessToken());
  if (res.status === 401 && bexioOauthConfigured()) res = await call(await accessToken(true));
  if (!res.ok) throw new Error(`bexio ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export const invoiceUrl = (id: string | number) => `https://office.bexio.com/index.php/kb_invoice/show/id/${id}`;

export type BillingParty = {
  company: string;
  name: string;
  email: string;
  addressLines: string[];
  country: string;
};

async function me(): Promise<number> {
  return (await bexio<{ id: number }>("/3.0/users/me")).id;
}

async function countryId(iso: string): Promise<number | null> {
  if (!iso) return null;
  try {
    const found = await bexio<{ id: number }[]>("/2.0/country/search", { method: "POST", body: [{ field: "iso3166_alpha2", value: iso.toUpperCase(), criteria: "=" }] });
    return found[0]?.id ?? null;
  } catch {
    return null;
  }
}

/** Sucht den Kontakt über die E-Mail-Adresse und legt ihn an, wenn es ihn noch nicht gibt. */
export async function findOrCreateContact(p: BillingParty): Promise<{ id: number; created: boolean }> {
  if (p.email) {
    const found = await bexio<{ id: number }[]>("/2.0/contact/search", { method: "POST", body: [{ field: "mail", value: p.email, criteria: "=" }] }).catch(() => []);
    if (found[0]) return { id: found[0].id, created: false };
  }
  const user = await me();
  const lines = p.addressLines.map((l) => l.trim()).filter(Boolean);
  const cityLine = lines.length > 1 ? lines[lines.length - 1] : "";
  const m = cityLine.match(/^([A-Za-z]{0,3}-?\d{3,6})\s+(.+)$/);
  const parts = p.name.trim().split(/\s+/);
  const isCompany = Boolean(p.company);
  const body: Record<string, unknown> = {
    contact_type_id: isCompany ? 1 : 2,
    name_1: isCompany ? p.company : parts.slice(-1)[0] || p.name,
    ...(isCompany ? {} : { name_2: parts.slice(0, -1).join(" ") }),
    mail: p.email || undefined,
    user_id: user,
    owner_id: user,
    ...(lines[0] ? { street_name: lines[0] } : {}),
    ...(m ? { postcode: m[1], city: m[2] } : {})
  };
  const cid = await countryId(p.country);
  if (cid) body.country_id = cid;
  const created = await bexio<{ id: number }>("/2.0/contact", { method: "POST", body });
  return { id: created.id, created: true };
}

/** Rechnungssprache in bexio ("de" oder "en"), über das Kürzel aus /2.0/language. */
async function languageId(lang: string): Promise<number | null> {
  const list = await bexio<{ id: number; name?: string; iso_639_one?: string }[]>("/2.0/language").catch(() => []);
  return list.find((l) => (l.iso_639_one ?? "").toLowerCase() === lang)?.id ?? null;
}

async function currencyId(code: string): Promise<number | null> {
  const list = await bexio<{ id: number; name: string }[]>("/3.0/currencies").catch(() => []);
  return list.find((c) => c.name.toUpperCase() === code.toUpperCase())?.id ?? null;
}

type Tax = { id: number; name?: string; code?: string; display_name?: string; percentage?: number | string; value?: number | string; type?: string };
const rate = (t: Tax) => Number(t.percentage ?? t.value ?? NaN);
const label = (t: Tax) => `${t.code ?? ""} ${t.display_name ?? t.name ?? ""}`.trim();

/** Steuersatz aus den aktiven Umsatzsteuern des Kontos: CH Normalsatz 8.1 %, sonst ein 0-%-Satz (Ausland / Reverse Charge). */
async function taxId(swiss: boolean): Promise<number> {
  const taxes = await bexio<Tax[]>("/3.0/taxes?scope=active");
  const pick = swiss
    ? taxes.find((t) => Math.abs(rate(t) - 8.1) < 0.01)
    : (() => {
        const zero = taxes.filter((t) => rate(t) === 0);
        return zero.find((t) => /export|ausland|ausserhalb|dienstleistung|ue77|ue\b|bezug|reverse/i.test(label(t))) ?? zero[0];
      })();
  if (!pick) throw new Error(`bexio: kein passender Steuersatz (${swiss ? "8.1 %" : "0 %"}) im Konto. Vorhanden: ${taxes.map((t) => `#${t.id} ${t.type ?? ""} ${rate(t)}%`).join("; ").slice(0, 300)}`);
  return pick.id;
}

const dateOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });

export type InvoiceInput = {
  contactId: number;
  currency: string;
  title: string;
  positions: { text: string; amount: number; unitPrice: number }[];
  /** CH: Normalsatz auf netto. Sonst von der Steuer befreit (Ausland, Reverse Charge). */
  swiss: boolean;
  reference: string;
  /** Hinweis im Fusstext der Rechnung (z.B. Reverse Charge) */
  note?: string;
  /** Sprache der Rechnung in bexio: "de" oder "en" */
  language?: "de" | "en";
  /** Zahlungsfrist in Tagen ab heute (Fälligkeitsdatum der Rechnung) */
  dueDays?: number;
};

/** Legt die Rechnung als Entwurf an. */
export async function createInvoice(i: InvoiceInput): Promise<{ id: number; number: string; total: string }> {
  const [user, currency, tax, language] = await Promise.all([me(), currencyId(i.currency), taxId(i.swiss), i.language ? languageId(i.language) : Promise.resolve(null)]);
  const res = await bexio<{ id: number; document_nr: string; total: string }>("/2.0/kb_invoice", {
    method: "POST",
    body: {
      user_id: user,
      contact_id: i.contactId,
      title: i.title,
      mwst_type: i.swiss ? 1 : 2,
      mwst_is_net: true,
      ...(currency ? { currency_id: currency } : {}),
      ...(language ? { language_id: language } : {}),
      api_reference: i.reference,
      ...(i.dueDays ? { is_valid_from: dateOffset(0), is_valid_to: dateOffset(i.dueDays) } : {}),
      ...(i.note ? { footer: i.note } : {}),
      positions: i.positions.map((p) => ({
        type: "KbPositionCustom",
        text: p.text,
        amount: String(p.amount),
        unit_price: String(p.unitPrice),
        tax_id: tax
      }))
    }
  });
  return { id: res.id, number: res.document_nr, total: res.total };
}

const DRAFT = 7;

/** Status der Rechnung in bexio (7 = Entwurf). null, wenn es sie nicht mehr gibt. */
export async function invoiceStatus(id: string | number): Promise<number | null> {
  try {
    return Number((await bexio<{ kb_item_status_id: number }>(`/2.0/kb_invoice/${id}`)).kb_item_status_id);
  } catch (err) {
    if (err instanceof Error && /^bexio 404/.test(err.message)) return null;
    throw err;
  }
}

/** Nettobetrag (ohne MWST) der Rechnung in bexio. null, wenn bexio keinen liefert. */
export async function invoiceNet(id: string | number): Promise<number | null> {
  const r = await bexio<{ total_net?: string | number }>(`/2.0/kb_invoice/${id}`);
  const n = Number(r.total_net);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** Zahlstand aus dem bexio-Status: 9 bezahlt, 16 teilbezahlt, 19 storniert, 7 Entwurf, sonst offen. */
export const paymentState = (status: number): "draft" | "open" | "partial" | "paid" | "canceled" =>
  status === 9 ? "paid" : status === 16 ? "partial" : status === 19 ? "canceled" : status === DRAFT ? "draft" : "open";

export const isDraft = (status: number) => status === DRAFT;

export async function deleteInvoice(id: string | number): Promise<void> {
  await bexio(`/2.0/kb_invoice/${id}`, { method: "DELETE" });
}

/** Entwurf freigeben (wird zur offenen Rechnung) und als versendet markieren. */
export async function issueInvoice(id: string | number): Promise<void> {
  await bexio(`/2.0/kb_invoice/${id}/issue`, { method: "POST" });
}

export async function revertIssue(id: string | number): Promise<void> {
  await bexio(`/2.0/kb_invoice/${id}/revert_issue`, { method: "POST" });
}

export async function markAsSent(id: string | number): Promise<void> {
  await bexio(`/2.0/kb_invoice/${id}/mark_as_sent`, { method: "POST" });
}

export async function invoicePdf(id: string | number): Promise<{ filename: string; data: Buffer }> {
  const r = await bexio<{ name?: string; content: string }>(`/2.0/kb_invoice/${id}/pdf`);
  const name = (r.name || `Rechnung-${id}`).replace(/[^\p{L}\p{N} ._-]/gu, "");
  return { filename: name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`, data: Buffer.from(r.content, "base64") };
}

/** Setzt Rechnungsdatum auf heute und Fälligkeit auf heute + Tage (nur im Entwurf möglich). */
export async function setInvoiceDates(id: string | number, dueDays: number): Promise<void> {
  const inv = await bexio<{ user_id: number; mwst_type: number; mwst_is_net: boolean }>(`/2.0/kb_invoice/${id}`);
  await bexio(`/2.0/kb_invoice/${id}`, {
    method: "POST",
    body: { user_id: inv.user_id, mwst_type: inv.mwst_type, mwst_is_net: inv.mwst_is_net, is_valid_from: dateOffset(0), is_valid_to: dateOffset(dueDays) }
  });
}
